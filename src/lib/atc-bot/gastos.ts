import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { getChatServiceClientForEmpresa } from "@/lib/supabase/chat-service-role-empresa";

/**
 * Gasto del bot de ATC en el modelo de IA. Cada llamada al modelo anota tokens y dólares en
 * atc_bot_gastos, a nombre de la empresa que se está atendiendo (la fija quien arranca el trabajo).
 */
const ctx = new AsyncLocalStorage<{ empresaId: string; tipo: string }>();

/** Desde acá, lo que llame al modelo en este flujo se anota a esta empresa. */
export function anotarGastosA(empresaId: string, tipo: string): void {
  ctx.enterWith({ empresaId, tipo });
}

/** US$ por millón de tokens: entrada, escritura de caché (5 min), lectura de caché, salida. */
const PRECIOS: { patron: RegExp; p: [number, number, number, number] }[] = [
  { patron: /sonnet-5/, p: [2, 2.5, 0.1, 10] },
  { patron: /opus-5/, p: [4, 5, 0.2, 20] },
  { patron: /haiku-5/, p: [0.1, 0.125, 0.01, 0.5] },
  { patron: /fable-5/, p: [8, 10, 0.2, 40] },
  { patron: /sonnet-4/, p: [3, 3.75, 0.3, 15] },
];

type Uso = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

export function costoUsd(modelo: string, u: Uso): number {
  const p = PRECIOS.find((x) => x.patron.test(modelo))?.p ?? PRECIOS[0].p;
  return (
    ((u.input_tokens ?? 0) * p[0] +
      (u.cache_creation_input_tokens ?? 0) * p[1] +
      (u.cache_read_input_tokens ?? 0) * p[2] +
      (u.output_tokens ?? 0) * p[3]) /
    1_000_000
  );
}

/** Anota una llamada. Nunca corta el flujo del bot si falla. */
export async function anotarGasto(modelo: string, uso: Uso | null | undefined, tipoLlamada: string): Promise<void> {
  const c = ctx.getStore();
  if (!c || !uso) return;
  try {
    const sb = await getChatServiceClientForEmpresa(c.empresaId);
    await sb.from("atc_bot_gastos").insert({
      empresa_id: c.empresaId,
      fecha: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(new Date()),
      tipo: `${c.tipo}:${tipoLlamada}`,
      modelo,
      input_tokens: uso.input_tokens ?? 0,
      output_tokens: uso.output_tokens ?? 0,
      cache_read_tokens: uso.cache_read_input_tokens ?? 0,
      cache_write_tokens: uso.cache_creation_input_tokens ?? 0,
      usd: Math.round(costoUsd(modelo, uso) * 1e6) / 1e6,
    });
  } catch {
    /* sin tabla o sin conexión: no frena al bot */
  }
}
