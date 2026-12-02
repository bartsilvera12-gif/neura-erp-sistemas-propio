"use client";

/**
 * Botones Aprobar / Rechazar de Directorio para un gasto (decisión final).
 * Los usan el aviso emergente, la campanita y el detalle del gasto. Rechazar pide
 * el motivo (obligatorio) ahí mismo, sin abrir otra pantalla.
 */
import { useState } from "react";
import { resolverGastoDirectorio } from "@/lib/gastos/servicios-client";

export default function AccionesDirectorioGasto({
  gastoId, onResuelto, compacto = false,
}: {
  gastoId: string;
  /** Se llama cuando el gasto quedó resuelto (por este usuario o porque ya lo había resuelto otro). */
  onResuelto: (resultado: "aprobado" | "rechazado" | "ya_resuelto") => void;
  compacto?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function enviar(accion: "aprobar" | "rechazar") {
    if (busy) return;
    if (accion === "rechazar" && motivo.trim().length < 3) return;
    setBusy(true); setError(null);
    try {
      const r = await resolverGastoDirectorio(gastoId, accion, motivo.trim());
      if (r.ok) { onResuelto(accion === "aprobar" ? "aprobado" : "rechazado"); return; }
      if (r.status === 409) { onResuelto("ya_resuelto"); return; }
      setError(r.error);
    } finally { setBusy(false); }
  }

  const alto = compacto ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm";
  return (
    <div onClick={(e) => e.stopPropagation()}>
      {rechazando ? (
        <div className="space-y-1.5">
          <input autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300}
            onKeyDown={(e) => { if (e.key === "Enter") void enviar("rechazar"); }}
            placeholder="Motivo del rechazo (obligatorio)"
            className="w-full rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-200" />
          <div className="flex gap-1.5">
            <button type="button" onClick={() => { setRechazando(false); setMotivo(""); }} disabled={busy}
              className={`flex-1 rounded-lg border border-slate-200 bg-white font-semibold text-slate-600 transition hover:bg-slate-50 ${alto}`}>Volver</button>
            <button type="button" onClick={() => void enviar("rechazar")} disabled={busy || motivo.trim().length < 3}
              className={`flex-1 rounded-lg bg-rose-600 font-semibold text-white transition hover:bg-rose-700 disabled:opacity-40 ${alto}`}>{busy ? "Rechazando…" : "Confirmar rechazo"}</button>
          </div>
        </div>
      ) : (
        <div className="flex gap-1.5">
          <button type="button" onClick={() => setRechazando(true)} disabled={busy}
            className={`flex-1 rounded-lg border border-rose-200 bg-white font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-40 ${alto}`}>Rechazar</button>
          <button type="button" onClick={() => void enviar("aprobar")} disabled={busy}
            className={`flex-1 rounded-lg bg-emerald-600 font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-40 ${alto}`}>{busy ? "Aprobando…" : "Aprobar"}</button>
        </div>
      )}
      {error ? <p className="mt-1 text-[11px] text-rose-600">{error}</p> : null}
    </div>
  );
}
