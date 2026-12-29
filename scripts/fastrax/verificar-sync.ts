/**
 * Controlador de la sincronización con Fastrax: compara lo que quedó en el ERP contra lo que
 * Fastrax informa en ese momento y revisa que los datos e imágenes estén completos.
 * NO modifica nada: solo lee y arma un informe.
 *
 * Uso:
 *   tsx scripts/fastrax/verificar-sync.ts              informe por consola
 *   tsx scripts/fastrax/verificar-sync.ts --muestra=80 cantidad de imágenes a probar (default 40)
 *
 * Sale con código 1 si hay algún problema grave (para que el scheduler lo marque).
 * Si encuentra algo (grave o aviso) deja un aviso en la campanita del ERP, solo para los
 * usuarios de CONTROL_AVISAR_A (ids separados por coma; por defecto Alan Ayala). No repite
 * un aviso idéntico que el usuario todavía no leyó.
 * Si existe ALERTA_WEBHOOK_URL, manda el resumen ahí cuando hay problemas (o siempre con
 * ALERTA_SIEMPRE=1). El cuerpo es {content: "..."} (formato de webhook de Discord).
 */
import { config } from "dotenv";
import pg from "pg";
import { join } from "path";
import { makeFastraxClient } from "../../src/lib/fastrax/client";
import { precioVentaFastrax } from "../../src/lib/fastrax/precio";
config({ path: join(process.cwd(), ".env.local"), quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";
/** A quién se le avisa por la campanita: Alan Ayala (pedido suyo del 29-dic-2026). */
const AVISAR_A = (process.env.CONTROL_AVISAR_A ?? "e0a28be0-a083-4db4-9231-de5a1cf35df7").split(",").map((x) => x.trim()).filter(Boolean);

/** Aviso en la campanita del ERP. Nunca corta el control: si falla, lo deja escrito en el registro. */
async function avisarCampanita(titulo: string, cuerpo: string, metadata: Record<string, unknown>) {
  const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL!.trim(), max: 1, ssl: { rejectUnauthorized: false } });
  try {
    let n = 0;
    for (const usuarioId of AVISAR_A) {
      const r = await pool.query(
        `INSERT INTO neura.usuario_notificaciones (empresa_id, usuario_id, tipo, titulo, cuerpo, metadata)
         SELECT $1::uuid, $2::uuid, 'fastrax_control', $3, $4, $5::jsonb
          WHERE NOT EXISTS (
            SELECT 1 FROM neura.usuario_notificaciones
             WHERE usuario_id = $2::uuid AND tipo = 'fastrax_control' AND leida_at IS NULL AND titulo = $3 AND cuerpo = $4)`,
        [EMPRESA_NEURA, usuarioId, titulo, cuerpo, JSON.stringify(metadata)],
      );
      n += r.rowCount ?? 0;
    }
    console.log(n ? `\nAviso en la campanita: ${n}.` : "\nYa había un aviso igual sin leer: no se repite.");
  } catch (e) {
    console.error("\nNo se pudo dejar el aviso en la campanita:", e instanceof Error ? e.message : e);
  } finally {
    await pool.end().catch(() => null);
  }
}

type Op98Item = { sku: string | number; pre: string | number; atv: string | number; sal: string | number; promo?: number; precopromo?: string | number };
type Fila = {
  sku: string; nombre: string | null; activo: boolean; publicado_web: boolean; precio_venta: string | null; stock_actual: string | null;
  imagen: string | null; sin_categoria: boolean; sin_especificaciones: boolean; updated_at: Date;
};
type Nivel = "ok" | "aviso" | "grave";
type Control = { nivel: Nivel; titulo: string; detalle: string; ejemplos?: string[] };

const num = (v: unknown) => { const n = Number(v); return v === null || v === undefined || v === "" || !Number.isFinite(n) ? 0 : n; };
const pct = (n: number, total: number) => (total > 0 ? (n * 100) / total : 0);
const muestra = (skus: string[]) => skus.slice(0, 6);

