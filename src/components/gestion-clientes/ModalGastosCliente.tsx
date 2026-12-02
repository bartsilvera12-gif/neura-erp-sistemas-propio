"use client";

/**
 * Gestión Clientes → botón "Gastos asociados": historial de los gastos APROBADOS en los
 * que se eligió a este cliente (por fecha de aprobación), con el mismo diseño de línea de tiempo que "Historial cliente".
 * Tocar un gasto abre su detalle completo.
 */
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api/fetch-with-supabase-session";
import { mapRow, type Gasto } from "@/lib/gastos/actions";
import { DetalleGasto, estadoGasto, gs } from "@/app/gastos/DetalleGasto";
import { LineaTiempoModal, GrupoDia, TarjetaLinea, DatoLinea, agruparPorDia, horaCorta } from "./LineaTiempoModal";

const PUNTO: Record<string, string> = { aprobado: "bg-emerald-200", rechazado: "bg-rose-200", borrador: "bg-amber-200" };

export function ModalGastosCliente({ clienteId, clienteNombre, onClose }: { clienteId: string; clienteNombre: string; onClose: () => void }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [viendo, setViendo] = useState<Gasto | null>(null);

  const cargar = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const r = await apiFetch(`/api/clientes/${clienteId}/gastos`);
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) throw new Error(j?.error ?? "No se pudieron cargar los gastos.");
      setGastos(((j.data?.gastos ?? []) as Record<string, unknown>[]).map(mapRow));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al cargar");
    } finally { setLoading(false); }
  }, [clienteId]);

  useEffect(() => { void cargar(); }, [cargar]);

  const aprobado = gastos.filter((g) => g.estado === "aprobado").reduce((s, g) => s + (g.total ?? g.monto ?? 0), 0);

  return (
    <>
      <LineaTiempoModal
        titulo="Gastos asociados" clienteNombre={clienteNombre} subtitulo="Historial de gastos"
        extra={gastos.length > 0 ? <>Total: <b className="tabular-nums text-slate-800">{gs(aprobado)}</b></> : null}
        cargando={loading} error={error} onActualizar={() => void cargar()} onClose={onClose}
        vacio={gastos.length === 0 ? "Este cliente todavía no tiene gastos aprobados." : null}
      >
        {agruparPorDia(gastos, (g) => g.aprobado_at ?? g.created_at).map((grupo) => (
          <GrupoDia key={grupo.dia} titulo={grupo.titulo}>
            {grupo.items.map((g) => {
              const e = estadoGasto(g);
              const rechazado = g.estado === "rechazado";
              return (
                <TarjetaLinea key={g.id} etiqueta={e.label} etiquetaCls={e.cls} punto={g.preaprobado_at && g.estado === "borrador" ? "bg-sky-200" : PUNTO[g.estado ?? ""] ?? "bg-slate-300"}
                  hora={horaCorta(g.aprobado_at ?? g.created_at)} onClick={() => setViendo(g)}
                  derecha={<span className={`text-sm font-bold tabular-nums ${rechazado ? "text-slate-400 line-through" : "text-slate-900"}`}>{gs(g.total ?? g.monto ?? 0)}</span>}>
                  <p className="text-sm font-semibold text-slate-800">{g.categoria || "Gasto"}{g.recurrente ? <span className="ml-2 text-xs font-medium text-amber-700">Mensual</span> : null}</p>
                  {g.descripcion ? <p className="text-sm text-slate-600">{g.descripcion}</p> : null}
                  <DatoLinea l="Por">{g.solicitado_por || "—"}</DatoLinea>
                  {g.preaprobado_por ? <DatoLinea l="Visto bueno">{g.preaprobado_por}</DatoLinea> : null}
                  {g.estado === "aprobado" && g.aprobado_por ? <DatoLinea l={g.preaprobado_por ? "Directorio" : "Aprobó"}>{g.aprobado_por}</DatoLinea> : null}
                  {rechazado ? <DatoLinea l="Rechazó">{g.rechazado_por || "—"}{g.motivo_rechazo ? ` — ${g.motivo_rechazo}` : ""}</DatoLinea> : null}
                </TarjetaLinea>
              );
            })}
          </GrupoDia>
        ))}
      </LineaTiempoModal>
      {viendo && <DetalleGasto g={viendo} onClose={() => setViendo(null)} />}
    </>
  );
}
