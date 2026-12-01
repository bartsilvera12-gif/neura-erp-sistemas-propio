import "server-only";

/**
 * Cotización de mercado USD → PYG (valor "tipo Google" / mid-market).
 * Fuente primaria: open.er-api.com (sin API key). Caché en memoria 6 h.
 * Fallback: env USD_PYG_FALLBACK, o un valor conservador, si la red falla.
 *
 * No es una casa de cambio: es el valor de referencia de mercado, que es lo que
 * aparece al buscar el dólar en Google. El usuario puede ajustarlo a mano en el
 * formulario si quiere.
 */

export interface CotizacionMercado {
  venta: number; // Gs por 1 USD
  fuente: string;
  fecha: string; // ISO
  stale?: boolean; // true si vino del fallback
}

const CACHE_MS = 6 * 60 * 60 * 1000; // 6 h
let cache: { value: CotizacionMercado; at: number } | null = null;

function fallbackRate(): number {
  const env = Number(process.env.USD_PYG_FALLBACK);
  return Number.isFinite(env) && env > 0 ? env : 7300; // último recurso
}

export async function getCotizacionMercadoUSD(): Promise<CotizacionMercado> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;

  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: ctrl.signal,
      headers: { accept: "application/json" },
      cache: "no-store",
    });
    clearTimeout(t);
    if (r.ok) {
      const j = (await r.json()) as { result?: string; rates?: Record<string, number>; time_last_update_utc?: string };
      const pyg = Number(j?.rates?.PYG);
      if (j?.result === "success" && Number.isFinite(pyg) && pyg > 0) {
        const value: CotizacionMercado = {
          venta: Math.round(pyg),
          fuente: "Mercado (open.er-api)",
          fecha: j.time_last_update_utc ? new Date(j.time_last_update_utc).toISOString() : new Date().toISOString(),
        };
        cache = { value, at: Date.now() };
        return value;
      }
    }
  } catch (e) {
    console.warn("[getCotizacionMercadoUSD]", e instanceof Error ? e.message : e);
  }

  // Fallback (no cachea como fresco; reintenta a la próxima).
  return { venta: fallbackRate(), fuente: "Fallback", fecha: new Date().toISOString(), stale: true };
}
