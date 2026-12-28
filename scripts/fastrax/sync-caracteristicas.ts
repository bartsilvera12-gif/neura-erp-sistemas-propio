/**
 * Características de Fastrax → neura.productos.especificaciones (empresa Neura).
 *
 * Toma la ficha técnica de Fastrax (op 2: `des`, y si no hay, `car` o `bre`). Solo LEE de Fastrax y solo ESCRIBE la columna `especificaciones`.
 * No toca precios, stock, nombres ni publicación. Por defecto no pisa las características que
 * alguien ya cargó a mano (solo completa las vacías).
 *
 * Flags:
 *   --dry        : no escribe; muestra muestras y resumen
 *   --confirm    : escribe
 *   --limit=N    : solo los primeros N productos (prueba)
 *   --pisar      : también reemplaza las que ya tienen texto
 *   --batch=N    : SKUs por llamada (default 100)
 *
 * Credenciales: FASTRAX_COD y FASTRAX_PAS por variables de entorno (no van al repo).
 */
import { config } from "dotenv";
import pg from "pg";
import { join } from "path";
import { makeFastraxClient } from "../../src/lib/fastrax/client";
import { aEspecificaciones } from "../../src/lib/fastrax/especificaciones";
config({ path: join(process.cwd(), ".env.local"), quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";
const MAX = 6000;

function arg(nombre: string, def: number): number {
  const a = process.argv.find((x) => x.startsWith(`--${nombre}=`));
  return a ? Number(a.split("=")[1]) || def : def;
}

// Fastrax devuelve los textos con urlencode (+ para espacio, %XX para el resto).
function decode(v: unknown): string {
  if (v === null || v === undefined) return "";
  const raw = String(v);
  try {
    return decodeURIComponent(raw.replace(/\+/g, " "));
  } catch {
    return raw;
  }
}

async function main() {
  const dry = process.argv.includes("--dry");
  const confirm = process.argv.includes("--confirm");
  const pisar = process.argv.includes("--pisar");
  if (dry === confirm) {
    console.error("Pasá --dry o --confirm.");
    process.exit(2);
  }
  const limit = arg("limit", 0);
  const batch = arg("batch", 100);

  const fx = makeFastraxClient({ url: process.env.FASTRAX_URL ?? "https://sisfxapi.fastrax.com.py:60253/MarketPlace/production.php" });
  const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL!.trim(), max: 2, ssl: { rejectUnauthorized: false } });

  try {
    const { rows } = await pool.query<{ id: string; sku: string; nombre: string; tiene: boolean }>(
      `SELECT id::text AS id, sku, nombre, COALESCE(btrim(especificaciones), '') <> '' AS tiene
         FROM neura.productos
        WHERE empresa_id = $1::uuid AND COALESCE(activo, true) AND sku ~ '^[0-9]+$'
        ORDER BY sku ${limit > 0 ? `LIMIT ${Math.floor(limit)}` : ""}`,
      [EMPRESA_NEURA]
    );
    const pendientes = pisar ? rows : rows.filter((r) => !r.tiene);
    console.log(`Productos activos con SKU de Fastrax: ${rows.length}. A consultar: ${pendientes.length}${pisar ? " (pisando las cargadas)" : " (solo las vacías)"}.`);

    const nuevas = new Map<string, string>();
    let sinDato = 0, noExiste = 0, fallidos = 0;
    const muestras: { sku: string; nombre: string; crudo: string; limpio: string }[] = [];
    const porSku = new Map(pendientes.map((r) => [r.sku, r]));

    for (let i = 0; i < pendientes.length; i += batch) {
      const lote = pendientes.slice(i, i + batch).map((r) => r.sku);
      let resp;
      try {
        resp = await fx.productDetails(lote.join(","));
      } catch (e) {
        fallidos += lote.length;
        console.warn(`  ! lote ${i}: ${(e as Error).message.slice(0, 120)}`);
        continue;
      }
      if (!fx.ok(resp)) {
        fallidos += lote.length;
        console.warn(`  ! lote ${i}: ${JSON.stringify(fx.header(resp)).slice(0, 200)}`);
        continue;
      }
      for (const d of resp.slice(1) as Array<{ sku?: string | number; sta?: number; car?: string; des?: string; bre?: string }>) {
        const sku = String(d.sku ?? "");
        if (!porSku.has(sku)) continue;
        if (d.sta === 9) { noExiste++; continue; }
        // La ficha técnica completa viene en `des` (tabla); `bre` es el resumen; `car` suele venir vacío.
        const crudo = [decode(d.des), decode(d.car), decode(d.bre)].find((x) => aEspecificaciones(x)) ?? "";
        const limpio = aEspecificaciones(crudo);
        if (!limpio) { sinDato++; continue; }
        nuevas.set(sku, limpio);
        if (muestras.length < 4 && (muestras.length < 2 || /</.test(crudo))) muestras.push({ sku, nombre: porSku.get(sku)!.nombre, crudo, limpio });
      }
      if ((i / batch) % 10 === 0) console.log(`  ${Math.min(i + batch, pendientes.length)}/${pendientes.length} · con características: ${nuevas.size}`);
    }

    console.log(`\nResultado: con características ${nuevas.size} · sin dato en Fastrax ${sinDato} · no existe en Fastrax ${noExiste} · lotes fallidos ${fallidos}.`);
    const largos = [...nuevas.values()].map((v) => v.length).sort((a, b) => a - b);
    if (largos.length) console.log(`Largo (caracteres): mediana ${largos[Math.floor(largos.length / 2)]}, máximo ${largos[largos.length - 1]}, cortadas a ${MAX}: ${largos.filter((l) => l >= MAX - 1).length}.`);
    for (const m of muestras) {
      console.log(`\n── ${m.sku} · ${m.nombre}\n[crudo] ${m.crudo.slice(0, 500)}\n[queda]\n${m.limpio.slice(0, 700)}`);
    }

    if (dry) return;

    let escritos = 0;
    const lista = [...nuevas.entries()];
    for (let i = 0; i < lista.length; i += 200) {
      const parte = lista.slice(i, i + 200);
      const r = await pool.query(
        `UPDATE neura.productos p SET especificaciones = v.txt
           FROM (SELECT unnest($2::text[]) AS sku, unnest($3::text[]) AS txt) v
          WHERE p.empresa_id = $1::uuid AND p.sku = v.sku ${pisar ? "" : "AND COALESCE(btrim(p.especificaciones), '') = ''"}`,
        [EMPRESA_NEURA, parte.map((x) => x[0]), parte.map((x) => x[1])]
      );
      escritos += r.rowCount ?? 0;
    }
    console.log(`\n✓ Características guardadas en ${escritos} productos.`);
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error("Error:", e instanceof Error ? e.message : e);
  process.exit(1);
});
