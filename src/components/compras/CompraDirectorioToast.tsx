"use client";

/**
 * Aviso emergente chico para Directorio (arriba a la derecha, apilado con el de Gastos):
 * compras de ventas ya cobradas que tienen el visto bueno del encargado y esperan su decisión,
 * con Aprobar / Rechazar ahí mismo. Si lo cierran no vuelve a salir para esa compra: queda en
 * la campanita y en Compras → Solicitudes. Para quien no es de Directorio no muestra nada.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { contenedorAvisosDirectorio } from "@/components/layout/avisos-directorio";
import { apiFetch, type ApiError } from "@/erp2/lib/api/client-fetch";

type Compra = {
  id: string; numero: string; proveedor_nombre: string | null; total: number; detalle: string | null;
  items: number; primer_producto: string | null; solicitado_por: string | null; visto_bueno_por: string | null;
};

const LS_KEY = "neura.compraDirectorioCerrados";
const CADA_MS = 60_000;
const MAX_VISIBLES = 3;
const gs = (v: unknown) => `₲ ${Math.round(Number(v) || 0).toLocaleString("es-PY")}`;

function leerCerrados(): string[] {
  try { const v = JSON.parse(localStorage.getItem(LS_KEY) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; }
  catch { return []; }
}

export default function CompraDirectorioToast() {
  const [compras, setCompras] = useState<Compra[]>([]);
  const [cerrados, setCerrados] = useState<string[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [montado, setMontado] = useState(false);
  const esDirectorio = useRef<boolean | null>(null);

  const cargar = useCallback(async () => {
    if (esDirectorio.current === false) return;
    try {
      const r = await apiFetch<{ es_directorio: boolean; compras: Compra[] }>("/api/v2/compras/directorio", { cache: "no-store" });
      esDirectorio.current = r.es_directorio;
      setCompras(r.compras ?? []);
    } catch (e) {
      const st = (e as ApiError).status;
      if (st === 401 || st === 403) esDirectorio.current = false;
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCerrados(leerCerrados());
    setMontado(true);
    void cargar();
    const t = setInterval(() => { if (document.visibilityState === "visible") void cargar(); }, CADA_MS);
    const alResolver = () => void cargar();
    window.addEventListener("neura:compra-directorio", alResolver);
    return () => { clearInterval(t); window.removeEventListener("neura:compra-directorio", alResolver); };
  }, [cargar]);

  function cerrar(id: string) {
    setCerrados((c) => {
      const n = Array.from(new Set([...c, id])).slice(-200);
      try { localStorage.setItem(LS_KEY, JSON.stringify(n)); } catch { /* noop */ }
      return n;
    });
  }

  function resuelto(id: string, texto: string) {
    setCompras((g) => g.filter((x) => x.id !== id));
    setAviso(texto);
    setTimeout(() => setAviso(null), 3500);
    window.dispatchEvent(new Event("neura:compra-resuelta"));
  }

  const visibles = compras.filter((g) => !cerrados.includes(g.id));
  if (!montado || (visibles.length === 0 && !aviso)) return null;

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
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#3F8E91]">Compra por aprobar</p>
              <button type="button" onClick={() => cerrar(g.id)} aria-label="Cerrar aviso" title="Cerrar (queda en la campanita)"
                className="-mr-1 -mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-semibold text-slate-800">{g.numero} · {g.proveedor_nombre || "Proveedor"}</p>
              <p className="shrink-0 text-sm font-bold tabular-nums text-slate-900">{gs(g.total)}</p>
            </div>
            <p className="truncate text-xs text-slate-500">{g.primer_producto || "Sin productos"}{g.items > 1 ? ` y ${g.items - 1} más` : ""}</p>
            {g.detalle ? <p className="truncate text-[11px] text-slate-500">{g.detalle}</p> : null}
            <p className="mt-0.5 truncate text-[11px] text-slate-400">
              {g.solicitado_por ? `Vendió ${g.solicitado_por}` : ""}{g.solicitado_por && g.visto_bueno_por ? " · " : ""}{g.visto_bueno_por ? `visto bueno de ${g.visto_bueno_por}` : ""}
            </p>
            <div className="mt-2"><Acciones id={g.id} onResuelto={(t) => resuelto(g.id, t)} /></div>
          </div>
        </div>
      ))}
      {visibles.length > MAX_VISIBLES ? (
        <p className="pointer-events-auto rounded-lg bg-white/90 px-2 py-1 text-center text-[11px] font-medium text-slate-500 shadow">y {visibles.length - MAX_VISIBLES} más en Compras → Solicitudes</p>
      ) : null}
    </div>,
    contenedorAvisosDirectorio()
  );
}

function Acciones({ id, onResuelto }: { id: string; onResuelto: (texto: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function enviar(accion: "aprobar" | "rechazar") {
    if (busy) return;
    if (accion === "rechazar" && motivo.trim().length < 3) return;
    setBusy(true); setError(null);
    try {
      await apiFetch(`/api/v2/compras/directorio/${id}`, { method: "POST", body: JSON.stringify({ accion, motivo: motivo.trim() }) });
      onResuelto(accion === "aprobar" ? "Compra aprobada: pasó a Por pagar." : "Compra rechazada.");
    } catch (e) {
      if ((e as ApiError).status === 409) onResuelto("Esa compra ya había sido resuelta.");
      else setError((e as Error).message);
    } finally { setBusy(false); }
  }

  return rechazando ? (
    <div className="space-y-1.5">
      <input autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300}
        onKeyDown={(e) => { if (e.key === "Enter") void enviar("rechazar"); }} placeholder="Motivo del rechazo (obligatorio)"
        className="w-full rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-100" />
      <div className="flex gap-1.5">
        <button type="button" onClick={() => { setRechazando(false); setMotivo(""); }} disabled={busy}
          className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50">Volver</button>
        <button type="button" onClick={() => void enviar("rechazar")} disabled={busy || motivo.trim().length < 3}
          className="flex-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-40">{busy ? "Rechazando…" : "Confirmar rechazo"}</button>
      </div>
      {error ? <p className="text-[11px] text-rose-600">{error}</p> : null}
    </div>
  ) : (
    <div>
      <div className="flex gap-1.5">
        <button type="button" onClick={() => setRechazando(true)} disabled={busy}
          className="flex-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-40">Rechazar</button>
        <button type="button" onClick={() => void enviar("aprobar")} disabled={busy}
          className="flex-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-40">{busy ? "Aprobando…" : "Aprobar"}</button>
      </div>
      {error ? <p className="mt-1 text-[11px] text-rose-600">{error}</p> : null}
    </div>
  );
}
