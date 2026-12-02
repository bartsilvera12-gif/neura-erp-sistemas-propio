"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import type { ClienteHistorialRow } from "@/lib/auditoria/cliente-historial-servidor";
import { LineaTiempoModal, GrupoDia, TarjetaLinea, DatoLinea, agruparPorDia, horaCorta } from "./LineaTiempoModal";

/** Etiqueta y color de cada tipo de movimiento. Lo que no está acá se muestra con su texto. */
const ACCION: Record<string, { label: string; cls: string; punto: string }> = {
  create:            { label: "Cliente creado",             cls: "bg-emerald-100 text-emerald-700", punto: "bg-emerald-200" },
  update:            { label: "Datos editados",             cls: "bg-sky-100 text-sky-700",         punto: "bg-sky-200" },
  deactivate:        { label: "Baja / inactivación",        cls: "bg-rose-100 text-rose-700",       punto: "bg-rose-200" },
  reactivate:        { label: "Reactivación",               cls: "bg-emerald-100 text-emerald-700", punto: "bg-emerald-200" },
  duplicate_blocked: { label: "Alta bloqueada (duplicado)", cls: "bg-amber-100 text-amber-700",     punto: "bg-amber-200" },
  ticket_created:    { label: "Ticket de soporte",          cls: "bg-teal-100 text-teal-700",       punto: "bg-teal-200" },
};
const OTRO = { cls: "bg-slate-100 text-slate-700", punto: "bg-slate-300" };

const CAMPO: Record<string, string> = {
  empresa: "Nombre de empresa", razon_social: "Razón social (factura)", ruc_factura: "RUC (factura)",
  nombre: "Nombre", nombre_contacto: "Contacto", ruc: "RUC", documento: "Documento",
  tipo_servicio_cliente: "Tipo de servicio", tipo_cliente: "Tipo de cliente", estado: "Estado",
  condicion_pago: "Condición de pago", moneda_preferida: "Moneda",
  vendedor_usuario_id: "Vendedor", project_manager_id: "Project Manager",
};

function cambios(detalle: Record<string, unknown> | null | undefined): { campo: string; antes: string; despues: string }[] {
  if (!detalle) return [];
  const changed = Array.isArray(detalle.changed_fields) ? (detalle.changed_fields as string[]) : [];
  const before = (detalle.before ?? {}) as Record<string, unknown>;
  const after = (detalle.after ?? {}) as Record<string, unknown>;
  const txt = (v: unknown) => (v == null || v === "" ? "—" : String(v));
  return changed.map((k) => ({ campo: CAMPO[k] ?? k, antes: txt(before[k]), despues: txt(after[k]) }));
}

function labelModo(m: string | null) {
  switch (m) {
    case "inmediato": return "Aplicación inmediata (suscripción)";
    case "proximo_mes": return "A partir del 1° del mes siguiente";
    case "actualizar_factura_pendiente": return "Recálculo de factura del mes";
    default: return m ?? "—";
  }
}

/** Detalle de un cambio de plan (si el movimiento lo trae). */
function detallePlan(f: ClienteHistorialRow): string {
  const partes: string[] = [];
  if (f.plan_anterior_nombre || f.plan_nuevo_nombre) partes.push(`De «${f.plan_anterior_nombre ?? "—"}» a «${f.plan_nuevo_nombre ?? "—"}»`);
  if (f.modo) partes.push(labelModo(f.modo));
  if (f.plan_pendiente_vigente_desde) partes.push(`Vigencia programada: ${f.plan_pendiente_vigente_desde}`);
  const d = f.detalle as Record<string, unknown> | null;
  if (d?.moneda_nueva != null && d?.precio_nuevo != null) {
    const mon = String(d.moneda_nueva);
    partes.push(`Importe nuevo plan: ${mon === "USD" ? "US$ " : "Gs. "}${Number(d.precio_nuevo).toLocaleString("es-PY")}`);
  }
  return partes.join(" · ");
}

export function ModalHistorialClienteGestion({
  clienteId, clienteNombre, onClose,
}: {
  clienteId: string;
  clienteNombre: string;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filas, setFilas] = useState<ClienteHistorialRow[]>([]);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithSupabaseSession(`/api/clientes/${clienteId}/historial`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? "Error al cargar");
      setFilas((json.data?.filas as ClienteHistorialRow[] | undefined) ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al cargar");
    } finally {
      setLoading(false);
    }
  }, [clienteId]);

  useEffect(() => { void cargar(); }, [cargar]);

  return (
    <LineaTiempoModal
      titulo="Historial del Cliente" clienteNombre={clienteNombre} subtitulo="Historial de cambios"
      cargando={loading} error={error} onActualizar={() => void cargar()} onClose={onClose}
      vacio={filas.length === 0 ? "Todavía no hay movimientos registrados para este cliente." : null}
    >
      {agruparPorDia(filas, (f) => f.created_at).map((grupo) => (
        <GrupoDia key={grupo.dia} titulo={grupo.titulo}>
          {grupo.items.map((f) => {
            const meta = ACCION[f.accion];
            const lista = cambios(f.detalle);
            const plan = detallePlan(f);
            const d = (f.detalle ?? {}) as Record<string, unknown>;
            return (
              <TarjetaLinea key={f.id} etiqueta={meta?.label ?? f.accion} etiquetaCls={meta?.cls ?? OTRO.cls} punto={meta?.punto ?? OTRO.punto} hora={horaCorta(f.created_at)}>
                <DatoLinea l="Por">{f.creado_por_email || "—"}</DatoLinea>
                {plan ? <p className="text-sm text-slate-600">{plan}</p> : null}
                {lista.length > 0 ? (
                  <ul className="space-y-0.5">
                    {lista.map((c, i) => (
                      <li key={i} className="text-xs text-slate-600">
                        <span className="font-medium text-slate-700">{c.campo}:</span>{" "}
                        <span className="text-rose-600 line-through">{c.antes}</span> <span aria-hidden>→</span>{" "}
                        <span className="text-emerald-700">{c.despues}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {f.accion === "ticket_created" ? (
                  <p className="text-xs text-slate-600">
                    {[typeof d.asunto === "string" ? d.asunto : null, typeof d.proyecto_nombre === "string" ? `Proyecto: ${d.proyecto_nombre}` : null, typeof d.tipo === "string" ? `Tipo: ${d.tipo}` : null].filter(Boolean).join(" · ")}
                    {typeof d.ticket_id === "string" ? <> · <Link href={`/dashboard/soporte/tickets/${d.ticket_id}`} className="font-semibold text-[#3F8E91] hover:underline">Ver ticket</Link></> : null}
                  </p>
                ) : null}
                {f.factura_id ? <Link href={`/facturas/${f.factura_id}`} className="inline-block text-xs font-semibold text-[#3F8E91] hover:underline">Ver factura afectada →</Link> : null}
              </TarjetaLinea>
            );
          })}
        </GrupoDia>
      ))}
    </LineaTiempoModal>
  );
}
