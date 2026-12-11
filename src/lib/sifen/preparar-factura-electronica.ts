/**
 * Deja una factura lista para imprimir: crea su documento electrónico, genera el XML y lo firma
 * (CDC + QR). NO lo envía a SIFEN: eso lo hace el envío del final del día (`envio-diario.ts`).
 *
 * Reutiliza tal cual las rutas de siempre (borrador → xml → firmar), con la misma sesión del
 * usuario que hizo la venta, para no duplicar su lógica.
 */
import { NextRequest } from "next/server";
import { POST as postBorrador } from "@/app/api/facturas/[id]/sifen/borrador/route";
import { POST as postXml } from "@/app/api/facturas/[id]/sifen/xml/route";
import { POST as postFirmar } from "@/app/api/facturas/[id]/sifen/firmar/route";

type Paso = (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

export type ResultadoPreparar = { estado: string | null; error?: string };

export { ESTADOS_IMPRIMIBLES } from "@/lib/sifen/estados-imprimibles";

async function correr(paso: Paso, nombre: string, base: Request, facturaId: string): Promise<{ estado: string | null; error?: string }> {
  const url = new URL(`/api/facturas/${facturaId}/sifen/${nombre}`, base.url);
  const headers = new Headers();
  const auth = base.headers.get("authorization");
  if (auth) headers.set("authorization", auth);
  const cookie = base.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const res = await paso(new NextRequest(url, { method: "POST", headers }), { params: Promise.resolve({ id: facturaId }) });
  type Fe = { estado_sifen?: unknown };
  const j = (await res.json().catch(() => null)) as { success?: boolean; data?: Fe & { factura_electronica?: Fe }; error?: string } | null;
  if (!res.ok || !j?.success) return { estado: null, error: j?.error || `No se pudo ${nombre === "firmar" ? "firmar" : "generar"} la factura electrónica.` };
  // borrador devuelve la fila; xml y firmar la devuelven en `factura_electronica`.
  const estado = j.data?.factura_electronica?.estado_sifen ?? j.data?.estado_sifen;
  return { estado: estado == null ? null : String(estado) };
}

export async function prepararFacturaElectronica(request: Request, facturaId: string): Promise<ResultadoPreparar> {
  try {
    let r = await correr(postBorrador, "borrador", request, facturaId);
    if (r.error) return r;
    if (r.estado === "borrador") {
      r = await correr(postXml, "xml", request, facturaId);
      if (r.error) return r;
    }
    if (r.estado === "generado") {
      r = await correr(postFirmar, "firmar", request, facturaId);
      if (r.error) return r;
    }
    return r;
  } catch (e) {
    console.error("[prepararFacturaElectronica]", facturaId, e instanceof Error ? e.message : e);
    return { estado: null, error: "No se pudo preparar la factura electrónica." };
  }
}
