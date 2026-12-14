/**
 * Storage de la factura (foto o PDF) de un gasto.
 * Bucket privado `gastos-facturas`, path `{empresa_id}/{gasto_id}/factura-{ts}.{ext}`.
 * Mismo patrón que el comprobante de cobranzas.
 */
import type { AppSupabaseClient } from "@/lib/supabase/schema";

export const GASTOS_FACTURAS_BUCKET = "gastos-facturas";
export const FACTURA_GASTO_MIME = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
export const MAX_FACTURA_GASTO_BYTES = 10 * 1024 * 1024; // 10 MB

let bucketListo = false;

export async function asegurarBucketFacturasGasto(supabase: AppSupabaseClient): Promise<void> {
  if (bucketListo) return;
  try {
    const { data } = await supabase.storage.getBucket(GASTOS_FACTURAS_BUCKET);
    if (data) { bucketListo = true; return; }
  } catch { /* intentar crear */ }
  const { error } = await supabase.storage.createBucket(GASTOS_FACTURAS_BUCKET, {
    public: false, fileSizeLimit: MAX_FACTURA_GASTO_BYTES, allowedMimeTypes: [...FACTURA_GASTO_MIME],
  });
  if (error && !/already exists|duplicate/i.test(error.message)) throw new Error(`No se pudo crear el bucket: ${error.message}`);
  bucketListo = true;
}

export function rutaFacturaGasto(empresaId: string, gastoId: string, mime: string): string {
  return `${empresaId}/${gastoId}/factura-${Date.now()}.${EXT[mime] ?? "bin"}`;
}

export async function firmarFacturaGasto(supabase: AppSupabaseClient, path: string | null | undefined, ttl = 600): Promise<string | null> {
  if (!path) return null;
  try {
    const { data, error } = await supabase.storage.from(GASTOS_FACTURAS_BUCKET).createSignedUrl(path, ttl);
    return error || !data?.signedUrl ? null : data.signedUrl;
  } catch { return null; }
}

export function facturaEsDeEmpresa(path: string | null | undefined, empresaId: string): boolean {
  return !!path && path.split("/")[0] === empresaId;
}