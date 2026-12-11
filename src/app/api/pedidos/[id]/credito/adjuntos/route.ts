import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";
import { getPedidosSupabaseFromAuth } from "@/lib/pedidos/pedidos-service-client";
import { esUuid } from "@/lib/pedidos/types";
import {
  CREDITO_BUCKET,
  CREDITO_PDF_MAX_BYTES,
  CREDITO_PDFS_ESPERADOS,
  creditoPdfPath,
  type CreditoAdjunto,
  type CreditoDatos,
} from "@/lib/pedidos/credito-datos";

type RouteCtx = { params: Promise<{ id: string }> };

async function ensureBucket(sb: unknown): Promise<void> {
  const client = sb as {
    storage: {
      listBuckets: () => Promise<{ data: { name: string }[] | null; error: Error | null }>;
      createBucket: (
        name: string,
        opts: { public: boolean; fileSizeLimit: number }
      ) => Promise<{ error: Error | null }>;
    };
  };
  const { data, error } = await client.storage.listBuckets();
  if (error) throw new Error(error.message);
  if ((data ?? []).some((b) => b.name === CREDITO_BUCKET)) return;
  const { error: e } = await client.storage.createBucket(CREDITO_BUCKET, {
    public: false,
    fileSizeLimit: CREDITO_PDF_MAX_BYTES,
  });
  if (e && !String(e.message).toLowerCase().includes("already exists")) throw new Error(e.message);
}

