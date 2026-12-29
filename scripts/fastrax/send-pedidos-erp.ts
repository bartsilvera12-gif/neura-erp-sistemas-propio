/**
 * Envía a Fastrax los pedidos de venta que alguien mandó con el botón "Pedir a Fastrax"
 * (filas 'pendiente' de neura.pedido_fastrax_envios) y sigue el estado de los ya enviados.
 *
 * Reglas:
 *   - Solo envía lo que un usuario pidió enviar: sin fila pendiente no manda nada.
 *   - Manda únicamente los productos de Fastrax del pedido (SKU numérico), op 12.
 *   - Idempotente: `codigo` es el `ped` de Fastrax; si ya existe (estatus 70) se toma como enviado.
 *   - Un pedido cancelado no se envía.
 *   - Error de red: reintenta hasta MAX_INTENTOS. Rechazo de Fastrax: queda en 'error' (se
 *     reintenta a mano desde el pedido). En ambos casos avisa por la campanita a quien lo pidió.
 *   - Envío correcto: también avisa por la campanita a quien lo pidió.
 *   - Estado (op 13): cada 10 minutos por pedido, hasta Entregado o Borrado.
 *
 *   --dry   muestra lo que haría, sin llamar a Fastrax ni escribir.
 */
import pg from "pg";
import { config } from "dotenv";
import { makeFastraxClient } from "../../src/lib/fastrax/client";
config({ path: ".env.local", quiet: true });

const MAX_INTENTOS = 5;
const dry = process.argv.includes("--dry");
const SIT: Record<number, string> = { 1: "Emitido", 2: "Borrado", 3: "Pagado", 4: "Separando", 5: "Separado", 6: "Expedido", 7: "Entregado", 8: "RMA", 9: "Devuelto" };

/** Método de pago del pedido → pgt de Fastrax (1 = tarjeta, 2 = boleta / transferencia, 3 = otros). */
function mapPago(pago: string | null): string {
  const p = (pago ?? "").toLowerCase();
  if (p.includes("tarjeta") || p.includes("card")) return "1";
  if (p.includes("transfer") || p.includes("deposit") || p.includes("boleta")) return "2";
  return "3";
}

