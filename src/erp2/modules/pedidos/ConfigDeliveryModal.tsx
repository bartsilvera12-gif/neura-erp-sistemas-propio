"use client";

/** Configuración de delivery: regla del mismo día, zonas con costo y repartidores propios. */
import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Modal } from "@/erp2/components/Modal";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { clienteConfig } from "@/erp2/cliente.config";
import { gs } from "./comun";

const TEAL = clienteConfig.color;
const INPUT = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-400";
const DIAS = [
  { n: 1, l: "Lun" }, { n: 2, l: "Mar" }, { n: 3, l: "Mié" }, { n: 4, l: "Jue" }, { n: 5, l: "Vie" }, { n: 6, l: "Sáb" }, { n: 7, l: "Dom" },
];

type Config = { regla_activa: boolean; hora_corte: string; dias_habiles: number[]; sabado_solo_chicos: boolean; sabado_hasta: string };
type Zona = { id: string; nombre: string; costo: number; activa: boolean; orden: number };
type Repartidor = { id: string; usuario_id: string; nombre: string; telefono: string | null; activo: boolean };
type Usuario = { id: string; nombre: string; email: string | null };
type Resp = { config: Config; zonas: Zona[]; repartidores: Repartidor[]; usuarios: Usuario[]; puede_editar: boolean };

