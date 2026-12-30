"use client";

/**
 * Datos bancarios del proveedor para pagar por transferencia, con botón de copiar en cada dato
 * (y "Copiar todo"), para que quien abona no tenga que tipear nada.
 * Por ahora solo Fastrax; los demás proveedores se irán sumando acá.
 */
import { useState } from "react";
import { Check, Copy, Landmark } from "lucide-react";

type Cuenta = { banco: string; cuenta: string; titular: string; ruc: string };

const CUENTAS: { coincide: RegExp; datos: Cuenta }[] = [
  { coincide: /fastrax/i, datos: { banco: "Itaú", cuenta: "438522", titular: "FASTRAX S.A.", ruc: "80020843-9" } },
];

export function cuentaDeProveedor(nombre: string | null | undefined): Cuenta | null {
  return CUENTAS.find((c) => c.coincide.test(nombre ?? ""))?.datos ?? null;
}

async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = texto; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const okCopia = document.execCommand("copy");
      ta.remove();
      return okCopia;
    } catch { return false; }
  }
}

export function DatosTransferencia({ proveedor, monto }: { proveedor: string; monto?: number | null }) {
  const c = cuentaDeProveedor(proveedor);
  const [copiado, setCopiado] = useState<string | null>(null);
  if (!c) return null;

  const montoNum = Math.round(Number(monto) || 0);
  const filas: { k: string; etiqueta: string; valor: string; copia: string }[] = [
    { k: "banco", etiqueta: "Banco", valor: c.banco, copia: c.banco },
    { k: "cuenta", etiqueta: "Nro. de cuenta", valor: c.cuenta, copia: c.cuenta },
    { k: "titular", etiqueta: "Titular", valor: c.titular, copia: c.titular },
    { k: "ruc", etiqueta: "RUC", valor: c.ruc, copia: c.ruc },
    ...(montoNum > 0 ? [{ k: "monto", etiqueta: "Monto a transferir", valor: `Gs. ${montoNum.toLocaleString("es-PY")}`, copia: String(montoNum) }] : []),
  ];
  const todo = filas.map((f) => `${f.etiqueta}: ${f.valor}`).join("\n");

  async function alCopiar(k: string, texto: string) {
    if (await copiar(texto)) { setCopiado(k); setTimeout(() => setCopiado((x) => (x === k ? null : x)), 1800); }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          <Landmark className="h-3.5 w-3.5" /> Datos para transferencia · {c.titular}
        </p>
        <button type="button" onClick={() => void alCopiar("todo", todo)}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:border-[var(--brand)] hover:text-[var(--brand)]">
          {copiado === "todo" ? <><Check className="h-3.5 w-3.5 text-emerald-600" /> Copiado</> : <><Copy className="h-3.5 w-3.5" /> Copiar todo</>}
        </button>
      </div>
      <div className="divide-y divide-slate-100">
        {filas.map((f) => (
          <div key={f.k} className="flex items-center gap-3 px-4 py-2">
            <span className="w-32 shrink-0 text-xs text-slate-500">{f.etiqueta}</span>
            <span className={`min-w-0 flex-1 truncate text-sm font-semibold tabular-nums ${f.k === "monto" ? "text-slate-900" : "text-slate-800"}`}>{f.valor}</span>
            <button type="button" onClick={() => void alCopiar(f.k, f.copia)} aria-label={`Copiar ${f.etiqueta}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[var(--brand)] transition hover:bg-[var(--brand)]/10">
              {copiado === f.k ? <><Check className="h-3.5 w-3.5 text-emerald-600" /> Copiado</> : <><Copy className="h-3.5 w-3.5" /> Copiar</>}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
