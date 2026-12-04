"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Ban } from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

/**
 * Acción "Anular factura" (anulación administrativa) reutilizable.
 * Abre un modal de confirmación con motivo obligatorio y hace
 * POST /api/facturas/[id]/anular. No elimina nada físicamente.
 *
 * Si la factura ya tiene pagos, ofrece "Dejar el pago como saldo a favor del cliente":
 * el pago no se revierte, queda a favor para aplicarlo a otras facturas.
 *
 * El backend valida permisos, pagos y estado SIFEN; este componente
 * solo muestra el flujo y propaga el resultado vía `onAnulada`.
 */
type InfoAnulacion = {
  moneda: string; total_pagado: number; tiene_cliente: boolean; bloqueo: string | null;
  pagos: { id: string; monto: number; fecha_pago: string | null; metodo_pago: string; referencia: string | null; banco_origen: string | null }[];
};
const METODO: Record<string, string> = {
  efectivo: "Efectivo", transferencia: "Transferencia", cheque: "Cheque", tarjeta: "Tarjeta", otro: "Otro", saldo_favor: "Saldo a favor",
};
const fmtFecha = (s: string | null) => { if (!s) return ""; const [y, m, d] = s.slice(0, 10).split("-"); return `${d}/${m}/${y}`; };

export function AnularFacturaButton({
  facturaId,
  estado,
  variant = "full",
  onAnulada,
}: {
  facturaId: string;
  /** `facturas.estado` actual (para ocultar la acción si ya no aplica). */
  estado: string;
  /** `full` para detalle de factura; `compact` para celdas de tabla; `icon` = solo ícono (filas con íconos). */
  variant?: "full" | "compact" | "icon";
  onAnulada?: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<InfoAnulacion | null>(null);
  const [cargandoInfo, setCargandoInfo] = useState(false);
  const [aSaldoFavor, setASaldoFavor] = useState(true);

  // Al abrir: ver si la factura tiene pagos (para ofrecer dejarlos como saldo a favor).
  useEffect(() => {
    if (!open) return;
    let cancelado = false;
    setInfo(null);
    setASaldoFavor(true);
    setCargandoInfo(true);
    (async () => {
      try {
        const res = await fetchWithSupabaseSession(`/api/facturas/${facturaId}/anular`);
        const j = (await res.json().catch(() => ({}))) as { success?: boolean; data?: InfoAnulacion };
        if (!cancelado && res.ok && j.success && j.data) setInfo(j.data);
      } catch {
        /* sin la consulta previa se anula como siempre; el servidor valida igual */
      } finally {
        if (!cancelado) setCargandoInfo(false);
      }
    })();
    return () => { cancelado = true; };
  }, [open, facturaId]);

  const est = String(estado ?? "").trim();
  // Si ya está en estado terminal, no ofrecer la acción.
  if (est === "Anulado" || est === "Corregida NC") return null;

  async function handleConfirmar() {
    setError(null);
    const m = motivo.trim();
    if (m.length < 5) {
      setError("El motivo debe tener al menos 5 caracteres.");
      return;
    }
    if (conPagos && !aSaldoFavor) {
      setError("La factura tiene pagos: marcá «Dejar el pago como saldo a favor del cliente» o revertí antes el pago en Conciliación.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetchWithSupabaseSession(`/api/facturas/${facturaId}/anular`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(conPagos ? { motivo: m, pagos_a_saldo_favor: true } : { motivo: m }),
      });
      const j = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !j.success) {
        setError(j.error ?? `Error ${res.status}`);
        return;
      }
      setOpen(false);
      setMotivo("");
      await onAnulada?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error de red");
    } finally {
      setSubmitting(false);
    }
  }

  const conPagos = (info?.pagos.length ?? 0) > 0;
  const monedaLabel = info?.moneda === "USD" ? "USD" : "Gs.";
  const fmtMonto = (n: number) => `${monedaLabel} ${Number(n).toLocaleString(info?.moneda === "USD" ? "en-US" : "es-PY")}`;

  const triggerCls =
    variant === "icon"
      ? "inline-flex items-center justify-center w-8 h-8 rounded-lg border border-transparent transition-colors text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
      : variant === "compact"
      ? "inline-flex items-center justify-center rounded-lg border border-red-200 bg-white px-2 py-1 text-[11px] font-semibold text-red-600 transition-colors hover:border-red-300 hover:bg-red-50"
      : "inline-flex items-center justify-center rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-semibold text-red-600 transition-colors hover:border-red-400 hover:bg-red-50";

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setMotivo("");
          setError(null);
          setOpen(true);
        }}
        className={triggerCls}
        title={variant === "icon" ? "Anular factura" : "Anular factura (anulación administrativa)"}
        aria-label="Anular factura"
      >
        {variant === "icon" ? <Ban className="w-4 h-4" strokeWidth={1.75} /> : "Anular factura"}
      </button>

      {open && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="anular-factura-title"
          onClick={() => !submitting && setOpen(false)}
        >
          <div
            className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 id="anular-factura-title" className="text-sm font-bold text-slate-900">
              Anular factura
            </h4>
            <p className="text-xs leading-relaxed text-slate-600">
              Esta acción marca la factura como <span className="font-semibold">Anulado</span> y deja su saldo en 0.
              No elimina la factura ni sus registros. Si tiene un documento electrónico aprobado por la SET,
              primero hay que cancelarlo en la SET o emitir una nota de crédito.
            </p>
            {cargandoInfo && <p className="text-xs text-slate-400">Revisando si la factura tiene pagos…</p>}
            {info?.bloqueo && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{info.bloqueo}</div>
            )}
            {conPagos && info && (
              <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
                <p className="text-xs font-semibold text-slate-800">
                  Esta factura ya tiene pagos por {fmtMonto(info.total_pagado)}:
                </p>
                <ul className="space-y-0.5 text-xs text-slate-600">
                  {info.pagos.map((p) => (
                    <li key={p.id}>
                      · {fmtMonto(p.monto)} — {[METODO[p.metodo_pago] ?? p.metodo_pago, p.banco_origen].filter(Boolean).join(" ")}
                      {p.fecha_pago ? ` del ${fmtFecha(p.fecha_pago)}` : ""}{p.referencia ? ` · N° ${p.referencia}` : ""}
                    </li>
                  ))}
                </ul>
                <label className="flex cursor-pointer items-start gap-2 text-xs font-semibold text-slate-800">
                  <input type="checkbox" checked={aSaldoFavor} onChange={(e) => setASaldoFavor(e.target.checked)}
                    disabled={!info.tiene_cliente} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600" />
                  <span>
                    Dejar el pago como saldo a favor del cliente
                    <span className="block font-normal text-slate-600">
                      Los {fmtMonto(info.total_pagado)} quedan a favor del cliente para aplicarlos a otras facturas. No se devuelve ni se revierte el cobro.
                    </span>
                  </span>
                </label>
                {!aSaldoFavor && (
                  <p className="text-xs text-slate-600">
                    Sin esta opción, primero hay que anular el cobro en Cobranzas → Conciliación.
                  </p>
                )}
              </div>
            )}
            <label className="block text-xs font-semibold text-slate-600">
              Motivo (obligatorio)
              <textarea
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-300"
                placeholder="Ej.: factura cargada por error en el cliente equivocado"
              />
            </label>
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmar()}
                className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {submitting ? "Anulando…" : conPagos ? "Anular y dejar saldo a favor" : "Confirmar anulación"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
