"use client";

/**
 * Detalle completo de un gasto (solo lectura): datos, cálculo del total y trazabilidad
 * (quién lo pidió, quién lo aprobó o rechazó y por qué). Lo usan la bandeja de Gastos
 * (para las solicitudes ya resueltas) y el reporte de Gastos.
 */
import Link from "next/link";
import type { Gasto } from "@/lib/gastos/actions";
import { CapaModal, ALTO_MAX_MODAL } from "@/erp2/components/CapaModal";
import AccionesDirectorioGasto from "@/components/gastos/AccionesDirectorioGasto";

export const gs = (n: number) => `₲ ${Math.round(Number(n) || 0).toLocaleString("es-PY")}`;
export const usd = (n: number) => `US$ ${Number(n).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const dia = (s?: string | null) => (s ?? "").slice(0, 10) || "—";
export const fechaHora = (s?: string | null) =>
  s ? new Date(s).toLocaleString("es-PY", { timeZone: "America/Asuncion", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export const ESTADO_GASTO: Record<string, { label: string; cls: string }> = {
  borrador: { label: "Pendiente", cls: "bg-amber-50 text-amber-700 ring-1 ring-amber-200" },
  aprobado: { label: "Aprobado", cls: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
  rechazado: { label: "Rechazado", cls: "bg-rose-50 text-rose-600 ring-1 ring-rose-200" },
  anulado: { label: "Anulado", cls: "bg-slate-100 text-slate-500 ring-1 ring-slate-200" },
  confirmado: { label: "Registrado", cls: "bg-teal-50 text-teal-700 ring-1 ring-teal-200" },
  historico: { label: "Histórico", cls: "bg-slate-100 text-slate-600 ring-1 ring-slate-200" },
};
export const estadoDe = (e?: string | null) => ESTADO_GASTO[e ?? ""] ?? { label: e || "—", cls: "bg-slate-100 text-slate-500" };
const EN_DIRECTORIO = { label: "En Directorio", cls: "bg-sky-50 text-sky-700 ring-1 ring-sky-200" };
/** Estado para mostrar: una solicitud con visto bueno figura "En Directorio" hasta la decisión final. */
export const estadoGasto = (g: Pick<Gasto, "estado" | "preaprobado_at">) =>
  g.estado === "borrador" && g.preaprobado_at ? EN_DIRECTORIO : estadoDe(g.estado);

function Dato({ l, v }: { l: string; v: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{l}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-slate-800 [overflow-wrap:anywhere]">{v}</dd>
    </div>
  );
}

export function DetalleGasto({ g, onClose, esDirectorio = false, onResuelto }: {
  g: Gasto; onClose: () => void;
  /** Directorio ve Aprobar / Rechazar cuando el gasto espera su decisión. */
  esDirectorio?: boolean;
  onResuelto?: () => void;
}) {
  const e = estadoGasto(g);
  const enDirectorio = g.estado === "borrador" && !!g.preaprobado_at;
  const total = g.total ?? g.monto ?? 0;
  const esUSD = g.moneda === "USD";
  const baseGs = esUSD ? Math.round((g.monto_origen ?? 0) * (g.tipo_cambio ?? 0)) : Math.round(g.monto_origen ?? total);
  const interes = g.internacional ? total - baseGs : 0;
  return (
    <CapaModal onClose={onClose} z="z-[120]">
      <div className={`flex w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 ${ALTO_MAX_MODAL}`}>
        <div className="relative flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-[#4FAEB2]/12 via-white to-white px-5 py-4">
          <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#4FAEB2] to-[#3F8E91]" />
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">{g.categoria || "Gasto"}</h2>
            <p className="text-xs text-slate-500 [overflow-wrap:anywhere]">{g.descripcion || "Sin descripción"}</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-slate-50/50 p-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${e.cls}`}>{e.label}</span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{g.recurrente ? "Mensual" : "Único"}</span>
            {g.internacional ? <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700">Compra internacional</span> : null}
          </div>

          {g.estado === "rechazado" && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <p className="font-semibold">Rechazado{g.rechazado_por ? ` por ${g.rechazado_por}${g.preaprobado_por ? " (Directorio)" : ""}` : ""}{g.rechazado_at ? ` · ${fechaHora(g.rechazado_at)}` : ""}</p>
              <p className="mt-0.5 text-xs"><b>Motivo:</b> {g.motivo_rechazo || "—"}</p>
              {g.preaprobado_por ? <p className="mt-0.5 text-xs">Visto bueno de {g.preaprobado_por}{g.preaprobado_at ? ` · ${fechaHora(g.preaprobado_at)}` : ""}</p> : null}
            </div>
          )}
          {g.estado === "aprobado" && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <p className="font-semibold">Aprobado{g.aprobado_por ? ` por ${g.aprobado_por}${g.preaprobado_por ? " (Directorio)" : ""}` : ""}{g.aprobado_at ? ` · ${fechaHora(g.aprobado_at)}` : ""}</p>
              {g.preaprobado_por ? <p className="mt-0.5 text-xs">Visto bueno de {g.preaprobado_por}{g.preaprobado_at ? ` · ${fechaHora(g.preaprobado_at)}` : ""}</p> : null}
            </div>
          )}
          {enDirectorio && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
              <p className="font-semibold">Esperando a Directorio</p>
              <p className="mt-0.5 text-xs">Visto bueno{g.preaprobado_por ? ` de ${g.preaprobado_por}` : ""}{g.preaprobado_at ? ` · ${fechaHora(g.preaprobado_at)}` : ""}. La aprobación final la da Directorio.</p>
              {esDirectorio ? (
                <div className="mt-3">
                  <AccionesDirectorioGasto gastoId={g.id} onResuelto={() => { window.dispatchEvent(new Event("neura:gasto-directorio")); (onResuelto ?? onClose)(); }} />
                </div>
              ) : null}
            </div>
          )}
          {g.estado === "borrador" && !enDirectorio && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <p className="font-semibold">Pendiente de aprobación</p>
              <p className="mt-0.5 text-xs">Se aprueba o rechaza desde <Link href="/gastos" className="font-semibold underline">Gastos</Link>.</p>
            </div>
          )}

          <dl className="grid grid-cols-2 gap-x-5 gap-y-4 rounded-2xl border border-slate-200/70 bg-white p-4">
            <Dato l="Solicitó" v={g.solicitado_por || "—"} />
            <Dato l="Cargado" v={fechaHora(g.created_at)} />
            <Dato l="Fecha del gasto" v={dia(g.fecha)} />
            <Dato l="Método de pago" v={g.metodo_pago || "—"} />
            {g.proveedor_id ? <Dato l="Proveedor" v={g.proveedor_nombre ? `${g.proveedor_nombre}${g.proveedor_ruc ? ` · RUC ${g.proveedor_ruc}` : ""}` : "—"} /> : null}
            {g.cliente_id ? <Dato l="Cliente" v={g.cliente_nombre || "—"} /> : null}
            {g.recurrente ? <Dato l="Vencimiento" v={g.dia_vencimiento ? `Día ${g.dia_vencimiento} de cada mes (próximo: ${dia(g.fecha_vencimiento)})` : dia(g.fecha_vencimiento)} /> : null}
            {g.recurrente ? <Dato l="Hora del aviso" v={g.hora_aviso ? String(g.hora_aviso).slice(0, 5) : "—"} /> : null}
            {g.numero ? <Dato l="Número" v={g.numero} /> : null}
          </dl>

          {g.metodo_pago === "Transferencia" && (g.transf_banco || g.transf_cuenta || g.transf_titular || g.transf_documento || g.transf_alias) ? (
            <div className="rounded-2xl border border-slate-200/70 bg-white p-4">
              <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Datos para la transferencia</p>
              <dl className="grid grid-cols-2 gap-x-5 gap-y-4">
                {g.transf_banco ? <Dato l="Banco" v={g.transf_banco} /> : null}
                {g.transf_cuenta ? <Dato l="N.º de cuenta" v={g.transf_cuenta} /> : null}
                {g.transf_titular ? <Dato l="Titular" v={g.transf_titular} /> : null}
                {g.transf_documento ? <Dato l="RUC o CI" v={g.transf_documento} /> : null}
                {g.transf_alias ? <Dato l="Alias" v={g.transf_alias} /> : null}
              </dl>
            </div>
          ) : null}

          <div className="space-y-1.5 rounded-2xl border border-[#4FAEB2]/25 bg-gradient-to-br from-[#4FAEB2]/[0.07] to-transparent p-4 text-sm">
            {esUSD && g.monto_origen != null ? (
              <>
                <div className="flex justify-between text-slate-600"><span>Monto en dólares</span><span className="tabular-nums">{usd(g.monto_origen)}</span></div>
                <div className="flex justify-between text-slate-600"><span>Cotización usada</span><span className="tabular-nums">{gs(g.tipo_cambio ?? 0)} por US$ 1</span></div>
              </>
            ) : null}
            {g.internacional ? (
              <>
                <div className="flex justify-between text-slate-600"><span>Base</span><span className="tabular-nums">{gs(baseGs)}</span></div>
                <div className="flex justify-between text-slate-600"><span>Interés internacional 10 %</span><span className="tabular-nums">{gs(interes)}</span></div>
              </>
            ) : null}
            <div className="mt-0.5 flex items-center justify-between border-t border-[#4FAEB2]/20 pt-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total</span>
              <span className="text-lg font-bold tabular-nums text-[#2f6f72]">{gs(total)}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 justify-end border-t border-slate-100 bg-white p-4">
          <button onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50">Cerrar</button>
        </div>
      </div>
    </CapaModal>
  );
}
