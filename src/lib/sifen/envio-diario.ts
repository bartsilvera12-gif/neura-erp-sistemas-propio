/**
 * Envío de facturas electrónicas a SIFEN al final del día.
 *
 * Las facturas de la caja se generan y firman al cobrar (se imprimen al instante) y quedan en
 * "firmado". Este proceso:
 *  1. ENVÍA las "firmado" desde la hora de envío (22:00, hora de Paraguay). Las de días anteriores
 *     que hayan quedado sin mandar (servidor caído a las 22:00) salen en cuanto corre. Las que la SET
 *     no recibió ("error_envio": SET caída, corte de red) se reenvían solas una vez por hora, a
 *     cualquier hora, con el MISMO XML firmado (el CDC del KuDE impreso no cambia). Solo las de los
 *     últimos días: las más viejas quedan para revisar a mano.
 *  2. CONSULTA el resultado de las "enviado" (aprobado / rechazado) cada tanto, a cualquier hora.
 *
 * Corre solo (ver `iniciarEnvioDiarioSifen`, desde instrumentation) y también se puede disparar
 * con POST /api/cron/sifen-envio-diario. Un lock de Postgres evita que dos procesos lo hagan a la vez.
 * Usa los mismos handlers que los botones de Facturas.
 */
import { NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { getChatPostgresPool } from "@/lib/supabase/chat-pg-pool";
import { getFacturasServiceClientForEmpresa } from "@/lib/facturacion/facturas-service-client";
import { handleSifenEnviarPost } from "@/lib/sifen/handle-sifen-enviar-post";
import { handleSifenConsultaLotePost } from "@/lib/sifen/handle-sifen-consulta-lote-post";
import type { UsuarioConEmpresa } from "@/lib/middleware/auth";

const LOG = "[sifen-envio-diario]";
const ZONA = "America/Asuncion";
/** Hora local desde la que se mandan las facturas del día. */
export const HORA_ENVIO = Number(process.env.SIFEN_ENVIO_DIARIO_HORA ?? 22);
/** Solo facturas de los últimos N días (SIFEN pide transmitirlas dentro de las 72 h). */
const DIAS_ATRAS = 3;
/** Un "error_envio" se reintenta recién pasado este tiempo desde el último intento. */
const REINTENTO_MIN = 60;
/** Una "enviado" se consulta pasado este tiempo desde el envío / última consulta. */
const CONSULTA_MIN = 10;
const MAX_POR_CORRIDA = 500;

export type ResumenEnvioDiario = {
  empresas: number;
  enviadas: number;
  errores_envio: number;
  consultadas: number;
  aprobadas: number;
  rechazadas: number;
  saltado?: string;
};

function req(path: string): NextRequest {
  return new NextRequest(new URL(path, "http://localhost"), { method: "POST" });
}

function authDe(empresaId: string): UsuarioConEmpresa {
  return { empresa_id: empresaId, user: { id: "sifen-envio-diario" } as unknown as User };
}

export async function correrEnvioDiario(opts: { forzarEnvio?: boolean } = {}): Promise<ResumenEnvioDiario> {
  const r: ResumenEnvioDiario = { empresas: 0, enviadas: 0, errores_envio: 0, consultadas: 0, aprobadas: 0, rechazadas: 0 };
  const pool = getChatPostgresPool();
  if (!pool) return { ...r, saltado: "sin conexión a la base" };

  const lock = await pool.connect();
  try {
    const { rows: l } = await lock.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock(hashtext('neura:sifen_envio_diario')) AS ok`);
    if (!l[0]?.ok) return { ...r, saltado: "ya está corriendo" };
    try {
      const { rows: empresas } = await pool.query<{ empresa_id: string }>(
        `SELECT m.empresa_id FROM neura.empresa_facturacion_modo m
           JOIN neura.empresa_sifen_config s ON s.empresa_id = m.empresa_id AND s.activo
          WHERE m.modo = 'sifen' AND m.activo`
      );
      r.empresas = empresas.length;
      for (const { empresa_id } of empresas) {
        await procesarEmpresa(pool, empresa_id, !!opts.forzarEnvio, r);
      }
    } finally {
      await lock.query(`SELECT pg_advisory_unlock(hashtext('neura:sifen_envio_diario'))`).catch(() => {});
    }
  } finally {
    lock.release();
  }
  if (r.enviadas || r.consultadas || r.errores_envio) console.info(LOG, r);
  return r;
}

async function procesarEmpresa(
  pool: NonNullable<ReturnType<typeof getChatPostgresPool>>,
  empresaId: string,
  forzarEnvio: boolean,
  r: ResumenEnvioDiario
) {
  const supabase = await getFacturasServiceClientForEmpresa(empresaId);
  const auth = authDe(empresaId);

  // 1) Enviar: desde la hora de envío las de hoy; a cualquier hora las de días anteriores.
  const { rows: aEnviar } = await pool.query<{ factura_id: string }>(
    `SELECT fe.factura_id FROM neura.factura_electronica fe
      WHERE fe.empresa_id = $1::uuid
        AND fe.created_at > now() - make_interval(days => $2)
        AND fe.xml_firmado_path IS NOT NULL
        AND (
             -- Firmadas: las de hoy desde la hora de envío; las de días anteriores, siempre.
             (fe.estado_sifen = 'firmado'
              AND ($4::boolean
                   OR (fe.created_at AT TIME ZONE '${ZONA}')::date < (now() AT TIME ZONE '${ZONA}')::date
                   OR extract(hour FROM now() AT TIME ZONE '${ZONA}') >= $5))
             -- Envío fallado (la SET caída responde incluso "0160 XML mal formado"): se reenvía
             -- solo una vez por hora, a cualquier hora, con el mismo XML firmado.
             OR (fe.estado_sifen = 'error_envio' AND fe.updated_at < now() - make_interval(mins => $3)))
      ORDER BY fe.created_at
      LIMIT ${MAX_POR_CORRIDA}`,
    [empresaId, DIAS_ATRAS, REINTENTO_MIN, forzarEnvio, HORA_ENVIO]
  );
  for (const { factura_id } of aEnviar) {
    try {
      const res = await handleSifenEnviarPost(req(`/api/facturas/${factura_id}/sifen/enviar`), Promise.resolve({ id: factura_id }), auth, supabase, { soloAmbienteTest: false });
      if (res.ok) r.enviadas++;
      else r.errores_envio++;
    } catch (e) {
      r.errores_envio++;
      console.error(LOG, "enviar", factura_id, e instanceof Error ? e.message : e);
    }
    // La tabla no tiene trigger de updated_at: lo marcamos para medir reintentos y consultas.
    await tocar(pool, empresaId, factura_id);
  }

  // 2) Consultar el resultado de las enviadas.
  const { rows: aConsultar } = await pool.query<{ factura_id: string }>(
    `SELECT fe.factura_id FROM neura.factura_electronica fe
      WHERE fe.empresa_id = $1::uuid
        AND fe.estado_sifen = 'enviado'
        AND fe.sifen_d_prot_cons_lote IS NOT NULL
        AND fe.created_at > now() - make_interval(days => $2)
        AND fe.updated_at < now() - make_interval(mins => $3)
      ORDER BY fe.created_at
      LIMIT ${MAX_POR_CORRIDA}`,
    [empresaId, DIAS_ATRAS + 4, CONSULTA_MIN]
  );
  for (const { factura_id } of aConsultar) {
    try {
      await handleSifenConsultaLotePost(req(`/api/facturas/${factura_id}/sifen/consulta-lote`), Promise.resolve({ id: factura_id }), auth, supabase, { soloAmbienteTest: false });
      r.consultadas++;
      const { rows } = await pool.query<{ estado_sifen: string }>(
        `SELECT estado_sifen FROM neura.factura_electronica WHERE empresa_id = $1::uuid AND factura_id = $2::uuid`,
        [empresaId, factura_id]
      );
      if (rows[0]?.estado_sifen === "aprobado") r.aprobadas++;
      else if (rows[0]?.estado_sifen === "rechazado") r.rechazadas++;
      else await tocar(pool, empresaId, factura_id); // sigue en proceso: espera otro rato
    } catch (e) {
      console.error(LOG, "consultar", factura_id, e instanceof Error ? e.message : e);
      await tocar(pool, empresaId, factura_id);
    }
  }
}

/** Corre el reloj de la consulta para no volver a preguntar en cada vuelta. */
async function tocar(pool: NonNullable<ReturnType<typeof getChatPostgresPool>>, empresaId: string, facturaId: string) {
  await pool
    .query(`UPDATE neura.factura_electronica SET updated_at = now() WHERE empresa_id = $1::uuid AND factura_id = $2::uuid`, [empresaId, facturaId])
    .catch(() => {});
}

// ---------------------------------------------------------------- reloj en el proceso
const CLAVE = "__neura_SIFEN_ENVIO_DIARIO__";
const CADA_MS = 5 * 60_000;

/** Arranca el reloj (una vez por proceso). Desactivable con SIFEN_ENVIO_DIARIO_DISABLED=1. */
export function iniciarEnvioDiarioSifen() {
  const g = globalThis as unknown as Record<string, boolean | undefined>;
  if (g[CLAVE]) return;
  g[CLAVE] = true;
  if (process.env.SIFEN_ENVIO_DIARIO_DISABLED === "1") {
    console.info(LOG, "deshabilitado por SIFEN_ENVIO_DIARIO_DISABLED=1");
    return;
  }
  const vuelta = () => {
    correrEnvioDiario()
      .catch((e) => console.error(LOG, "vuelta", e instanceof Error ? e.message : e))
      .finally(() => setTimeout(vuelta, CADA_MS).unref?.());
  };
  // Primera vuelta al minuto de arrancar (deja terminar el deploy).
  setTimeout(vuelta, 60_000).unref?.();
}
