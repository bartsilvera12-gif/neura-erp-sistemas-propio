"use client";

/**
 * Aviso emergente chico (arriba a la derecha) para Directorio: gastos que ya tienen el
 * visto bueno del encargado y esperan su decisión, con Aprobar / Rechazar ahí mismo.
 * Si lo cierran, no vuelve a salir para ese gasto: queda en la campanita, también con
 * Aprobar / Rechazar. Para quien no es de Directorio no muestra nada ni vuelve a consultar.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { contenedorAvisosDirectorio } from "@/components/layout/avisos-directorio";
import { getGastosDirectorio, type GastoDirectorio } from "@/lib/gastos/servicios-client";
import AccionesDirectorioGasto from "./AccionesDirectorioGasto";

const LS_KEY = "neura.gastoDirectorioCerrados";
const CADA_MS = 60_000;
const MAX_VISIBLES = 3;
const gs = (v: unknown) => `₲ ${Math.round(Number(v) || 0).toLocaleString("es-PY")}`;

function leerCerrados(): string[] {
  try { const v = JSON.parse(localStorage.getItem(LS_KEY) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; }
  catch { return []; }
}

export default function GastoDirectorioToast() {
  const [gastos, setGastos] = useState<GastoDirectorio[]>([]);
  const [cerrados, setCerrados] = useState<string[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const esDirectorio = useRef<boolean | null>(null);
  const [montado, setMontado] = useState(false);

  const cargar = useCallback(async () => {
    if (esDirectorio.current === false) return;
    const r = await getGastosDirectorio();
    if (!r.ok) { if (r.status === 401 || r.status === 403) esDirectorio.current = false; return; }
    esDirectorio.current = r.data.es_directorio;
    setGastos(r.data.gastos);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCerrados(leerCerrados());
    setMontado(true);
    void cargar();
    const t = setInterval(() => { if (document.visibilityState === "visible") void cargar(); }, CADA_MS);
    // Otra parte de la pantalla (campanita, bandeja) resolvió un gasto: refrescar.
    const alResolver = () => void cargar();
    window.addEventListener("neura:gasto-directorio", alResolver);
    return () => { clearInterval(t); window.removeEventListener("neura:gasto-directorio", alResolver); };
  }, [cargar]);

  function cerrar(id: string) {
    setCerrados((c) => {
      const n = Array.from(new Set([...c, id])).slice(-200);
      try { localStorage.setItem(LS_KEY, JSON.stringify(n)); } catch { /* noop */ }
      return n;
    });
  }

  function resuelto(id: string, r: "aprobado" | "rechazado" | "ya_resuelto") {
    setGastos((g) => g.filter((x) => x.id !== id));
    setAviso(r === "aprobado" ? "Gasto aprobado." : r === "rechazado" ? "Gasto rechazado." : "Ese gasto ya había sido resuelto.");
    setTimeout(() => setAviso(null), 3500);
    window.dispatchEvent(new Event("neura:gasto-resuelto"));
  }

  const visibles = gastos.filter((g) => !cerrados.includes(g.id));
  if (!montado || (visibles.length === 0 && !aviso)) return null;

  // Portal al <body>: la barra superior usa desenfoque/recorte y, dibujado adentro, el
  // aviso quedaba atrapado en ella y no se veía.
  return createPortal(
    <div className="pointer-events-none flex flex-col gap-2">
      {aviso ? (
        <div className="pointer-events-auto rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-lg">{aviso}</div>
      ) : null}
      {visibles.slice(0, MAX_VISIBLES).map((g) => (
        <div key={g.id} className="pointer-events-auto overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg ring-1 ring-black/5">
          <div className="h-0.5 bg-gradient-to-r from-[#4FAEB2] to-[#3F8E91]" />
          <div className="p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#3F8E91]">Gasto por aprobar</p>
              <button type="button" onClick={() => cerrar(g.id)} aria-label="Cerrar aviso" title="Cerrar (queda en la campanita)"
                className="-mr-1 -mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-semibold text-slate-800">{g.categoria || "Gasto"}</p>
              <p className="shrink-0 text-sm font-bold tabular-nums text-slate-900">{gs(g.total)}</p>
            </div>
            <p className="truncate text-xs text-slate-500">{g.descripcion || "Sin descripción"}</p>
            <p className="mt-0.5 truncate text-[11px] text-slate-400">
              {g.solicitado_por ? `Pidió ${g.solicitado_por}` : ""}{g.solicitado_por && g.preaprobado_por ? " · " : ""}{g.preaprobado_por ? `visto bueno de ${g.preaprobado_por}` : ""}
            </p>
            <div className="mt-2">
              <AccionesDirectorioGasto gastoId={g.id} compacto onResuelto={(r) => resuelto(g.id, r)} />
            </div>
          </div>
        </div>
      ))}
      {visibles.length > MAX_VISIBLES ? (
        <p className="pointer-events-auto rounded-lg bg-white/90 px-2 py-1 text-center text-[11px] font-medium text-slate-500 shadow">y {visibles.length - MAX_VISIBLES} más en Gastos</p>
      ) : null}
    </div>,
    contenedorAvisosDirectorio()
  );
}
