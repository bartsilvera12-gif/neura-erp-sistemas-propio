/**
 * Características / especificaciones técnicas de un producto, en tabla de dos columnas
 * (como las fichas de los proveedores). El texto va una característica por línea:
 * "Nombre: valor" (también acepta viñetas "•" y tabulaciones al pegar desde una tabla).
 * Una línea sin nombre continúa el valor de la anterior (ej. varios puertos).
 */
export function filasEspecificaciones(texto: string | null | undefined): { nombre: string; valores: string[] }[] {
  const filas: { nombre: string; valores: string[] }[] = [];
  for (const cruda of (texto ?? "").split(/\r?\n/)) {
    const linea = cruda.replace(/^[\s•·\-*]+/, "").trim();
    if (!linea) continue;
    const m = /^([^:\t]{1,60}?)\s*(?::|\t)\s*(.*)$/.exec(linea);
    if (m && m[2].trim()) filas.push({ nombre: m[1].trim(), valores: [m[2].trim()] });
    else if (m && !m[2].trim()) filas.push({ nombre: m[1].trim(), valores: [] });
    else if (filas.length > 0) filas[filas.length - 1].valores.push(linea);
    else filas.push({ nombre: "", valores: [linea] });
  }
  return filas;
}

export function Especificaciones({ texto, className = "" }: { texto: string | null | undefined; className?: string }) {
  const filas = filasEspecificaciones(texto);
  if (filas.length === 0) return null;
  return (
    <dl className={`divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white text-xs ${className}`}>
      {filas.map((f, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-3 py-1.5">
          <dt className="text-right font-semibold text-slate-700 [overflow-wrap:anywhere]">{f.nombre}</dt>
          <dd className="text-slate-600 [overflow-wrap:anywhere]">
            {f.valores.map((v, j) => <span key={j} className="block">{v}</span>)}
          </dd>
        </div>
      ))}
    </dl>
  );
}