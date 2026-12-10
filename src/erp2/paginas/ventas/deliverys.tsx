"use client";

/**
 * /ventas/deliverys — hoja de ruta: entregas de hoy, mañana, programadas y sin asignar,
 * agrupadas por zona. Se asigna repartidor, se ordena la ruta, se imprime o se manda por WhatsApp.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, MapPin, MessageCircle, Printer, RefreshCw, Settings, ShoppingBag, Truck } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { clienteConfig } from "@/erp2/cliente.config";
import { ESTADOS_ENTREGA, fechaCorta, gs, hoyPy, mapsUrl, sumarDias, telIntl, type EstadoEntrega } from "@/erp2/modules/pedidos/comun";
import { DetallePedido } from "@/erp2/modules/pedidos/DetallePedido";
import { ConfigDeliveryModal } from "@/erp2/modules/pedidos/ConfigDeliveryModal";

const TEAL = clienteConfig.color;

export type Entrega = {
  id: string; pedido_id: string; estado: EstadoEntrega; fecha: string | null; repartidor_usuario_id: string | null;
  repartidor_nombre: string | null; repartidor_telefono: string | null; orden_ruta: number; intentos: number;
  motivo_no_entrega: string | null; numero: number; codigo_web: string | null; cliente_nombre: string; cliente_telefono: string | null;
  direccion: string | null; ciudad: string | null; zona_nombre: string; referencia: string | null; total: number;
  metodo_pago: string | null; cobrar_al_entregar: boolean; observaciones: string | null;
  items: { nombre: string; cantidad: number }[] | null;
};
type Repartidor = { id: string; usuario_id: string; nombre: string; telefono: string | null; activo: boolean };
type Tab = "hoy" | "manana" | "programados" | "sin_asignar";

const TABS: { key: Tab; label: string }[] = [
  { key: "hoy", label: "Hoy" },
  { key: "manana", label: "Mañana" },
  { key: "programados", label: "Programados" },
  { key: "sin_asignar", label: "Sin asignar" },
];

export default function Deliverys() {
  const [tab, setTab] = useState<Tab>("hoy");
  const [entregas, setEntregas] = useState<Entrega[]>([]);
  const [repartidores, setRepartidores] = useState<Repartidor[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verConfig, setVerConfig] = useState(false);
  const [pedido, setPedido] = useState<string | null>(null);
  const hoy = hoyPy();
  const manana = sumarDias(hoy, 1);

  const cargar = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    try {
      const q = tab === "hoy" ? `fecha=${hoy}` : tab === "manana" ? `fecha=${manana}` : tab === "programados" ? `desde=${sumarDias(hoy, 2)}` : "sin_asignar=1";
      const [e, c] = await Promise.all([
        apiFetch<Entrega[]>(`/api/delivery/entregas?${q}`),
        apiFetch<{ repartidores: Repartidor[] }>("/api/delivery/config"),
      ]);
      setEntregas(e);
      setRepartidores(c.repartidores.filter((r) => r.activo));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar las entregas");
    } finally {
      setCargando(false);
    }
  }, [tab, hoy, manana]);
  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") void cargar(true); }, 30_000);
    return () => clearInterval(t);
  }, [cargar]);

  const grupos = useMemo(() => {
    const m = new Map<string, Entrega[]>();
    for (const e of entregas) {
      const k = tab === "programados" ? `${fechaCorta(e.fecha)} · ${e.zona_nombre}` : e.zona_nombre;
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return [...m.entries()];
  }, [entregas, tab]);

  async function asignar(e: Entrega, usuarioId: string) {
    try {
      await apiFetch(`/api/delivery/entregas/${e.id}`, { method: "PATCH", body: JSON.stringify({ repartidor_usuario_id: usuarioId || null }) });
      await cargar(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo asignar");
    }
  }

  async function mover(grupo: Entrega[], i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= grupo.length) return;
    const nuevo = [...grupo];
    [nuevo[i], nuevo[j]] = [nuevo[j], nuevo[i]];
    // El orden se guarda para todo el listado visible, respetando el grupo cambiado.
    const ids = grupos.flatMap(([, g]) => (g === grupo ? nuevo : g)).map((e) => e.id);
    setEntregas(grupos.flatMap(([, g]) => (g === grupo ? nuevo : g)));
    try {
      await apiFetch("/api/delivery/entregas/orden", { method: "POST", body: JSON.stringify({ ids }) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo ordenar");
      void cargar(true);
    }
  }

  async function reabrir(e: Entrega) {
    try {
      await apiFetch(`/api/delivery/entregas/${e.id}/estado`, { method: "POST", body: JSON.stringify({ estado: "pendiente", fecha: hoy }) });
      await cargar(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo reprogramar");
    }
  }

  const porRepartidor = useMemo(() => {
    const m = new Map<string, Entrega[]>();
    for (const e of entregas) if (e.repartidor_usuario_id) m.set(e.repartidor_usuario_id, [...(m.get(e.repartidor_usuario_id) ?? []), e]);
    return m;
  }, [entregas]);

  function textoRuta(lista: Entrega[]) {
    return lista
      .map((e, i) => [
        `${i + 1}. #${e.numero} ${e.cliente_nombre}${e.cliente_telefono ? ` (${e.cliente_telefono})` : ""}`,
        `   ${e.direccion ?? ""}${e.ciudad ? `, ${e.ciudad}` : ""}${e.referencia ? ` — ${e.referencia}` : ""}`,
        `   ${mapsUrl(e.direccion, e.ciudad)}`,
        e.cobrar_al_entregar ? `   Cobrar: ${gs(e.total)} (${e.metodo_pago ?? "—"})` : "   Pagado",
      ].join("\n"))
      .join("\n\n");
  }

  function whatsapp(usuarioId: string) {
    const r = repartidores.find((x) => x.usuario_id === usuarioId);
    const lista = porRepartidor.get(usuarioId) ?? [];
    const tel = telIntl(r?.telefono);
    const txt = `Hoja de ruta ${tab === "manana" ? fechaCorta(manana) : fechaCorta(hoy)} — ${r?.nombre ?? ""}\n\n${textoRuta(lista)}`;
    window.open(`https://wa.me/${tel}?text=${encodeURIComponent(txt)}`, "_blank", "noopener");
  }

  function imprimir() {
    const w = window.open("", "_blank");
    if (!w) return;
    const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const bloques = [...new Set(entregas.map((e) => e.repartidor_usuario_id ?? ""))].map((rid) => {
      const lista = entregas.filter((e) => (e.repartidor_usuario_id ?? "") === rid);
      const nombre = lista[0]?.repartidor_nombre ?? "Sin repartidor";
      return `<h2>${esc(nombre)} — ${lista.length} entrega(s)</h2><table><thead><tr><th>#</th><th>Pedido</th><th>Cliente</th><th>Dirección</th><th>Productos</th><th>Cobrar</th><th>Firma</th></tr></thead><tbody>${lista
        .map((e, i) => `<tr><td>${i + 1}</td><td>#${e.numero}</td><td>${esc(e.cliente_nombre)}<br>${esc(e.cliente_telefono)}</td><td>${esc(e.direccion)}${e.ciudad ? `, ${esc(e.ciudad)}` : ""}<br><small>${esc(e.zona_nombre)}${e.referencia ? ` · ${esc(e.referencia)}` : ""}</small></td><td>${(e.items ?? []).map((it) => `${it.cantidad} × ${esc(it.nombre)}`).join("<br>")}</td><td>${e.cobrar_al_entregar ? esc(gs(e.total)) : "—"}</td><td style="width:90px"></td></tr>`)
        .join("")}</tbody></table>`;
    });
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Hoja de ruta</title><style>
      body{font-family:system-ui,sans-serif;font-size:12px;margin:24px;color:#0f172a}h1{font-size:18px}h2{font-size:14px;margin-top:20px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:6px;vertical-align:top;text-align:left}th{background:#f1f5f9}
      </style></head><body><h1>Hoja de ruta — ${esc(TABS.find((t) => t.key === tab)?.label)} ${tab === "hoy" ? esc(fechaCorta(hoy)) : tab === "manana" ? esc(fechaCorta(manana)) : ""}</h1>${bloques.join("") || "<p>Sin entregas.</p>"}</body></html>`);
    w.document.close();
    w.focus();
    w.print();
  }

  return (
    <div className="space-y-5 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: TEAL }}>Ventas</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Deliverys</h1>
          <p className="mt-1 text-[13px] text-slate-500 sm:text-sm">Entregas de los pedidos confirmados con delivery.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/ventas/pedidos" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300"><ShoppingBag className="h-4 w-4" /> Pedidos</Link>
          <button type="button" onClick={imprimir} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300"><Printer className="h-4 w-4" /> Imprimir hoja de ruta</button>
          <button type="button" onClick={() => setVerConfig(true)} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300"><Settings className="h-4 w-4" /> Configuración</button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)}
            className={`rounded-xl border px-3.5 py-1.5 text-sm font-semibold transition ${tab === t.key ? "border-transparent text-white shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}
            style={tab === t.key ? { backgroundColor: TEAL } : undefined}>
            {t.label}
          </button>
        ))}
        <button type="button" onClick={() => void cargar()} className="ml-auto rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:border-slate-300" title="Actualizar">
          <RefreshCw className={`h-4 w-4 ${cargando ? "animate-spin" : ""}`} />
        </button>
      </div>

      {porRepartidor.size > 0 && (tab === "hoy" || tab === "manana") ? (
        <div className="flex flex-wrap gap-2">
          {[...porRepartidor.entries()].map(([rid, lista]) => (
            <button key={rid} type="button" onClick={() => whatsapp(rid)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-100">
              <MessageCircle className="h-4 w-4" /> Enviar a {lista[0].repartidor_nombre} ({lista.length})
            </button>
          ))}
        </div>
      ) : null}

      {error ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
      {repartidores.length === 0 && !cargando ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">Todavía no hay repartidores. Agregalos en Configuración.</p>
      ) : null}

      {cargando && entregas.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
      ) : entregas.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: `${TEAL}14`, color: TEAL }}><Truck className="h-7 w-7" /></span>
          <h2 className="mt-4 text-base font-semibold text-slate-900">Sin entregas</h2>
          <p className="mt-1 max-w-xs text-sm text-slate-500">Las entregas aparecen cuando se confirma un pedido con delivery.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {grupos.map(([zona, grupo]) => (
            <section key={zona} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <h2 className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700">
                <MapPin className="h-4 w-4 text-slate-400" /> {zona} <span className="text-xs font-normal text-slate-400">{grupo.length}</span>
              </h2>
              <ul className="divide-y divide-slate-100">
                {grupo.map((e, i) => {
                  const est = ESTADOS_ENTREGA[e.estado];
                  const bloqueada = e.estado === "en_camino" || e.estado === "entregado";
                  return (
                    <li key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <div className="flex flex-col">
                        <button type="button" disabled={i === 0} onClick={() => void mover(grupo, i, -1)} className="rounded p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30" title="Subir"><ArrowUp className="h-3.5 w-3.5" /></button>
                        <button type="button" disabled={i === grupo.length - 1} onClick={() => void mover(grupo, i, 1)} className="rounded p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30" title="Bajar"><ArrowDown className="h-3.5 w-3.5" /></button>
                      </div>
                      <button type="button" onClick={() => setPedido(e.pedido_id)} className="min-w-[200px] flex-1 text-left">
                        <p className="text-sm font-semibold text-slate-900">#{e.numero} · {e.cliente_nombre}</p>
                        <p className="text-xs text-slate-500">{e.direccion}{e.ciudad ? `, ${e.ciudad}` : ""}{tab === "sin_asignar" ? ` · ${fechaCorta(e.fecha)}` : ""}</p>
                        {e.motivo_no_entrega ? <p className="text-xs text-rose-600">No entregado ({e.intentos}): {e.motivo_no_entrega}</p> : null}
                      </button>
                      <span className="text-sm tabular-nums text-slate-700">{e.cobrar_al_entregar ? `Cobrar ${gs(e.total)}` : "Pagado"}</span>
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${est.cls}`}>{est.label}</span>
                      <select value={e.repartidor_usuario_id ?? ""} disabled={bloqueada} onChange={(ev) => void asignar(e, ev.target.value)}
                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm disabled:bg-slate-50">
                        <option value="">Sin repartidor</option>
                        {repartidores.map((r) => <option key={r.usuario_id} value={r.usuario_id}>{r.nombre}</option>)}
                      </select>
                      {e.estado === "no_entregado" ? (
                        <button type="button" onClick={() => void reabrir(e)} className="text-xs font-semibold underline" style={{ color: TEAL }}>Reprogramar hoy</button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {verConfig ? <ConfigDeliveryModal onClose={() => { setVerConfig(false); void cargar(true); }} /> : null}
      {pedido ? <DetallePedido id={pedido} onClose={() => setPedido(null)} onCambio={() => void cargar(true)} /> : null}
    </div>
  );
}
