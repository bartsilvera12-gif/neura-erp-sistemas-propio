"use client";

/** Ficha de un presupuesto de venta: en qué está, qué sigue, cliente, productos, historial y acciones. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ChevronDown, AlertTriangle, CalendarClock, CheckCircle2, ClipboardList, Copy, FileDown, Loader2, MessageCircle, Pencil, Phone, Receipt, RotateCcw, XCircle } from "lucide-react";
import { Drawer } from "@/erp2/components/Drawer";
import { apiBlob, apiFetch } from "@/erp2/lib/api/client-fetch";
import { clienteConfig } from "@/erp2/cliente.config";
import { FotoProducto } from "@/erp2/modules/pedidos/FotoProducto";
import { estadoPedido, fechaHora, telIntl } from "@/erp2/modules/pedidos/comun";
import { estadoPresu, fechaCorta, gs, mensajeWhatsapp, textoValidez, type PresupuestoVenta } from "./venta";

const TEAL = clienteConfig.color;
const BTN = "inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50";

export function DetallePresupuesto({ id, onClose, onCambio, onAbrir }: { id: string; onClose: () => void; onCambio: () => void; onAbrir: (id: string) => void }) {
  const router = useRouter();
  const [p, setP] = useState<PresupuestoVenta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");

  const cargar = useCallback(async () => {
    try {
      setP(await apiFetch<PresupuestoVenta>(`/api/presupuestos-venta/${id}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el presupuesto");
    }
  }, [id]);
  useEffect(() => { setP(null); void cargar(); }, [cargar]);

  async function accion<T = unknown>(clave: string, cuerpo: Record<string, unknown>): Promise<T | null> {
    setOcupado(clave);
    setError(null);
    try {
      const r = await apiFetch<T>(`/api/presupuestos-venta/${id}/accion`, { method: "POST", body: JSON.stringify(cuerpo) });
      await cargar();
      onCambio();
      return r;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar");
      return null;
    } finally {
      setOcupado(null);
    }
  }

  async function bajarPdf() {
    if (!p) return;
    setOcupado("pdf");
    setError(null);
    try {
      const url = URL.createObjectURL(await apiBlob(`/api/presupuestos-venta/${id}/pdf`));
      const a = document.createElement("a");
      a.href = url;
      a.download = `Presupuesto-${String(p.numero).padStart(4, "0")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo generar el PDF");
    } finally {
      setOcupado(null);
    }
  }

  function enviarWhatsapp() {
    if (!p) return;
    window.open(`https://wa.me/${telIntl(p.cliente_telefono)}?text=${encodeURIComponent(mensajeWhatsapp(p))}`, "_blank", "noopener");
    void accion("wa", { accion: "enviado", canal: "whatsapp" });
  }

  async function duplicar() {
    const r = await accion<{ id: string }>("dup", { accion: "duplicar" });
    if (r?.id) onAbrir(r.id);
  }

  const e = p ? estadoPresu(p.estado) : null;
  const abierto = p ? p.estado === "pendiente" || p.estado === "aceptado" : false;
  const reabrible = p ? p.estado === "rechazado" || p.estado === "vencido" || (p.estado === "convertido" && !p.venta && p.pedido?.estado === "cancelado") : false;
  const sinStock = p ? p.items.filter((i) => i.stock_actual < i.cantidad) : [];

  const footer = p ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {rechazando ? (
        <>
          <input autoFocus value={motivo} onChange={(ev) => setMotivo(ev.target.value)} placeholder="¿Por qué no avanzó? (precio, lo compró en otro lado…)"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-400" />
          <button type="button" onClick={() => setRechazando(false)} className="rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">Volver</button>
          <button type="button" disabled={!motivo.trim() || !!ocupado}
            onClick={() => void accion("rechazar", { accion: "rechazar", motivo: motivo.trim() }).then(() => { setRechazando(false); setMotivo(""); })}
            className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Marcar rechazado</button>
        </>
      ) : abierto ? (
        <>
          <button type="button" onClick={() => setRechazando(true)} className="mr-auto rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50">El cliente no lo quiso</button>
          <button type="button" disabled={!!ocupado} onClick={() => router.push(`/ventas/pedidos/nuevo?presupuesto=${encodeURIComponent(p.id)}`)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50" style={{ borderColor: TEAL, color: TEAL }}>
            <ClipboardList className="h-4 w-4" /> Pasar a pedido
          </button>
          <button type="button" disabled={!!ocupado} onClick={() => router.push(`/caja/nueva?presupuesto_venta=${encodeURIComponent(p.id)}`)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50" style={{ backgroundColor: TEAL }}>
            <Receipt className="h-4 w-4" /> Cobrar en caja
          </button>
        </>
      ) : reabrible ? (
        <button type="button" disabled={!!ocupado} onClick={() => void accion("reabrir", { accion: "reabrir" })}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50" style={{ backgroundColor: TEAL }}>
          {ocupado === "reabrir" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Reabrir presupuesto
        </button>
      ) : p.pedido ? (
        <Link href={`/ventas/pedidos?pedido=${p.pedido.id}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm" style={{ backgroundColor: TEAL }}>
          <ClipboardList className="h-4 w-4" /> Ver el pedido #{p.pedido.numero}
        </Link>
      ) : null}
    </div>
  ) : null;

  return (
    <Drawer titulo={p ? `Presupuesto #${p.numero}` : "Presupuesto"}
      subtitulo={p ? `${fechaHora(p.created_at)}${p.vendedor_nombre ?? p.usuario_nombre ? ` · ${p.vendedor_nombre ?? p.usuario_nombre}` : ""}` : undefined}
      onClose={onClose} footer={footer}>
      {error ? <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
      {!p ? (
        <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
      ) : (
        <div className="space-y-5">
          {/* En qué está y qué sigue */}
          <section className={`rounded-2xl border px-4 py-3 ${p.estado === "aceptado" ? "border-emerald-200 bg-emerald-50/60" : p.estado === "rechazado" ? "border-rose-200 bg-rose-50" : p.estado === "vencido" ? "border-amber-200 bg-amber-50/70" : "border-slate-200 bg-slate-50"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${e!.cls}`}>{e!.label}</span>
              {p.estado !== "convertido" && p.estado !== "rechazado" ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600"><CalendarClock className="h-3.5 w-3.5" /> {textoValidez(p.dias_para_vencer)} ({fechaCorta(p.valido_hasta)})</span>
              ) : null}
              {p.enviado_at ? <span className="text-xs text-slate-500">Enviado el {fechaHora(p.enviado_at)}</span> : null}
            </div>
            <p className="mt-2 text-sm text-slate-700">
              {p.estado === "pendiente" ? "Esperando la respuesta del cliente. Mandáselo por WhatsApp o en PDF; cuando acepte, pasalo a pedido o cobralo en caja."
                : p.estado === "aceptado" ? "El cliente aceptó. Pasalo a pedido si hay que prepararlo o entregarlo, o cobralo directo en caja."
                : p.estado === "vencido" ? "Se pasó la fecha de validez. Si el cliente sigue interesado, reabrilo: se mantienen los precios y vale una semana más."
                : p.estado === "rechazado" ? `El cliente no avanzó${p.rechazo_motivo ? `: ${p.rechazo_motivo}` : "."}`
                : p.venta ? `Se cobró en caja: venta ${p.venta.numero_control}.`
                : p.pedido ? `Pasó al pedido #${p.pedido.numero} (${estadoPedido(p.pedido.estado).label.toLowerCase()}). El seguimiento sigue en el pedido.`
                : "Ya se convirtió."}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              Vendedor: <span className="font-medium text-slate-800">{p.vendedor_nombre ?? "sin vendedor"}</span>
              {p.comision ? <span className="font-medium text-emerald-700"> · comisión ganada {gs(p.comision.monto)}</span>
                : p.vendedor_nombre && p.estado !== "rechazado" ? <span className="text-slate-400"> · gana la comisión cuando se cobre en caja</span> : null}
            </p>
            {p.estado === "pendiente" ? (
              <button type="button" disabled={!!ocupado} onClick={() => void accion("aceptar", { accion: "aceptar" })}
                className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50">
                {ocupado === "aceptar" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} El cliente aceptó
              </button>
            ) : null}
          </section>

          {/* Para el cliente */}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!!ocupado} onClick={() => void bajarPdf()} className={BTN}>
              {ocupado === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4 text-slate-400" />} Descargar PDF
            </button>
            {p.cliente_telefono ? (
              <button type="button" disabled={!!ocupado} onClick={enviarWhatsapp}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">
                <MessageCircle className="h-4 w-4" /> Enviar por WhatsApp
              </button>
            ) : null}
            {p.estado_guardado !== "convertido" ? (
              <Link href={`/ventas/presupuestos/nuevo?editar=${p.id}`} className={BTN}><Pencil className="h-4 w-4 text-slate-400" /> Editar</Link>
            ) : null}
            <button type="button" disabled={!!ocupado} onClick={() => void duplicar()} className={BTN}>
              {ocupado === "dup" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4 text-slate-400" />} Duplicar
            </button>
          </div>
          {p.cliente_telefono ? <p className="-mt-3 text-xs text-slate-400">WhatsApp se abre con el mensaje ya escrito. Para mandar también el PDF, descargalo y adjuntalo en el chat.</p> : null}

          {/* Cliente */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Cliente</h3>
            <div className="rounded-2xl border border-slate-200 p-4">
              <p className="font-semibold text-slate-900">{p.cliente_nombre}</p>
              {p.cliente_documento || p.cliente_email ? (
                <p className="mt-0.5 text-sm text-slate-500">{[p.cliente_documento ? `Documento ${p.cliente_documento}` : "", p.cliente_email ?? ""].filter(Boolean).join(" · ")}</p>
              ) : null}
              {p.cliente_telefono ? (
                <a href={`tel:+${telIntl(p.cliente_telefono)}`} className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"><Phone className="h-4 w-4 text-slate-400" /> {p.cliente_telefono}</a>
              ) : <p className="mt-1 text-sm text-slate-400">Sin teléfono cargado: editá el presupuesto para poder enviarlo por WhatsApp.</p>}
            </div>
          </section>

          {/* Productos */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Productos ({p.items.length})</h3>
            <div className="overflow-hidden rounded-2xl border border-slate-200">
              <ul className="divide-y divide-slate-100">
                {p.items.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 px-4 py-3">
                    <FotoProducto src={i.foto} alt={i.producto_nombre} size={64} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium leading-snug text-slate-800">{i.producto_nombre}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                        <span>Código {i.sku ?? "—"}</span>
                        {p.estado_guardado !== "convertido" ? (
                          <span className={`rounded-full px-2 py-0.5 font-semibold ${i.stock_actual >= i.cantidad ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-600"}`}>
                            {i.stock_actual > 0 ? `Stock ${i.stock_actual}` : "Sin stock"}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <div className="shrink-0 whitespace-nowrap text-right">
                      <p className="text-sm font-semibold tabular-nums text-slate-900">{gs(i.subtotal)}</p>
                      <p className="text-xs tabular-nums text-slate-500">{i.cantidad} × {gs(i.precio_unitario)}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex items-baseline justify-between border-t border-slate-200 bg-slate-50 px-4 py-3">
                <span className="text-base font-semibold text-slate-900">Total</span>
                <span className="text-2xl font-bold tabular-nums text-slate-900">{gs(p.total)}</span>
              </div>
            </div>
            {abierto && sinStock.length ? (
              <p className="mt-2 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Hoy no alcanza el stock de {sinStock.length === 1 ? "un producto" : `${sinStock.length} productos`}: revisalo antes de pasarlo a pedido o cobrarlo.
              </p>
            ) : null}
          </section>

          {p.condiciones ? (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Condiciones para el cliente</h3>
              <p className="whitespace-pre-line rounded-2xl border border-slate-200 px-4 py-3 text-sm text-slate-700">{p.condiciones}</p>
            </section>
          ) : null}
          {p.notas_internas ? (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Notas internas</h3>
              <p className="whitespace-pre-line rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{p.notas_internas}</p>
            </section>
          ) : null}

          {/* Historial plegado: se abre al tocarlo, para que no ocupe lugar cuando es largo. */}
          <details className="group rounded-2xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Historial</span>
                <span className="ml-2 rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">{p.eventos.length}</span>
                {p.eventos.length ? <span className="mt-0.5 block truncate text-xs text-slate-400">Último: {fechaHora(p.eventos[p.eventos.length - 1].created_at)}</span> : null}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-slate-600">
                <span className="group-open:hidden">Ver</span><span className="hidden group-open:inline">Ocultar</span>
                <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
              </span>
            </summary>
            <ol className="relative mx-4 mb-4 ml-5 space-y-3 border-l-2 border-slate-100 pl-5">
              {p.eventos.map((ev) => (
                <li key={ev.id} className="relative text-sm">
                  <span className="absolute -left-[27px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white" style={{ backgroundColor: TEAL }} />
                  <p className="text-slate-800">{ev.detalle}</p>
                  <p className="text-xs text-slate-400">{fechaHora(ev.created_at)}{ev.usuario_nombre ? ` · ${ev.usuario_nombre}` : ""}</p>
                </li>
              ))}
            </ol>
          </details>
          {p.estado === "rechazado" ? <p className="flex items-center gap-1.5 text-xs text-slate-400"><XCircle className="h-3.5 w-3.5" /> Si el cliente cambia de idea, reabrilo con el botón de abajo.</p> : null}
        </div>
      )}
    </Drawer>
  );
}
