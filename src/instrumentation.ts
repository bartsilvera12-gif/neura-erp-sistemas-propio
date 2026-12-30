/**
 * Next.js llama a register() una sola vez al arrancar el servidor.
 *
 * El contenedor en Argentina no tiene conectividad IPv6: sin esto, cualquier
 * fetch saliente a un host detrás de Cloudflare (Anthropic, Cambios Chaco, etc.)
 * se resuelve a IPv6 y falla. Preferir IPv4 lo arregla para todo el proceso.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const dns = await import("node:dns");
    try {
      dns.setDefaultResultOrder("ipv4first");
    } catch {
      /* noop */
    }
    // Facturas electrónicas: envío a SIFEN al final del día (22:00 PY) y consulta de resultados.
    try {
      const { iniciarEnvioDiarioSifen } = await import("@/lib/sifen/envio-diario");
      iniciarEnvioDiarioSifen();
    } catch (e) {
      console.error("[instrumentation] envío diario SIFEN", e instanceof Error ? e.message : e);
    }
    // Bot de ATC: avisa a los clientes cuando sus tickets quedan resueltos.
    try {
      const { iniciarAvisosTicketsAtc } = await import("@/lib/atc-bot/tickets-resueltos");
      iniciarAvisosTicketsAtc();
    } catch (e) {
      console.error("[instrumentation] avisos de tickets ATC", e instanceof Error ? e.message : e);
    }
  }
}
