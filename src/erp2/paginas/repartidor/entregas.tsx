"use client";

/**
 * /repartidor — pantalla del repartidor (celular): sus entregas de hoy en el orden de la ruta,
 * con mapa, llamada, WhatsApp y los botones En camino / Entregado / No entregado.
 */
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, MapPin, MessageCircle, Navigation, Phone, RefreshCw, Truck, XCircle } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { clienteConfig } from "@/erp2/cliente.config";
import { ESTADOS_ENTREGA, fechaCorta, gs, mapsUrl, METODOS_PAGO, sumarDias, telIntl } from "@/erp2/modules/pedidos/comun";
import type { Entrega } from "@/erp2/paginas/ventas/deliverys";

const TEAL = clienteConfig.color;
type Resp = { fecha: string; entregas: Entrega[]; nombre: string };
type Accion = { id: string; tipo: "entregado" | "no_entregado" } | null;

export default function RepartidorEntregas() {
  const [d, setD] = useState<Resp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [accion, setAccion] = useState<Accion>(null);
  const [monto, setMonto] = useState("");
  const [metodo, setMetodo] = useState("Efectivo");
  const [motivo, setMotivo] = useState("");
  const [reprogramar, setReprogramar] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setD(await apiFetch<Resp>("/api/repartidor/entregas"));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar tus entregas");
    }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") void cargar(); }, 60_000);
    return () => clearInterval(t);
  }, [cargar]);

  async function marcar(id: string, body: Record<string, unknown>) {
    setOcupado(id);
    setError(null);
    try {
      await apiFetch(`/api/repartidor/entregas/${id}/estado`, { method: "POST", body: JSON.stringify(body) });
      setAccion(null);
      setMotivo("");
      setMonto("");
      setReprogramar(false);
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setOcupado(null);
    }
  }

  const pendientes = d?.entregas.filter((e) => e.estado !== "entregado").length ?? 0;

  return (
    <div className="mx-auto max-w-lg space-y-4 pb-16">
      <header className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: TEAL }}>Repartidor</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">Mis entregas</h1>
          {d ? <p className="text-sm text-slate-500">{fechaCorta(d.fecha)} · {pendientes} por entregar</p> : null}
        </div>
        <button type="button" onClick={() => void cargar()} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-500" title="Actualizar"><RefreshCw className="h-5 w-5" /></button>
      </header>

      {error ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}

      {!d ? (
        <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
      ) : d.entregas.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: `${TEAL}14`, color: TEAL }}><Truck className="h-7 w-7" /></span>
          <h2 className="mt-4 text-base font-semibold text-slate-900">No tenés entregas asignadas hoy</h2>
          <p className="mt-1 text-sm text-slate-500">Cuando te asignen una, aparece acá.</p>
        </div>
      ) : (
        <ol className="space-y-3">
          {d.entregas.map((e, i) => {
            const tel = telIntl(e.cliente_telefono);
            const est = ESTADOS_ENTREGA[e.estado];
            const hecha = e.estado === "entregado";
            const abierta = accion?.id === e.id;
            return (
              <li key={e.id} className={`rounded-2xl border bg-white p-4 shadow-sm ${hecha ? "border-emerald-200 opacity-70" : "border-slate-200"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-400">Parada {i + 1} · #{e.numero}</p>
                    <p className="text-base font-semibold text-slate-900">{e.cliente_nombre}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${est.cls}`}>{est.label}</span>
                </div>
                <a href={mapsUrl(e.direccion, e.ciudad)} target="_blank" rel="noreferrer" className="mt-2 flex items-start gap-1.5 text-sm text-slate-700">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span>{e.direccion}{e.ciudad ? `, ${e.ciudad}` : ""}{e.referencia ? <span className="block text-xs text-slate-500">{e.referencia}</span> : null}</span>
                </a>
                {e.items?.length ? <p className="mt-2 text-xs text-slate-500">{e.items.map((it) => `${it.cantidad} × ${it.nombre}`).join(" · ")}</p> : null}
                {e.observaciones ? <p className="mt-1 text-xs text-slate-500">Obs.: {e.observaciones}</p> : null}
                <p className={`mt-2 text-sm font-semibold ${e.cobrar_al_entregar ? "text-amber-800" : "text-emerald-700"}`}>
                  {e.cobrar_al_entregar ? `Cobrar ${gs(e.total)}${e.metodo_pago ? ` (${e.metodo_pago})` : ""}` : "Ya pagado"}
                </p>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  <a href={mapsUrl(e.direccion, e.ciudad)} target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center gap-1 rounded-xl border border-slate-200 text-sm font-medium text-slate-700"><Navigation className="h-4 w-4" /> Mapa</a>
                  <a href={tel ? `tel:+${tel}` : undefined} className={`flex min-h-11 items-center justify-center gap-1 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 ${tel ? "" : "pointer-events-none opacity-40"}`}><Phone className="h-4 w-4" /> Llamar</a>
                  <a href={tel ? `https://wa.me/${tel}` : undefined} target="_blank" rel="noreferrer" className={`flex min-h-11 items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 text-sm font-medium text-emerald-800 ${tel ? "" : "pointer-events-none opacity-40"}`}><MessageCircle className="h-4 w-4" /> WhatsApp</a>
                </div>

                {!hecha ? (
                  abierta && accion.tipo === "entregado" ? (
                    <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3">
                      {e.cobrar_al_entregar ? (
                        <>
                          <label className="block text-xs font-medium text-slate-500">Monto cobrado</label>
                          <input value={monto} inputMode="numeric" onChange={(ev) => setMonto(ev.target.value.replace(/\D/g, ""))} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base" />
                          <select value={metodo} onChange={(ev) => setMetodo(ev.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base">
                            {METODOS_PAGO.filter((m) => m !== "A coordinar").map((m) => <option key={m}>{m}</option>)}
                          </select>
                        </>
                      ) : <p className="text-sm text-slate-600">¿Confirmás que se entregó?</p>}
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setAccion(null)} className="min-h-11 flex-1 rounded-xl border border-slate-200 bg-white text-sm">Volver</button>
                        <button type="button" disabled={ocupado === e.id || (e.cobrar_al_entregar && monto === "")}
                          onClick={() => void marcar(e.id, { estado: "entregado", cobrado_monto: e.cobrar_al_entregar ? Number(monto) : undefined, cobrado_metodo: e.cobrar_al_entregar ? metodo : undefined })}
                          className="min-h-11 flex-1 rounded-xl bg-emerald-600 text-sm font-semibold text-white disabled:opacity-50">Confirmar entrega</button>
                      </div>
                    </div>
                  ) : abierta && accion.tipo === "no_entregado" ? (
                    <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3">
                      <label className="block text-xs font-medium text-slate-500">¿Qué pasó?</label>
                      <textarea value={motivo} onChange={(ev) => setMotivo(ev.target.value)} rows={2} placeholder="No estaba, dirección incorrecta, no atendió…" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base" />
                      <label className="flex items-center gap-2 text-sm text-slate-600">
                        <input type="checkbox" checked={reprogramar} onChange={(ev) => setReprogramar(ev.target.checked)} /> Reprogramar para mañana
                      </label>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setAccion(null)} className="min-h-11 flex-1 rounded-xl border border-slate-200 bg-white text-sm">Volver</button>
                        <button type="button" disabled={ocupado === e.id || !motivo.trim()}
                          onClick={() => void marcar(e.id, { estado: "no_entregado", motivo: motivo.trim(), fecha: reprogramar ? sumarDias(d.fecha, 1) : undefined })}
                          className="min-h-11 flex-1 rounded-xl bg-rose-600 text-sm font-semibold text-white disabled:opacity-50">Guardar</button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {e.estado !== "en_camino" ? (
                        <button type="button" disabled={ocupado === e.id} onClick={() => void marcar(e.id, { estado: "en_camino" })}
                          className="col-span-2 flex min-h-12 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold text-white disabled:opacity-50" style={{ backgroundColor: TEAL }}>
                          {ocupado === e.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Truck className="h-4 w-4" />} En camino
                        </button>
                      ) : null}
                      <button type="button" onClick={() => { setAccion({ id: e.id, tipo: "entregado" }); setMonto(e.cobrar_al_entregar ? String(Math.round(e.total)) : ""); }}
                        className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-sm font-semibold text-white"><CheckCircle2 className="h-4 w-4" /> Entregado</button>
                      <button type="button" onClick={() => setAccion({ id: e.id, tipo: "no_entregado" })}
                        className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 text-sm font-semibold text-rose-700"><XCircle className="h-4 w-4" /> No entregado</button>
                    </div>
                  )
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