/** Grave si supera `grave` %, aviso si supera `aviso` %, si no está bien. */
function porUmbral(n: number, total: number, aviso: number, grave: number): Nivel {
  const p = pct(n, total);
  return p > grave ? "grave" : p > aviso ? "aviso" : "ok";
}

async function imagenResponde(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: "GET", headers: { Range: "bytes=0-1023" }, signal: AbortSignal.timeout(15000) });
    const tipo = r.headers.get("content-type") ?? "";
    await r.arrayBuffer().catch(() => null);
    return (r.status === 200 || r.status === 206) && tipo.startsWith("image/");
  } catch {
    return false;
  }
}

async function main() {
  const nMuestra = Number((process.argv.find((a) => a.startsWith("--muestra=")) ?? "").split("=")[1]) || 40;
  const controles: Control[] = [];
  const add = (nivel: Nivel, titulo: string, detalle: string, ejemplos?: string[]) => controles.push({ nivel, titulo, detalle, ejemplos });

  // 1. Fastrax responde
  const fx = makeFastraxClient({ url: process.env.FASTRAX_URL ?? "https://sisfxapi.fastrax.com.py:60253/MarketPlace/production.php" });
  let items: Op98Item[] = [];
  try {
    const resp = await fx.call(98);
    if (!fx.ok(resp)) throw new Error(JSON.stringify(fx.header(resp)));
    items = resp.slice(1) as Op98Item[];
    add(items.length >= 1000 ? "ok" : "grave", "Fastrax responde", `${items.length} productos informados por Fastrax.`);
  } catch (e) {
    add("grave", "Fastrax responde", `No se pudo consultar a Fastrax: ${e instanceof Error ? e.message : String(e)}`);
  }
  const fxMap = new Map(items.map((i) => [String(i.sku), i]));

  // 2. Lo que hay en el ERP
  const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL!.trim(), max: 2, ssl: { rejectUnauthorized: false } });
  const { rows } = await pool.query<Fila>(
    `SELECT sku, nombre, activo, publicado_web, precio_venta, stock_actual,
            -- Misma regla que usa el sistema para mostrar la foto.
            COALESCE(NULLIF(btrim(foto_portada_url), ''),
                     CASE WHEN NULLIF(btrim(imagen_path), '') IS NOT NULL THEN $2 || btrim(imagen_path) END,
                     NULLIF(btrim(imagen_url), '')) AS imagen,
            categoria_principal_id IS NULL AS sin_categoria,
            COALESCE(btrim(especificaciones), '') = '' AS sin_especificaciones,
            updated_at
       FROM neura.productos
      WHERE empresa_id = $1::uuid AND sku ~ '^[0-9]+$'`,
    [EMPRESA_NEURA, `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://api.neura.com.py").replace(/\/+$/, "")}/storage/v1/object/public/productos-imagenes/`],
  );
  await pool.end();
  const enErp = new Map(rows.map((r) => [r.sku, r]));
  const activos = rows.filter((r) => r.activo);
  const publicados = activos.filter((r) => r.publicado_web);
  add(activos.length >= 3000 ? "ok" : "grave", "Cantidad de productos",
    `${activos.length} activos, ${activos.filter((r) => num(r.stock_actual) > 0).length} con stock, ${publicados.length} publicados en la tienda.`);

  // 3. La sincronización de stock y precios corrió hace poco
  const ultima = rows.reduce((m, r) => Math.max(m, new Date(r.updated_at).getTime()), 0);
  const minutos = Math.round((Date.now() - ultima) / 60000);
  add(minutos <= 90 ? "ok" : minutos <= 180 ? "aviso" : "grave", "Última actualización",
    ultima ? `Hace ${minutos} minutos (debería ser cada 30).` : "No hay productos de Fastrax cargados.");

  if (items.length) {
    // 4. Stock y precio iguales a los de Fastrax
    const comparables = activos.filter((r) => num(fxMap.get(r.sku)?.pre) > 0);
    const stockMal = comparables.filter((r) => num(r.stock_actual) !== num(fxMap.get(r.sku)!.sal));
    add(porUmbral(stockMal.length, comparables.length, 1, 5), "Stock igual al de Fastrax",
      `${stockMal.length} de ${comparables.length} productos con stock distinto.`, muestra(stockMal.map((r) => `${r.sku} (ERP ${num(r.stock_actual)}, Fastrax ${num(fxMap.get(r.sku)!.sal)})`)));

    const precioMal = comparables.filter((r) => {
      const it = fxMap.get(r.sku)!;
      const prm = num(it.precopromo);
      const esperado = precioVentaFastrax(Number(it.promo) === 1 && prm > 0 ? prm : num(it.pre));
      return Math.abs(num(r.precio_venta) - esperado) > 1;
    });
    add(porUmbral(precioMal.length, comparables.length, 1, 5), "Precio igual a costo de Fastrax + 20 %",
      `${precioMal.length} de ${comparables.length} productos con precio distinto.`, muestra(precioMal.map((r) => r.sku)));

    // 5. El catálogo trajo lo nuevo y dio de baja lo que ya no existe
    const faltan = items.filter((i) => String(i.atv) === "1" && num(i.pre) > 0 && num(i.sal) > 0 && !enErp.has(String(i.sku))).map((i) => String(i.sku));
    // Fastrax informa stock de algunos códigos que no publica en su catálogo (sin nombre ni foto):
    // esos no se cargan nunca, así que unas decenas es lo normal. Si son muchos, el catálogo no corrió.
    add(faltan.length <= 60 ? "ok" : faltan.length <= 150 ? "aviso" : "grave", "Productos nuevos de Fastrax cargados",
      `${faltan.length} códigos con stock en Fastrax no están en el sistema (lo normal son unas decenas que Fastrax no publica en su catálogo).`, muestra(faltan));

    const sobran = activos.filter((r) => !fxMap.has(r.sku)).map((r) => r.sku);
    add(porUmbral(sobran.length, activos.length, 1, 10), "Productos que Fastrax ya no tiene",
      sobran.length === 0 ? "Ningún producto activo falta en Fastrax." : `${sobran.length} productos activos que Fastrax ya no informa.`, muestra(sobran));
  }

  // 6. Coherencia de la tienda
  const pubSinStock = publicados.filter((r) => num(r.stock_actual) <= 0).map((r) => r.sku);
  add(pubSinStock.length === 0 ? "ok" : "grave", "Publicados sin stock", `${pubSinStock.length} productos publicados en la tienda sin stock.`, muestra(pubSinStock));
  const pubSinPrecio = publicados.filter((r) => num(r.precio_venta) <= 0).map((r) => r.sku);
  add(pubSinPrecio.length === 0 ? "ok" : "grave", "Publicados sin precio", `${pubSinPrecio.length} productos publicados con precio 0.`, muestra(pubSinPrecio));

  // 7. Datos completos
  const sinNombre = activos.filter((r) => !r.nombre?.trim() || /^Producto \d+$/.test(r.nombre.trim())).map((r) => r.sku);
  add(porUmbral(sinNombre.length, activos.length, 0, 5), "Nombre del producto", `${sinNombre.length} productos activos sin nombre real.`, muestra(sinNombre));
  const pubSinCategoria = publicados.filter((r) => r.sin_categoria).map((r) => r.sku);
  add(porUmbral(pubSinCategoria.length, publicados.length, 0, 10), "Categoría", `${pubSinCategoria.length} de ${publicados.length} publicados sin categoría.`, muestra(pubSinCategoria));
  const pubSinEspec = publicados.filter((r) => r.sin_especificaciones).map((r) => r.sku);
  add(porUmbral(pubSinEspec.length, publicados.length, 10, 40), "Características", `${pubSinEspec.length} de ${publicados.length} publicados sin características.`, muestra(pubSinEspec));

  // 8. Imágenes
  const pubSinImagen = publicados.filter((r) => !r.imagen).map((r) => r.sku);
  add(porUmbral(pubSinImagen.length, publicados.length, 2, 15), "Imagen cargada", `${pubSinImagen.length} de ${publicados.length} publicados sin imagen.`, muestra(pubSinImagen));

  const conImagen = publicados.filter((r) => r.imagen);
  const elegidos = [...conImagen].sort(() => Math.random() - 0.5).slice(0, nMuestra);
  const rotas: string[] = [];
  for (let i = 0; i < elegidos.length; i += 8) {
    const tanda = elegidos.slice(i, i + 8);
    const res = await Promise.all(tanda.map((r) => imagenResponde(r.imagen!)));
    res.forEach((ok, j) => { if (!ok) rotas.push(tanda[j].sku); });
  }
  add(elegidos.length === 0 ? "aviso" : porUmbral(rotas.length, elegidos.length, 0, 10), "Imágenes que abren",
    elegidos.length === 0 ? "No hay productos publicados con imagen para probar." : `${rotas.length} de ${elegidos.length} imágenes probadas no abren.`, muestra(rotas));

  // Informe
  const graves = controles.filter((c) => c.nivel === "grave");
  const avisos = controles.filter((c) => c.nivel === "aviso");
  const marca: Record<Nivel, string> = { ok: "OK    ", aviso: "AVISO ", grave: "GRAVE " };
  const fecha = new Date().toLocaleString("es-PY", { timeZone: "America/Asuncion", dateStyle: "short", timeStyle: "short" });
  const lineas = [
    `Control de sincronización con Fastrax · ${fecha}`,
    graves.length ? `RESULTADO: ${graves.length} problema(s) grave(s), ${avisos.length} aviso(s)` : avisos.length ? `RESULTADO: sin problemas graves, ${avisos.length} aviso(s)` : "RESULTADO: todo en orden",
    "",
    ...controles.flatMap((c) => [
      `${marca[c.nivel]}${c.titulo}: ${c.detalle}`,
      ...(c.nivel !== "ok" && c.ejemplos?.length ? [`        Ejemplos: ${c.ejemplos.join(", ")}`] : []),
    ]),
  ];
  const informe = lineas.join("\n");
  console.log(informe);

  if (graves.length || avisos.length) {
    const titulo = graves.length
      ? `Control de Fastrax: ${graves.length} problema${graves.length === 1 ? "" : "s"} grave${graves.length === 1 ? "" : "s"}`
      : `Control de Fastrax: ${avisos.length} aviso${avisos.length === 1 ? "" : "s"}`;
    const cuerpo = [...graves, ...avisos].map((c) => `${c.nivel === "grave" ? "Grave" : "Aviso"} · ${c.titulo}: ${c.detalle}`).join("\n").slice(0, 900);
    await avisarCampanita(titulo, cuerpo, { link: "/inventario", graves: graves.length, avisos: avisos.length, fecha });
  }

  const webhook = process.env.ALERTA_WEBHOOK_URL?.trim();
  if (webhook && (graves.length || avisos.length || process.env.ALERTA_SIEMPRE === "1")) {
    try {
      await fetch(webhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: "```\n" + informe.slice(0, 1850) + "\n```" }), signal: AbortSignal.timeout(15000) });
      console.log("\nAviso enviado.");
    } catch (e) {
      console.error("\nNo se pudo enviar el aviso:", e instanceof Error ? e.message : e);
    }
  }
  process.exit(graves.length ? 1 : 0);
}

main().catch((e) => { console.error("El control no pudo terminar:", e); process.exit(2); });