export function ConfigDeliveryModal({ onClose }: { onClose: () => void }) {
  const [d, setD] = useState<Resp | null>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [zona, setZona] = useState({ nombre: "", costo: "" });
  const [rep, setRep] = useState({ usuario_id: "", telefono: "" });

  const cargar = useCallback(async () => {
    try {
      const r = await apiFetch<Resp>("/api/delivery/config");
      setD(r);
      setCfg((c) => c ?? r.config);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar");
    }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  async function hacer(fn: () => Promise<unknown>, ok?: string) {
    setOcupado(true);
    setError(null);
    setAviso(null);
    try {
      await fn();
      await cargar();
      if (ok) setAviso(ok);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setOcupado(false);
    }
  }

  const editable = !!d?.puede_editar;

  return (
    <Modal titulo="Configuración de delivery" onClose={onClose} size="xl">
      {!d || !cfg ? (
        <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
      ) : (
        <div className="space-y-6">
          {!editable ? <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">Solo un administrador puede cambiar esta configuración.</p> : null}
          {error ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
          {aviso ? <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{aviso}</p> : null}

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-800">Regla de entrega en el día</h3>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-0.5" disabled={!editable} checked={cfg.regla_activa} onChange={(e) => setCfg({ ...cfg, regla_activa: e.target.checked })} />
              <span>Activa: los pedidos con delivery donde <strong>todos</strong> los productos son &quot;aptos delivery rápido&quot; y hay stock salen el mismo día si entran antes de la hora de corte.</span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-sm text-slate-600">Hora de corte</label>
              <input type="time" disabled={!editable} value={cfg.hora_corte} onChange={(e) => setCfg({ ...cfg, hora_corte: e.target.value })} className={INPUT} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DIAS.map((x) => {
                const on = cfg.dias_habiles.includes(x.n);
                return (
                  <button key={x.n} type="button" disabled={!editable}
                    onClick={() => setCfg({ ...cfg, dias_habiles: on ? cfg.dias_habiles.filter((n) => n !== x.n) : [...cfg.dias_habiles, x.n].sort() })}
                    className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${on ? "text-white" : "border border-slate-200 text-slate-500"}`}
                    style={on ? { backgroundColor: TEAL } : undefined}>
                    {x.l}
                  </button>
                );
              })}
            </div>
            <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" disabled={!editable} checked={cfg.sabado_solo_chicos} onChange={(e) => setCfg({ ...cfg, sabado_solo_chicos: e.target.checked })} />
              <span>Sábados: solo pedidos con productos chicos (&quot;aptos delivery rápido&quot;), hasta las</span>
              <input type="time" disabled={!editable || !cfg.sabado_solo_chicos} value={cfg.sabado_hasta} onChange={(e) => setCfg({ ...cfg, sabado_hasta: e.target.value })} className={INPUT} />
            </label>
            {editable ? (
              <button type="button" disabled={ocupado} onClick={() => void hacer(() => apiFetch("/api/delivery/config", { method: "PUT", body: JSON.stringify(cfg) }), "Configuración guardada")}
                className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ backgroundColor: TEAL }}>
                Guardar regla
              </button>
            ) : null}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-800">Zonas y costo de envío</h3>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {d.zonas.length === 0 ? <li className="px-3 py-2 text-sm text-slate-400">Sin zonas.</li> : d.zonas.map((z) => (
                <li key={z.id} className={`flex items-center justify-between gap-2 px-3 py-2 text-sm ${z.activa ? "" : "opacity-50"}`}>
                  <span className="font-medium text-slate-800">{z.nombre}{z.activa ? "" : " (inactiva)"}</span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums text-slate-600">{gs(z.costo)}</span>
                    {editable ? (
                      <button type="button" disabled={ocupado} onClick={() => void hacer(() => apiFetch(`/api/delivery/zonas/${z.id}`, { method: "DELETE" }))}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Quitar"><Trash2 className="h-4 w-4" /></button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
            {editable ? (
              <div className="flex flex-wrap gap-2">
                <input value={zona.nombre} onChange={(e) => setZona({ ...zona, nombre: e.target.value })} placeholder="Zona (ej. Asunción)" className={`${INPUT} min-w-0 flex-1`} />
                <input value={zona.costo} inputMode="numeric" onChange={(e) => setZona({ ...zona, costo: e.target.value.replace(/\D/g, "") })} placeholder="Costo Gs." className={`${INPUT} w-32`} />
                <button type="button" disabled={ocupado || !zona.nombre.trim()}
                  onClick={() => void hacer(async () => {
                    await apiFetch("/api/delivery/zonas", { method: "POST", body: JSON.stringify({ nombre: zona.nombre, costo: Number(zona.costo) || 0, orden: d.zonas.length + 1 }) });
                    setZona({ nombre: "", costo: "" });
                  })}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300 disabled:opacity-50">
                  <Plus className="h-4 w-4" /> Agregar
                </button>
              </div>
            ) : null}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-800">Repartidores</h3>
            <p className="text-xs text-slate-500">Son usuarios del sistema: entran a <strong>/repartidor</strong> desde el celular y ven solo sus entregas.</p>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {d.repartidores.length === 0 ? <li className="px-3 py-2 text-sm text-slate-400">Sin repartidores.</li> : d.repartidores.map((r) => (
                <li key={r.id} className={`flex items-center justify-between gap-2 px-3 py-2 text-sm ${r.activo ? "" : "opacity-50"}`}>
                  <span><span className="font-medium text-slate-800">{r.nombre}</span> <span className="text-slate-500">{r.telefono ?? "sin teléfono"}</span>{r.activo ? "" : " (inactivo)"}</span>
                  {editable && r.activo ? (
                    <button type="button" disabled={ocupado} onClick={() => void hacer(() => apiFetch(`/api/delivery/repartidores/${r.id}`, { method: "DELETE" }))}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Desactivar"><Trash2 className="h-4 w-4" /></button>
                  ) : null}
                </li>
              ))}
            </ul>
            {editable ? (
              <div className="flex flex-wrap gap-2">
                <select value={rep.usuario_id} onChange={(e) => setRep({ ...rep, usuario_id: e.target.value })} className={`${INPUT} min-w-0 flex-1`}>
                  <option value="">Elegí el usuario</option>
                  {d.usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}{u.email ? ` — ${u.email}` : ""}</option>)}
                </select>
                <input value={rep.telefono} inputMode="tel" onChange={(e) => setRep({ ...rep, telefono: e.target.value })} placeholder="WhatsApp" className={`${INPUT} w-40`} />
                <button type="button" disabled={ocupado || !rep.usuario_id}
                  onClick={() => void hacer(async () => {
                    await apiFetch("/api/delivery/repartidores", { method: "POST", body: JSON.stringify({ usuario_id: rep.usuario_id, telefono: rep.telefono }) });
                    setRep({ usuario_id: "", telefono: "" });
                  })}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300 disabled:opacity-50">
                  <Plus className="h-4 w-4" /> Agregar
                </button>
              </div>
            ) : null}
          </section>
        </div>
      )}
    </Modal>
  );
}
