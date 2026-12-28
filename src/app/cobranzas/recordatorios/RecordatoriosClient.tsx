"use client";

/**
 * Cobranzas → Recordatorios por WhatsApp (FASE 1).
 * Configura cuándo y qué se avisa, y muestra a quién se le escribiría hoy y con qué texto.
 * Esta pantalla NO envía mensajes: todavía no existe el envío.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BellOff, CalendarClock, ChevronDown, Clock, MessageSquareText, RefreshCw, Save, Users } from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

type TipoAviso = "emision" | "recordatorio" | "vencimiento" | "mora";
type Estado = "listo" | "sin_telefono" | "promesa" | "no_enviar";

type Config = {
  envio_activo: boolean;
  dia_emision: number;
  dia_recordatorio: number;
  avisar_vencimiento: boolean;
  dia_aviso_corte: number;
  hora_envio: string;
  datos_pago: string;
  firma: string;
  texto_emision: string;
  texto_recordatorio: string;
  texto_vencimiento: string;
  texto_mora: string;
  updated_at: string | null;
};

type Aviso = {
  cliente_id: string;
  cliente: string;
  servicio: string;
  facturas: { numero: string; vencimiento: string; saldo: number; vencida: boolean }[];
  total: number;
  promesa_fecha: string | null;
  destino: { tipo: string; valor: string; nombre: string; telefono: string | null; telefono_cargado: string; problema: string | null };
  opciones_destino: { valor: string; etiqueta: string }[];
  estado: Estado;
  mensaje: string;
};

type Datos = {
  hoy: string;
  dia_corte: number;
  puede_editar: boolean;
  config: Config;
  variables: { clave: string; ayuda: string }[];
  textos_por_defecto: Record<TipoAviso, string>;
  proximos: { emision: string; recordatorio: string; mora: string };
  avisos: Record<TipoAviso, Aviso[]>;
};

const fmtFecha = (s: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
};
const fmtGs = (n: number) => `Gs. ${Math.round(n || 0).toLocaleString("es-PY")}`;
const fmtTel = (t: string | null) => (!t ? "" : t.length === 12 && t.startsWith("595") ? `+${t.slice(0, 3)} ${t.slice(3, 6)} ${t.slice(6, 9)} ${t.slice(9)}` : `+${t}`);

const AVISOS: { id: TipoAviso; titulo: string; campo: "texto_emision" | "texto_recordatorio" | "texto_vencimiento" | "texto_mora"; vacio: string }[] = [
  { id: "emision", titulo: "Factura emitida", campo: "texto_emision", vacio: "Hoy no hay cuotas por vencer. Las del mes próximo aparecen cuando se generan las facturas, el día 1." },
  { id: "recordatorio", titulo: "Recordatorio", campo: "texto_recordatorio", vacio: "Hoy no hay cuotas por vencer. Las del mes próximo aparecen cuando se generan las facturas, el día 1." },
  { id: "vencimiento", titulo: "Día del vencimiento", campo: "texto_vencimiento", vacio: "Hoy no hay cuotas por vencer. Las del mes próximo aparecen cuando se generan las facturas, el día 1." },
  { id: "mora", titulo: "Aviso de corte", campo: "texto_mora", vacio: "No hay clientes SaaS o Web con cuotas vencidas." },
];

const ESTADO: Record<Estado, { texto: string; clase: string }> = {
  listo: { texto: "Se le avisaría", clase: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  sin_telefono: { texto: "Falta un teléfono válido", clase: "bg-amber-50 text-amber-700 ring-amber-200" },
  promesa: { texto: "No se avisa: tiene promesa de pago", clase: "bg-sky-50 text-sky-700 ring-sky-200" },
  no_enviar: { texto: "No se avisa: está excluido", clase: "bg-slate-100 text-slate-600 ring-slate-200" },
};

const CAMPO = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20 disabled:bg-slate-50 disabled:text-slate-500";
const ETIQUETA = "mb-1 block text-xs font-semibold text-slate-600";
const TARJETA = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";

export default function RecordatoriosClient() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [form, setForm] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [textoTab, setTextoTab] = useState<TipoAviso>("emision");
  const [tab, setTab] = useState<TipoAviso>("mora");
  const [abierto, setAbierto] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);

  const load = useCallback(async (conForm: boolean) => {
    setCargando(true);
    setError(null);
    try {
      const res = await fetchWithSupabaseSession("/api/cobranzas/recordatorios", { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as { success?: boolean; data?: Datos; error?: string } | null;
      if (!res.ok || !j?.success || !j.data) throw new Error(j?.error ?? "No se pudo cargar");
      setDatos(j.data);
      if (conForm) setForm(j.data.config);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  const editable = !!datos?.puede_editar;
  const hayCambios = useMemo(() => !!datos && !!form && JSON.stringify(form) !== JSON.stringify(datos.config), [datos, form]);
  const set = <K extends keyof Config>(k: K, v: Config[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  const guardar = async () => {
    if (!form) return;
    setGuardando(true);
    setError(null);
    setAviso(null);
    try {
      const res = await fetchWithSupabaseSession("/api/cobranzas/recordatorios", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
      if (!res.ok || !j?.success) throw new Error(j?.error ?? "No se pudo guardar");
      setAviso("Configuración guardada. No se envió ningún mensaje.");
      await load(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  };

  const cambiarDestino = async (a: Aviso, valor: string) => {
    if (valor === a.destino.valor || valor === "grupo") return;
    setCambiando(a.cliente_id);
    setError(null);
    try {
      const res = await fetchWithSupabaseSession("/api/cobranzas/recordatorios/destino", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cliente_id: a.cliente_id, destino: valor }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
      if (!res.ok || !j?.success) throw new Error(j?.error ?? "No se pudo cambiar");
      await load(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cambiar");
    } finally {
      setCambiando(null);
    }
  };

  const lista = datos?.avisos[tab] ?? [];
  const seAvisaria = lista.filter((a) => a.estado === "listo");
  const actual = AVISOS.find((a) => a.id === tab) ?? AVISOS[0];
  const textoActual = AVISOS.find((a) => a.id === textoTab) ?? AVISOS[0];

  return (
    <div className="space-y-5 pb-10">
      {/* Encabezado */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/cobranzas" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 no-underline hover:text-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Volver a Cobranzas
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Recordatorios de cobranza por WhatsApp</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-200">
              <BellOff className="h-3.5 w-3.5" /> Envío desactivado
            </span>
          </div>
          <p className="mt-1.5 max-w-3xl text-sm text-slate-500">
            Acá se define cuándo y qué se le avisa a cada cliente SaaS o Web con cuotas pendientes. Por ahora es solo configuración y vista previa:
            <b className="font-semibold text-slate-700"> no se le envía ningún mensaje a nadie</b>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(false)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:border-[#4FAEB2]/60 hover:text-[#3F8E91]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${cargando ? "animate-spin" : ""}`} /> Actualizar
        </button>
      </div>

      {error ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p> : null}
      {aviso ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{aviso}</p> : null}
      {cargando && !datos ? <p className="text-sm text-slate-400">Cargando…</p> : null}

      {datos && form ? (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Cuándo se avisa */}
            <section className={TARJETA}>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <CalendarClock className="h-4 w-4 text-[#4FAEB2]" /> Cuándo se avisa
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className={ETIQUETA}>Factura emitida: día del mes</span>
                  <input type="number" min={1} max={28} disabled={!editable} value={form.dia_emision} onChange={(e) => set("dia_emision", Number(e.target.value))} className={CAMPO} />
                  <span className="mt-1 block text-xs text-slate-500">Próximo: {fmtFecha(datos.proximos.emision)}</span>
                </label>
                <label className="block">
                  <span className={ETIQUETA}>Recordatorio: día del mes</span>
                  <input type="number" min={1} max={28} disabled={!editable} value={form.dia_recordatorio} onChange={(e) => set("dia_recordatorio", Number(e.target.value))} className={CAMPO} />
                  <span className="mt-1 block text-xs text-slate-500">Próximo: {fmtFecha(datos.proximos.recordatorio)}</span>
                </label>
                <label className="block">
                  <span className={ETIQUETA}>Aviso de corte: día del mes</span>
                  <input type="number" min={1} max={datos.dia_corte - 1} disabled={!editable} value={form.dia_aviso_corte} onChange={(e) => set("dia_aviso_corte", Number(e.target.value))} className={CAMPO} />
                  <span className="mt-1 block text-xs text-slate-500">Próximo: {fmtFecha(datos.proximos.mora)} · el servicio se suspende el día {datos.dia_corte}</span>
                </label>
                <label className="block">
                  <span className={ETIQUETA}>Hora de envío</span>
                  <span className="relative block">
                    <Clock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input type="time" disabled={!editable} value={form.hora_envio} onChange={(e) => set("hora_envio", e.target.value)} className={`${CAMPO} pl-9`} />
                  </span>
                </label>
                <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5">
                  <input type="checkbox" disabled={!editable} checked={form.avisar_vencimiento} onChange={(e) => set("avisar_vencimiento", e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#4FAEB2] focus:ring-[#4FAEB2]/30" />
                  <span>
                    <span className="block text-sm font-medium text-slate-800">Avisar el día del vencimiento</span>
                    <span className="block text-xs text-slate-500">A quien llegue al vencimiento sin haber pagado.</span>
                  </span>
                </label>
              </div>
              <p className="mt-4 text-xs text-slate-500">Quien ya pagó no recibe nada. El aviso de corte no se le manda a quien tiene una promesa de pago vigente.</p>
            </section>

            {/* Datos de pago y firma */}
            <section className={TARJETA}>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Users className="h-4 w-4 text-[#4FAEB2]" /> Datos de pago y firma
              </h2>
              <div className="mt-4 space-y-4">
                <label className="block">
                  <span className={ETIQUETA}>Datos para el pago</span>
                  <textarea rows={5} disabled={!editable} value={form.datos_pago} onChange={(e) => set("datos_pago", e.target.value)} placeholder={"Banco: …\nTitular: …\nRUC: …\nCuenta N.º: …\nAlias: …"} className={`${CAMPO} resize-y leading-relaxed`} />
                  <span className="mt-1 block text-xs text-slate-500">Se agrega al mensaje donde está {"{datos_pago}"}. Si queda vacío, esa parte no aparece.</span>
                </label>
                <label className="block">
                  <span className={ETIQUETA}>Firma</span>
                  <textarea rows={2} disabled={!editable} value={form.firma} onChange={(e) => set("firma", e.target.value)} className={`${CAMPO} resize-y leading-relaxed`} />
                </label>
              </div>
            </section>
          </div>

          {/* Textos */}
          <section className={TARJETA}>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <MessageSquareText className="h-4 w-4 text-[#4FAEB2]" /> Texto de cada aviso
            </h2>
            <div role="tablist" className="mt-4 inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
              {AVISOS.map((a) => (
                <button key={a.id} type="button" role="tab" aria-selected={textoTab === a.id} onClick={() => setTextoTab(a.id)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${textoTab === a.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
                  {a.titulo}
                </button>
              ))}
            </div>
            <textarea rows={11} disabled={!editable} value={form[textoActual.campo]} onChange={(e) => set(textoActual.campo, e.target.value)} className={`${CAMPO} mt-3 resize-y font-mono text-[13px] leading-relaxed`} />
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500">Se reemplazan solos:</span>
              {datos.variables.map((v) => (
                <span key={v.clave} title={v.ayuda} className="cursor-help rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">{v.clave}</span>
              ))}
              {editable && form[textoActual.campo] !== datos.textos_por_defecto[textoActual.id] ? (
                <button type="button" onClick={() => set(textoActual.campo, datos.textos_por_defecto[textoActual.id])} className="ml-auto text-xs font-semibold text-[#3F8E91] hover:underline">
                  Volver al texto original
                </button>
              ) : null}
            </div>
          </section>

          {/* Guardar */}
          {editable ? (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => void guardar()} disabled={!hayCambios || guardando}
                className="inline-flex items-center gap-2 rounded-xl bg-[#4FAEB2] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#3F8E91] disabled:cursor-not-allowed disabled:bg-slate-300">
                <Save className="h-4 w-4" /> {guardando ? "Guardando…" : "Guardar configuración"}
              </button>
              <span className="text-xs text-slate-500">
                {hayCambios ? "Hay cambios sin guardar. Guardar no envía nada." : datos.config.updated_at ? "Sin cambios pendientes." : "Todavía con los valores iniciales: revisalos y guardá."}
              </span>
            </div>
          ) : (
            <p className="text-xs text-slate-500">Solo un administrador puede cambiar la configuración.</p>
          )}

          {/* Vista previa */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">Vista previa: a quién se le escribiría hoy</h2>
              <p className="mt-1 text-xs text-slate-500">
                Con los datos de Cobranzas al {fmtFecha(datos.hoy)} y la configuración guardada. Es solo una simulación: no sale ningún mensaje.
              </p>
            </div>
            <div role="tablist" className="grid grid-cols-1 gap-1 border-b border-slate-200 bg-slate-50/70 p-1.5 sm:grid-cols-2 lg:grid-cols-4">
              {AVISOS.map((a) => {
                const l = datos.avisos[a.id];
                const activa = tab === a.id;
                return (
                  <button key={a.id} type="button" role="tab" aria-selected={activa} onClick={() => { setTab(a.id); setAbierto(null); }}
                    className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors ${activa ? "bg-white shadow-sm ring-1 ring-slate-200" : "hover:bg-white/60"}`}>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm font-semibold ${activa ? "text-slate-900" : "text-slate-600"}`}>{a.titulo}</span>
                      <span className="block truncate text-xs tabular-nums text-slate-500">{fmtGs(l.reduce((s, x) => s + x.total, 0))}</span>
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold tabular-nums ${activa ? "bg-[#4FAEB2] text-white" : "bg-slate-200/70 text-slate-600"}`}>{l.length}</span>
                  </button>
                );
              })}
            </div>

            {lista.length === 0 ? (
              <p className="px-5 py-12 text-center text-sm text-slate-500">{actual.vacio}</p>
            ) : (
              <>
                <p className="border-b border-slate-100 px-5 py-3 text-xs text-slate-500">
                  <span className="font-semibold text-slate-800">{seAvisaria.length}</span> de {lista.length} recibirían el aviso ·{" "}
                  <span className="font-semibold tabular-nums text-slate-800">{fmtGs(seAvisaria.reduce((s, x) => s + x.total, 0))}</span>
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Cliente</th>
                        <th className="px-4 py-3">Se le escribe a</th>
                        <th className="px-4 py-3 text-right">Cuotas</th>
                        <th className="px-4 py-3 text-right">Monto</th>
                        <th className="px-4 py-3">Qué pasa</th>
                        <th className="px-4 py-3" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lista.map((a) => {
                        const ver = abierto === a.cliente_id;
                        return (
                          <FilaAviso key={a.cliente_id} a={a} ver={ver} editable={editable} ocupado={cambiando === a.cliente_id}
                            onVer={() => setAbierto(ver ? null : a.cliente_id)} onDestino={(v) => void cambiarDestino(a, v)} />
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

function FilaAviso({ a, ver, editable, ocupado, onVer, onDestino }: {
  a: Aviso; ver: boolean; editable: boolean; ocupado: boolean; onVer: () => void; onDestino: (valor: string) => void;
}) {
  const e = ESTADO[a.estado];
  const detalleDestino = a.destino.tipo === "grupo" ? "Grupo de WhatsApp" : a.destino.tipo === "no_enviar" ? "" : fmtTel(a.destino.telefono) || a.destino.telefono_cargado || "Sin teléfono";
  return (
    <>
      <tr className="align-top transition-colors hover:bg-slate-50/70">
        <td className="px-4 py-3">
          <span className="block font-medium text-slate-800">{a.cliente}</span>
          <span className="mt-0.5 inline-block rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{a.servicio}</span>
        </td>
        <td className="px-4 py-3">
          {editable ? (
            <select value={a.destino.valor} disabled={ocupado} onChange={(ev) => onDestino(ev.target.value)}
              className="w-full max-w-[280px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20 disabled:opacity-60">
              {a.opciones_destino.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
            </select>
          ) : (
            <span className="block text-sm text-slate-800">{a.destino.nombre || "—"}</span>
          )}
          {detalleDestino ? <span className="mt-1 block text-xs tabular-nums text-slate-500">{detalleDestino}</span> : null}
          {a.destino.problema ? <span className="mt-0.5 block text-xs text-amber-600">{a.destino.problema}</span> : null}
        </td>
        <td className="px-4 py-3 text-right tabular-nums text-slate-700">{a.facturas.length}</td>
        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-800">{fmtGs(a.total)}</td>
        <td className="px-4 py-3">
          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${e.clase}`}>{e.texto}</span>
          {a.estado === "promesa" ? <span className="mt-1 block text-xs text-slate-500">Prometió pagar el {fmtFecha(a.promesa_fecha)}</span> : null}
        </td>
        <td className="whitespace-nowrap px-4 py-3 text-right">
          <button type="button" onClick={onVer} aria-expanded={ver}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#4FAEB2]/60 hover:text-[#3F8E91]">
            {ver ? "Ocultar mensaje" : "Ver mensaje"} <ChevronDown className={`h-3.5 w-3.5 transition-transform ${ver ? "rotate-180" : ""}`} />
          </button>
        </td>
      </tr>
      {ver ? (
        <tr className="bg-slate-50/60">
          <td colSpan={6} className="px-4 pb-4 pt-1">
            <div className="max-w-2xl rounded-2xl rounded-tl-sm border border-emerald-100 bg-[#E7F8EC] px-4 py-3 text-[13px] leading-relaxed text-slate-800 shadow-sm">
              <p className="whitespace-pre-wrap">{a.mensaje}</p>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Facturas: {a.facturas.map((f) => `${f.numero} (vence ${fmtFecha(f.vencimiento)})`).join(" · ")}
            </p>
          </td>
        </tr>
      ) : null}
    </>
  );
}