type Envio = {
  id: string; empresa_id: string; pedido_id: string; codigo: string; intentos: number; solicitado_por: string | null;
  numero: number | null; estado_pedido: string; metodo_pago: string | null;
};

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL!.trim(), max: 2, ssl: { rejectUnauthorized: false } });
  const fx = makeFastraxClient({ url: process.env.FASTRAX_URL ?? "https://sisfxapi.fastrax.com.py:60253/MarketPlace/production.php" });

  const evento = (pedidoId: string, detalle: string) => pool.query(
    `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre)
     SELECT p.id, p.estado, $2, 'Fastrax (automático)' FROM neura.pedidos_venta p WHERE p.id = $1::uuid`,
    [pedidoId, detalle]
  );
  const avisar = async (e: Envio, titulo: string, cuerpo: string) => {
    if (!e.solicitado_por) return;
    await pool.query(
      `INSERT INTO neura.usuario_notificaciones (empresa_id, usuario_id, tipo, titulo, cuerpo, metadata)
       VALUES ($1::uuid, $2::uuid, 'fastrax_control', $3, $4, $5::jsonb)`,
      [e.empresa_id, e.solicitado_por, titulo, cuerpo.slice(0, 900), JSON.stringify({ link: `/ventas/pedidos?pedido=${e.pedido_id}`, pedido_id: e.pedido_id })]
    ).catch((err) => console.error("  aviso:", err instanceof Error ? err.message : err));
  };
  const fallar = async (e: Envio, mensaje: string, respuesta: unknown, definitivo: boolean) => {
    const intentos = e.intentos + 1;
    const queda = definitivo || intentos >= MAX_INTENTOS ? "error" : "pendiente";
    await pool.query(
      `UPDATE neura.pedido_fastrax_envios SET estado = $2, intentos = $3, ultimo_error = $4, ultima_respuesta = $5::jsonb, updated_at = now() WHERE id = $1::uuid`,
      [e.id, queda, intentos, mensaje.slice(0, 500), respuesta ? JSON.stringify(respuesta) : null]
    );
    console.warn(`  ✗ pedido #${e.numero}: ${mensaje}${queda === "pendiente" ? " (se reintenta)" : ""}`);
    if (queda === "error") {
      await evento(e.pedido_id, `No se pudo enviar a Fastrax: ${mensaje}`);
      await avisar(e, `No se pudo enviar a Fastrax el pedido #${e.numero}`, `${mensaje}\nAbrí el pedido y tocá "Reintentar envío".`);
    }
  };

  // 1) Envíos pendientes
  const { rows: pendientes } = await pool.query<Envio>(
    `SELECT f.id, f.empresa_id, f.pedido_id, f.codigo, f.intentos, f.solicitado_por, p.numero, p.estado AS estado_pedido, p.metodo_pago
       FROM neura.pedido_fastrax_envios f JOIN neura.pedidos_venta p ON p.id = f.pedido_id
      WHERE f.estado = 'pendiente' ORDER BY f.solicitado_at LIMIT 20`
  );
  if (pendientes.length) console.log(`Pedidos por enviar a Fastrax: ${pendientes.length}`);
  for (const e of pendientes) {
    if (e.estado_pedido === "cancelado") { await fallar(e, "El pedido está cancelado: no se envió", null, true); continue; }
    const { rows: items } = await pool.query<{ sku: string; cantidad: number }>(
      `SELECT trim(i.sku) AS sku, sum(i.cantidad)::float AS cantidad FROM neura.pedido_venta_items i
        WHERE i.pedido_id = $1::uuid AND trim(COALESCE(i.sku, '')) ~ '^[0-9]+$' GROUP BY 1 ORDER BY 1`,
      [e.pedido_id]
    );
    if (!items.length) { await fallar(e, "El pedido no tiene productos de Fastrax", null, true); continue; }
    if (items.some((i) => !Number.isInteger(i.cantidad) || i.cantidad <= 0)) { await fallar(e, "Hay una cantidad que no es un número entero", null, true); continue; }
    const payload = {
      ped: e.codigo,
      sku: items.map((i) => i.sku).join(","),
      gra: items.map(() => "").join(","),
      qtd: items.map((i) => String(i.cantidad)).join(","),
      pgt: mapPago(e.metodo_pago),
    };
    console.log(`[pedido #${e.numero} · ${e.codigo}] op 12 →`, { sku: payload.sku, qtd: payload.qtd, pgt: payload.pgt });
    if (dry) continue;

    let resp;
    try {
      resp = await fx.call(12, payload);
    } catch (err) {
      await fallar(e, `Fastrax no respondió: ${err instanceof Error ? err.message : String(err)}`, null, false);
      continue;
    }
    const cab = (resp[0] ?? {}) as Record<string, unknown>;
    const estatus = Number(cab.estatus);
    const cuerpo = resp[1] as Record<string, unknown> | undefined;
    if (estatus !== 0 && estatus !== 70) {
      await fallar(e, `Fastrax rechazó el pedido (${estatus}): ${String(cab.cestatus ?? "sin detalle")}`, resp, true);
      continue;
    }
    const pdc = Number(cuerpo?.pdc) || Number(cuerpo?.ped) || null;
    const sit = Number(cuerpo?.sit) || null;
    await pool.query(
      `UPDATE neura.pedido_fastrax_envios
          SET estado = 'enviado', intentos = intentos + 1, fastrax_pedido_id = COALESCE($2, fastrax_pedido_id), sit_fastrax = COALESCE($3, sit_fastrax),
              ultimo_error = NULL, ultima_respuesta = $4::jsonb, enviado_at = COALESCE(enviado_at, now()), updated_at = now()
        WHERE id = $1::uuid`,
      [e.id, pdc, sit, JSON.stringify(resp)]
    );
    await evento(e.pedido_id, `Enviado a Fastrax${pdc ? `: pedido Nº ${pdc}` : ""} (código ${e.codigo})`);
    await avisar(e, `Fastrax recibió el pedido #${e.numero}`, `Se envió correctamente${pdc ? ` (Nº ${pdc} en Fastrax)` : ""}. Ya se puede cobrar en caja.`);
    console.log(`  ✓ ${estatus === 0 ? "creado" : "ya existía"}${pdc ? ` · Nº ${pdc}` : ""}`);
  }

  // 2) Estado de los ya enviados (cada 10 minutos por pedido)
  const { rows: enviados } = await pool.query<{ id: string; pedido_id: string; codigo: string; sit_fastrax: number | null; numero: number | null }>(
    `SELECT f.id, f.pedido_id, f.codigo, f.sit_fastrax, p.numero
       FROM neura.pedido_fastrax_envios f JOIN neura.pedidos_venta p ON p.id = f.pedido_id
      WHERE f.estado = 'enviado' AND (f.sit_fastrax IS NULL OR f.sit_fastrax NOT IN (2, 7))
        AND (f.consultado_at IS NULL OR f.consultado_at < now() - interval '10 minutes')
      ORDER BY f.consultado_at NULLS FIRST LIMIT 30`
  );
  for (const r of enviados) {
    if (dry) { console.log(`[dry] estado de ${r.codigo}`); continue; }
    try {
      const resp = await fx.call(13, { ped: r.codigo });
      const cab = (resp[0] ?? {}) as Record<string, unknown>;
      const sit = Number((resp[1] as Record<string, unknown> | undefined)?.sit) || null;
      if (Number(cab.estatus) === 0 && sit && sit !== r.sit_fastrax) {
        await pool.query(
          `UPDATE neura.pedido_fastrax_envios SET sit_fastrax = $2, ultima_respuesta = $3::jsonb, consultado_at = now(), updated_at = now() WHERE id = $1::uuid`,
          [r.id, sit, JSON.stringify(resp)]
        );
        await evento(r.pedido_id, `Fastrax: el pedido pasó a "${SIT[sit] ?? sit}"`);
        console.log(`pedido #${r.numero}: Fastrax ${r.sit_fastrax ?? "-"} → ${sit} (${SIT[sit] ?? "?"})`);
      } else {
        await pool.query(`UPDATE neura.pedido_fastrax_envios SET consultado_at = now() WHERE id = $1::uuid`, [r.id]);
      }
    } catch (err) {
      console.warn(`✗ estado de ${r.codigo}: ${err instanceof Error ? err.message : err}`);
    }
  }
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
