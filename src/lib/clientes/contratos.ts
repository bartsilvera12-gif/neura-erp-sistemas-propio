import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Contratos del cliente: archivos en el bucket privado `clientes-contratos`,
 * path `{empresa_id}/{cliente_id}/{uuid}.{ext}`. Se bajan con link firmado.
 */
export const CONTRATOS_BUCKET = "clientes-contratos";
export const MAX_CONTRATO_BYTES = 20 * 1024 * 1024; // 20 MB
const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export const CONTRATO_MIME = new Set(Object.keys(EXT));
export const CONTRATO_CAMPOS = "id, cliente_id, titulo, archivo_nombre, archivo_mime, archivo_bytes, subido_por, created_at";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = SupabaseClient<any, any, any>;

let bucketListo = false;
export async function asegurarBucketContratos(sb: Sb): Promise<void> {
  if (bucketListo) return;
  try {
    const { data } = await sb.storage.getBucket(CONTRATOS_BUCKET);
    if (data) { bucketListo = true; return; }
  } catch { /* intentar crear */ }
  const { error } = await sb.storage.createBucket(CONTRATOS_BUCKET, {
    public: false, fileSizeLimit: MAX_CONTRATO_BYTES, allowedMimeTypes: [...CONTRATO_MIME],
  });
  if (error && !/already exists|duplicate/i.test(error.message)) throw new Error(`No se pudo crear el bucket: ${error.message}`);
  bucketListo = true;
}

export function rutaContrato(empresaId: string, clienteId: string, mime: string): string {
  return `${empresaId}/${clienteId}/${crypto.randomUUID()}.${EXT[mime] ?? "bin"}`;
}