/**
 * Ficha técnica de Fastrax (HTML, op 2 `des`) → texto de `productos.especificaciones`:
 * una característica por línea, "Nombre: valor".
 */
const MAX = 6000;

const ENTIDADES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", bull: "•", deg: "°", times: "×", reg: "®", trade: "™", ndash: "–", mdash: "—", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", uuml: "ü" };

function entidades(t: string): string {
  return t
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-zA-Z]+);/g, (m, n) => ENTIDADES[n] ?? m);
}

/** Texto de un fragmento HTML: cada <br>, párrafo o ítem es una línea. */
function lineasDe(html: string): string[] {
  const t = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|ul|ol|tr|table)>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return entidades(t)
    .split("\n")
    .map((l) => l.replace(/[\s\u00a0]+/g, " ").trim())
    .filter((l) => l && l !== "•" && l !== ":");
}

/**
 * Las tablas de ficha técnica (dos columnas) se leen fila por fila; si el valor tiene varias
 * líneas (ej. puertos), las siguientes quedan debajo, sin nombre.
 */
export function aEspecificaciones(crudo: string): string {
  const out: string[] = [];
  const conTablas = crudo.replace(/\r/g, "").replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_, fila: string) => {
    const celdas = [...fila.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => lineasDe(m[1]));
    if (celdas.length === 0) return "\n";
    const nombre = celdas[0].join(" ").replace(/\s*:\s*$/, "").trim();
    const valores = celdas.slice(1).flat();
    if (!nombre && valores.length === 0) return "\n";
    const lineas = valores.length === 0 ? [nombre] : nombre ? [`${nombre}: ${valores[0]}`, ...valores.slice(1)] : valores;
    return `\n${lineas.join("\n")}\n`;
  });
  for (const l of lineasDe(conTablas)) out.push(l.replace(/\s*:\s*/, ": ").replace(/:\s*$/, ":"));
  return out.join("\n").slice(0, MAX).trim();
}

/** Primera fuente de Fastrax que deja algo útil: `des` (tabla completa), `car`, `bre` (resumen). */
export function especificacionesDeDetalle(d: { des?: string; car?: string; bre?: string }, decode: (v: unknown) => string): string {
  for (const crudo of [decode(d.des), decode(d.car), decode(d.bre)]) {
    const limpio = aEspecificaciones(crudo);
    if (limpio) return limpio;
  }
  return "";
}