// POST /api/pedidos/[id]/credito/adjuntos  (multipart: file=<PDF>)
export async function POST(request: NextRequest, { params }: RouteCtx) {
  const { id } = await params;
  if (!esUuid(id)) return NextResponse.json(errorResponse("id inválido"), { status: 400 });

  const ctx = await getPedidosSupabaseFromAuth(request);
  if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
  const { auth, supabase } = ctx;

  const { data: pedido } = await supabase
    .from("pedidos_venta")
    .select("id, condicion_venta, credito_datos")
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .maybeSingle();
  if (!pedido) return NextResponse.json(errorResponse("Pedido no encontrado."), { status: 404 });
  const row = pedido as { condicion_venta: string; credito_datos: CreditoDatos | null };
  if (row.condicion_venta !== "credito") {
    return NextResponse.json(errorResponse("Sólo se adjuntan PDFs a pedidos a crédito."), { status: 400 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(errorResponse("Falta archivo PDF (campo 'file')."), { status: 400 });
  }
  if (file.type && !file.type.toLowerCase().includes("pdf")) {
    return NextResponse.json(errorResponse("Sólo se aceptan PDFs."), { status: 400 });
  }
  if (file.size > CREDITO_PDF_MAX_BYTES) {
    return NextResponse.json(errorResponse("El PDF supera 10 MB."), { status: 400 });
  }

  const actuales = row.credito_datos?.iva_pdfs ?? [];
  if (actuales.length >= CREDITO_PDFS_ESPERADOS) {
    return NextResponse.json(
      errorResponse(`Ya hay ${CREDITO_PDFS_ESPERADOS} adjuntos. Eliminá uno antes de subir otro.`),
      { status: 400 }
    );
  }

  try {
    await ensureBucket(supabase);
  } catch (e) {
    return NextResponse.json(errorResponse(`No se pudo preparar el bucket: ${(e as Error).message}`), { status: 500 });
  }

  const path = creditoPdfPath(String(auth.empresa_id), id, file.name);
  const sb = supabase as unknown as {
    storage: {
      from: (b: string) => {
        upload: (p: string, f: File, o: { contentType: string; upsert: boolean }) => Promise<{ error: Error | null }>;
      };
    };
  };
  const { error: upErr } = await sb.storage
    .from(CREDITO_BUCKET)
    .upload(path, file, { contentType: "application/pdf", upsert: false });
  if (upErr) return NextResponse.json(errorResponse(upErr.message), { status: 400 });

  const nuevo: CreditoAdjunto = {
    path,
    nombre: file.name,
    size_bytes: file.size,
    uploaded_at: new Date().toISOString(),
  };
  const credito_datos: CreditoDatos = { ...(row.credito_datos ?? {}), iva_pdfs: [...actuales, nuevo] };
  const { error: patchErr } = await supabase
    .from("pedidos_venta")
    .update({ credito_datos })
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id);
  if (patchErr) return NextResponse.json(errorResponse(patchErr.message), { status: 500 });

  return NextResponse.json(successResponse({ adjunto: nuevo, total: credito_datos.iva_pdfs!.length }));
}

// GET /api/pedidos/[id]/credito/adjuntos → devuelve urls firmadas (TTL 1h)
export async function GET(request: NextRequest, { params }: RouteCtx) {
  const { id } = await params;
  if (!esUuid(id)) return NextResponse.json(errorResponse("id inválido"), { status: 400 });

  const ctx = await getPedidosSupabaseFromAuth(request);
  if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
  const { auth, supabase } = ctx;

  const { data: pedido } = await supabase
    .from("pedidos_venta")
    .select("credito_datos")
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .maybeSingle();
  if (!pedido) return NextResponse.json(errorResponse("Pedido no encontrado."), { status: 404 });
  const datos = (pedido as { credito_datos: CreditoDatos | null }).credito_datos;
  const paths = (datos?.iva_pdfs ?? []).map((a) => a.path);
  if (paths.length === 0) return NextResponse.json(successResponse({ urls: {} }));

  const sb = supabase as unknown as {
    storage: {
      from: (b: string) => {
        createSignedUrls: (paths: string[], ttl: number) => Promise<{ data: { path?: string; signedUrl?: string }[] | null }>;
      };
    };
  };
  const { data } = await sb.storage.from(CREDITO_BUCKET).createSignedUrls(paths, 3600);
  const urls: Record<string, string> = {};
  for (const row of data ?? []) {
    if (row.path && row.signedUrl) urls[row.path] = row.signedUrl;
  }
  return NextResponse.json(successResponse({ urls }));
}

// DELETE /api/pedidos/[id]/credito/adjuntos?path=...
export async function DELETE(request: NextRequest, { params }: RouteCtx) {
  const { id } = await params;
  if (!esUuid(id)) return NextResponse.json(errorResponse("id inválido"), { status: 400 });
  const url = new URL(request.url);
  const path = url.searchParams.get("path") ?? "";
  if (!path) return NextResponse.json(errorResponse("Falta path."), { status: 400 });

  const ctx = await getPedidosSupabaseFromAuth(request);
  if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
  const { auth, supabase } = ctx;

  const { data: pedido } = await supabase
    .from("pedidos_venta")
    .select("credito_datos")
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .maybeSingle();
  if (!pedido) return NextResponse.json(errorResponse("Pedido no encontrado."), { status: 404 });
  const datos = (pedido as { credito_datos: CreditoDatos | null }).credito_datos ?? {};
  const actuales = datos.iva_pdfs ?? [];
  if (!actuales.some((a) => a.path === path)) {
    return NextResponse.json(errorResponse("Adjunto no está en este pedido."), { status: 404 });
  }

  const sb = supabase as unknown as {
    storage: { from: (b: string) => { remove: (paths: string[]) => Promise<{ error: Error | null }> } };
  };
  await sb.storage.from(CREDITO_BUCKET).remove([path]);

  const credito_datos: CreditoDatos = { ...datos, iva_pdfs: actuales.filter((a) => a.path !== path) };
  const { error } = await supabase
    .from("pedidos_venta")
    .update({ credito_datos })
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id);
  if (error) return NextResponse.json(errorResponse(error.message), { status: 500 });

  return NextResponse.json(successResponse({ total: credito_datos.iva_pdfs!.length }));
}
