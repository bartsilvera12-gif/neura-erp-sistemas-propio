"use client";

/**
 * Cobranzas → Recordatorios por WhatsApp (FASE 1).
 * Configura cuándo y qué se avisa, y muestra a quién se le escribiría hoy y con qué texto.
 * Esta pantalla NO envía mensajes: todavía no existe el envío.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ClipboardList, FlaskConical, Send, ArrowLeft, BellOff, CalendarClock, ChevronDown, Landmark, Lock, MessageSquareText, RefreshCw, Save, ShieldOff, Users, X, Check, UserRound, UsersRound, BellOff as SinAviso } from "lucide-react";
import { CapaModal } from "@/erp2/components/CapaModal";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

type TipoAviso = "emision" | "recordatorio" | "vencimiento" | "mora";
type Estado = "listo" | "sin_telefono" | "promesa" | "no_enviar";
type CampoTexto = "texto_emision" | "texto_recordatorio" | "texto_vencimiento" | "texto_mora";

type Config = {
  envio_activo: boolean;
  activo_desde: string | null;
  dia_emision: number;
  dia_recordatorio: number;
  avisar_vencimiento: boolean;
  dia_aviso_corte: number;
  hora_envio: string;
  pausa_segundos: number;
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
  historial: FilaCorrida[];
};

type FilaCorrida = {
  fecha: string;
  tipo: TipoAviso;
  cliente_id: string;
  cliente: string;
  destino: string;
  telefono: string | null;
  total: number;
  cuotas: number;
  estado: "simulado" | "omitido" | "pendiente" | "enviando" | "enviado" | "error";
  motivo: string | null;
  mensaje: string;
};

const fmtFecha = (s: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
};
const fmtGs = (n: number) => `Gs. ${Math.round(n || 0).toLocaleString("es-PY")}`;
const fmtTel = (t: string | null) => (!t ? "" : t.length === 12 && t.startsWith("595") ? `+${t.slice(0, 3)} ${t.slice(3, 6)} ${t.slice(6, 9)} ${t.slice(9)}` : `+${t}`);

const SIN_CUOTAS = "Hoy no hay cuotas por vencer. Las del mes próximo aparecen cuando se generan las facturas, el día 1.";
const AVISOS: { id: TipoAviso; titulo: string; para: string; campo: CampoTexto; vacio: string }[] = [
  { id: "emision", titulo: "Factura emitida", para: "Avisa que ya está la factura del mes.", campo: "texto_emision", vacio: SIN_CUOTAS },
  { id: "recordatorio", titulo: "Recordatorio", para: "Recuerda que se acerca el vencimiento.", campo: "texto_recordatorio", vacio: SIN_CUOTAS },
  { id: "vencimiento", titulo: "Día del vencimiento", para: "Avisa que la factura vence hoy.", campo: "texto_vencimiento", vacio: SIN_CUOTAS },
  { id: "mora", titulo: "Aviso de corte", para: "Avisa que el servicio se va a suspender.", campo: "texto_mora", vacio: "No hay clientes SaaS o Web con cuotas vencidas." },
];

const ESTADO: Record<Estado, { texto: string; clase: string }> = {
  listo: { texto: "Se le avisaría", clase: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  sin_telefono: { texto: "Falta un teléfono válido", clase: "bg-amber-50 text-amber-700 ring-amber-200" },
  promesa: { texto: "No se avisa: tiene promesa de pago", clase: "bg-sky-50 text-sky-700 ring-sky-200" },
  no_enviar: { texto: "No se avisa: está excluido", clase: "bg-slate-100 text-slate-600 ring-slate-200" },
};

const CAMPO = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20 disabled:bg-slate-50 disabled:text-slate-500";
const ETIQUETA = "mb-1.5 block text-xs font-semibold text-slate-600";
const TARJETA = "rounded-2xl border border-slate-200 bg-white shadow-sm";
const BURBUJA = "rounded-2xl rounded-tl-sm border border-emerald-100 bg-[#E7F8EC] px-4 py-3 text-[13px] leading-relaxed text-slate-800 shadow-sm";

/** Ejemplo de cómo queda el texto que se está editando, con un cliente de muestra. */
function ejemplo(plantilla: string, form: Config, diaCorte: number, hoy: string): string {
  const [y, m] = hoy.split("-").map((x) => parseInt(x, 10));
  const sig = new Date(Date.UTC(y, m, 1));
  const mes = sig.toLocaleDateString("es-PY", { month: "long", timeZone: "UTC" });
  const anio = sig.getUTCFullYear();
  const venc = `10/${String(sig.getUTCMonth() + 1).padStart(2, "0")}/${anio}`;
  const valores: Record<string, string> = {
    "{saludo}": "Estimado/a Fernando Usher:",
    "{cliente}": "CHARME",
    "{detalle}": `la factura FAC-001246, a nombre de CHARME, correspondiente a ${mes} de ${anio}, por Gs. 500.000`,
    "{total}": "Gs. 500.000",
    "{vencimiento}": venc,
    "{dia_corte}": String(diaCorte),
    "{datos_pago}": form.datos_pago.trim() ? `Datos para el pago:\n${form.datos_pago.trim()}` : "",
    "{firma}": form.firma.trim(),
  };
  let out = plantilla;
  for (const [k, v] of Object.entries(valores)) out = out.split(k).join(v);
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export default function RecordatoriosClient() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [form, setForm] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [sel, setSel] = useState<TipoAviso>("emision");
  const [verLista, setVerLista] = useState(false);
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
  const enviando = !!datos && datos.config.envio_activo && !!datos.config.activo_desde;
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
  const elegido = AVISOS.find((a) => a.id === sel) ?? AVISOS[0];

  // Resumen de la vista previa (lo que se ve con la lista cerrada).
  const resumen = useMemo(() => {
    if (!datos) return "";
    const partes = AVISOS.map((a) => ({ a, n: datos.avisos[a.id].filter((x) => x.estado === "listo").length })).filter((p) => p.n > 0);
    if (partes.length === 0) return "Hoy no le correspondería ningún aviso a nadie.";
    return `${partes.map((p) => `${p.a.titulo}: ${p.n} ${p.n === 1 ? "cliente" : "clientes"}`).join(" · ")}.`;
  }, [datos]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-28">
      {/* Encabezado */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/cobranzas" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 no-underline hover:text-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Volver a Cobranzas
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Recordatorios de cobranza por WhatsApp</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Cuándo se le avisa a cada cliente SaaS o Web con cuotas pendientes, y qué se le dice.</p>
        </div>
        <button
          type="button"
          onClick={() => void load(false)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:border-[#4FAEB2]/60 hover:text-[#3F8E91]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${cargando ? "animate-spin" : ""}`} /> Actualizar
        </button>
      </div>

      {datos ? <EstadoEnvio config={datos.config} hoy={datos.hoy} editable={editable} onCambio={() => void load(true)} /> : null}

      {error ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p> : null}
      {aviso ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{aviso}</p> : null}
      {cargando && !datos ? <p className="text-sm text-slate-400">Cargando…</p> : null}

      {datos && form ? (
        <>
          {/* 1 · Calendario */}
          <section className={TARJETA}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <CalendarClock className="h-4 w-4 text-[#4FAEB2]" /> Calendario de avisos
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">Los cuatro avisos del mes, en orden. Quien ya pagó no recibe los siguientes.</p>
              </div>
              <label className="flex items-center gap-2.5">
                <span className="text-xs font-semibold text-slate-600">Hora de envío</span>
                <input type="time" disabled={!editable} value={form.hora_envio} onChange={(e) => set("hora_envio", e.target.value)} className={`${CAMPO} w-32 tabular-nums`} />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-slate-100 bg-slate-50/60 px-6 py-4">
              <div className="min-w-0 flex-1 basis-72">
                <p className="text-sm font-semibold text-slate-800">Pausa entre un mensaje y el siguiente</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Los avisos salen de a uno, con esta espera entre cada uno (máximo 10 minutos). Se envía de lunes a viernes desde la hora de envío hasta las 18:00 y los sábados hasta las 12:00. Domingos y feriados no se envía: el aviso pasa al siguiente día hábil (el de corte, al anterior).
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="block w-16">
                  <input type="number" min={0} max={10} step={1} disabled={!editable} aria-label="Minutos de pausa" value={Math.floor(form.pausa_segundos / 60)}
                    onChange={(e) => set("pausa_segundos", Math.max(1, Math.min(600, Math.max(0, Math.min(10, Math.round(Number(e.target.value) || 0))) * 60 + (form.pausa_segundos % 60))))}
                    className={`${CAMPO} text-center tabular-nums`} />
                </span>
                <span className="text-xs font-medium text-slate-600">min</span>
                <span className="ml-2 block w-16">
                  <input type="number" min={0} max={59} step={1} disabled={!editable} aria-label="Segundos de pausa" value={form.pausa_segundos % 60}
                    onChange={(e) => set("pausa_segundos", Math.max(1, Math.min(600, Math.floor(form.pausa_segundos / 60) * 60 + Math.max(0, Math.min(59, Math.round(Number(e.target.value) || 0))))))}
                    className={`${CAMPO} text-center tabular-nums`} />
                </span>
                <span className="text-xs font-medium text-slate-600">seg</span>
              </div>
            </div>

            <div className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
              <Paso n={1} titulo="Factura emitida" para={AVISOS[0].para} pie={`Próximo: ${fmtFecha(datos.proximos.emision)}`}>
                <DiaInput valor={form.dia_emision} max={28} disabled={!editable} onChange={(v) => set("dia_emision", v)} />
              </Paso>
              <Paso n={2} titulo="Recordatorio" para={AVISOS[1].para} pie={`Próximo: ${fmtFecha(datos.proximos.recordatorio)}`}>
                <DiaInput valor={form.dia_recordatorio} max={28} disabled={!editable} onChange={(v) => set("dia_recordatorio", v)} />
              </Paso>
              <Paso n={3} titulo="Día del vencimiento" para={AVISOS[2].para} pie="Sale el día que vence cada factura.">
                <label className="flex h-[42px] cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3">
                  <input type="checkbox" disabled={!editable} checked={form.avisar_vencimiento} onChange={(e) => set("avisar_vencimiento", e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-[#4FAEB2] focus:ring-[#4FAEB2]/30" />
                  <span className="text-sm font-medium text-slate-800">{form.avisar_vencimiento ? "Se avisa" : "No se avisa"}</span>
                </label>
              </Paso>
              <Paso n={4} titulo="Aviso de corte" para={AVISOS[3].para} pie={`Próximo: ${fmtFecha(datos.proximos.mora)}`}>
                <DiaInput valor={form.dia_aviso_corte} max={datos.dia_corte - 1} disabled={!editable} onChange={(v) => set("dia_aviso_corte", v)} />
              </Paso>
            </div>

            <p className="flex items-center gap-2 border-t border-slate-100 px-6 py-3 text-xs text-slate-500">
              <Lock className="h-3.5 w-3.5 text-slate-400" />
              El día {datos.dia_corte} se suspende el servicio a quien no pagó. El aviso de corte no se le manda a quien tiene una promesa de pago vigente.
            </p>
          </section>

          {/* 2 · Mensajes */}
          <section className={TARJETA}>
            <div className="border-b border-slate-100 px-6 py-4">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <MessageSquareText className="h-4 w-4 text-[#4FAEB2]" /> Texto de cada aviso
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">Elegí un aviso, editá el texto a la izquierda y mirá a la derecha cómo le llegaría al cliente.</p>
            </div>
            <div className="p-6">
              <div role="tablist" className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
                {AVISOS.map((a, i) => (
                  <button key={a.id} type="button" role="tab" aria-selected={sel === a.id} onClick={() => setSel(a.id)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${sel === a.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
                    {i + 1}. {a.titulo}
                  </button>
                ))}
              </div>

              <div className="mt-4 grid gap-6 lg:grid-cols-2">
                <div>
                  <span className={ETIQUETA}>Texto</span>
                  <textarea rows={14} disabled={!editable} value={form[elegido.campo]} onChange={(e) => set(elegido.campo, e.target.value)} className={`${CAMPO} resize-y text-[13px] leading-relaxed`} />
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-slate-500">Se completan solos:</span>
                    {datos.variables.map((v) => (
                      <span key={v.clave} title={v.ayuda} className="cursor-help rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">{v.clave}</span>
                    ))}
                  </div>
                  {editable && form[elegido.campo] !== datos.textos_por_defecto[elegido.id] ? (
                    <button type="button" onClick={() => set(elegido.campo, datos.textos_por_defecto[elegido.id])} className="mt-2 text-xs font-semibold text-[#3F8E91] hover:underline">
                      Volver al texto original
                    </button>
                  ) : null}
                </div>
                <div>
                  <span className={ETIQUETA}>Así le llegaría (ejemplo)</span>
                  <div className="rounded-xl bg-[#EFEAE2] p-4">
                    <div className={BURBUJA}>
                      <p className="whitespace-pre-wrap">{ejemplo(form[elegido.campo], form, datos.dia_corte, datos.hoy)}</p>
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">Cliente y factura de muestra. El saludo y los datos cambian solos según cada cliente.</p>
                  {editable ? <EnviarPrueba tipo={elegido.id} titulo={elegido.titulo} hayCambios={hayCambios} /> : null}
                </div>
              </div>
            </div>
          </section>

          {/* 3 · Datos de pago y firma */}
          <section className={TARJETA}>
            <div className="border-b border-slate-100 px-6 py-4">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Landmark className="h-4 w-4 text-[#4FAEB2]" /> Datos de pago y firma
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">Se agregan solos a los cuatro avisos.</p>
            </div>
            <div className="grid gap-6 p-6 lg:grid-cols-2">
              <label className="block">
                <span className={ETIQUETA}>Datos para el pago</span>
                <textarea rows={5} disabled={!editable} value={form.datos_pago} onChange={(e) => set("datos_pago", e.target.value)} placeholder={"Banco: …\nTitular: …\nRUC: …\nCuenta N.º: …\nAlias: …"} className={`${CAMPO} resize-y leading-relaxed`} />
                <span className="mt-1.5 block text-xs text-slate-500">
                  {form.datos_pago.trim() ? "Van debajo del texto, con el título «Datos para el pago»." : "Todavía sin cargar: mientras esté vacío, los avisos salen sin datos de pago."}
                </span>
              </label>
              <label className="block">
                <span className={ETIQUETA}>Firma</span>
                <textarea rows={5} disabled={!editable} value={form.firma} onChange={(e) => set("firma", e.target.value)} className={`${CAMPO} resize-y leading-relaxed`} />
                <span className="mt-1.5 block text-xs text-slate-500">Cierra cada mensaje, después de «Atentamente».</span>
              </label>
            </div>
          </section>

          {/* 4 · Vista previa (desplegable, empieza cerrada) */}
          <section className={`${TARJETA} overflow-hidden`}>
            <button type="button" onClick={() => setVerLista((v) => !v)} aria-expanded={verLista}
              className="flex w-full items-center gap-4 px-6 py-4 text-left transition-colors hover:bg-slate-50/70">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <Users className="h-4 w-4 text-[#4FAEB2]" /> A quién se le escribiría hoy
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">{resumen} Es una simulación con los datos de Cobranzas al {fmtFecha(datos.hoy)}.</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm">
                {verLista ? "Ocultar lista" : "Ver lista"} <ChevronDown className={`h-3.5 w-3.5 transition-transform ${verLista ? "rotate-180" : ""}`} />
              </span>
            </button>

            {verLista ? (
              <div className="border-t border-slate-200">
                <div role="tablist" className="grid grid-cols-2 gap-1 border-b border-slate-200 bg-slate-50/70 p-1.5 lg:grid-cols-4">
                  {AVISOS.map((a) => {
                    const l = datos.avisos[a.id];
                    const activa = tab === a.id;
                    return (
                      <button key={a.id} type="button" role="tab" aria-selected={activa} onClick={() => { setTab(a.id); setAbierto(null); }}
                        className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors ${activa ? "bg-white shadow-sm ring-1 ring-slate-200" : "hover:bg-white/60"}`}>
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-sm font-semibold ${activa ? "text-slate-900" : "text-slate-600"}`}>{a.titulo}</span>
                          <span className="block truncate text-xs tabular-nums text-slate-500">{fmtGs(l.reduce((s, x) => s + x.total, 0))}</span>
                        </span>
                        <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold tabular-nums ${activa ? "bg-[#4FAEB2] text-white" : "bg-slate-200/70 text-slate-600"}`}>{l.length}</span>
                      </button>
                    );
                  })}
                </div>

                {lista.length === 0 ? (
                  <p className="px-6 py-12 text-center text-sm text-slate-500">{actual.vacio}</p>
                ) : (
                  <>
                    <p className="border-b border-slate-100 px-6 py-3 text-xs text-slate-500">
                      <span className="font-semibold text-slate-800">{seAvisaria.length}</span> de {lista.length} recibirían el aviso ·{" "}
                      <span className="font-semibold tabular-nums text-slate-800">{fmtGs(seAvisaria.reduce((s, x) => s + x.total, 0))}</span>
                    </p>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[820px] text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          <tr>
                            <th className="px-6 py-3">Cliente</th>
                            <th className="px-4 py-3">Se le escribe a</th>
                            <th className="px-4 py-3 text-right">Monto</th>
                            <th className="px-4 py-3">Qué pasa</th>
                            <th className="px-6 py-3" />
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
              </div>
            ) : null}
          </section>

          {/* Registro del modo de prueba */}
          <RegistroPrueba historial={datos.historial} hoy={datos.hoy} hora={datos.config.hora_envio} activo={enviando} />

          {/* 5 · Bloqueo por falta de pago */}
          <BloqueoPorMora editable={editable} />

          {/* Guardar: barra fija abajo */}
          {editable ? (
            <div className="sticky bottom-4 z-10">
              <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3 shadow-lg backdrop-blur ${hayCambios ? "border-[#4FAEB2]/50 bg-white" : "border-slate-200 bg-white/95"}`}>
                <span className="text-sm text-slate-600">
                  {hayCambios ? "Hay cambios sin guardar. Guardar no envía ningún mensaje." : datos.config.updated_at ? "Todo guardado." : "Todavía con los valores iniciales: revisalos y guardá."}
                </span>
                <span className="flex items-center gap-2">
                  {hayCambios ? (
                    <button type="button" onClick={() => setForm(datos.config)} disabled={guardando} className="rounded-xl px-3.5 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
                      Descartar
                    </button>
                  ) : null}
                  <button type="button" onClick={() => void guardar()} disabled={(!hayCambios && !!datos.config.updated_at) || guardando}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#4FAEB2] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#3F8E91] disabled:cursor-not-allowed disabled:bg-slate-300">
                    <Save className="h-4 w-4" /> {guardando ? "Guardando…" : "Guardar configuración"}
                  </button>
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">Solo un administrador puede cambiar la configuración.</p>
          )}
        </>
      ) : null}
    </div>
  );
}

function Paso({ n, titulo, para, pie, children }: { n: number; titulo: string; para: string; pie: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex items-center gap-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#4FAEB2] text-xs font-semibold text-white">{n}</span>
        <span className="text-sm font-semibold text-slate-900">{titulo}</span>
      </div>
      <p className="mb-3 mt-1.5 min-h-[32px] text-xs leading-4 text-slate-500">{para}</p>
      <div className="mt-auto">{children}</div>
      <p className="mt-2 text-xs text-slate-500">{pie}</p>
    </div>
  );
}

function DiaInput({ valor, max, disabled, onChange }: { valor: number; max: number; disabled: boolean; onChange: (v: number) => void }) {
  return (
    <label className="flex h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:border-[#4FAEB2] focus-within:ring-2 focus-within:ring-[#4FAEB2]/20">
      <span className="text-sm text-slate-500">Día</span>
      <input type="number" min={1} max={max} disabled={disabled} value={valor} onChange={(e) => onChange(Number(e.target.value))}
        className="w-full border-0 bg-transparent p-0 text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:ring-0 disabled:text-slate-500" />
      <span className="whitespace-nowrap text-xs text-slate-400">de cada mes</span>
    </label>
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
        <td className="px-6 py-3.5">
          <span className="block font-medium text-slate-800">{a.cliente}</span>
          <span className="mt-0.5 block text-xs text-slate-500">{a.servicio} · {a.facturas.length} {a.facturas.length === 1 ? "cuota" : "cuotas"}</span>
        </td>
        <td className="px-4 py-3.5">
          {editable ? (
            <SelectorDestino valor={a.destino.valor} opciones={a.opciones_destino} ocupado={ocupado} onChange={onDestino} />

          ) : (
            <span className="block text-sm text-slate-800">{a.destino.nombre || "—"}</span>
          )}
          {detalleDestino ? <span className="mt-1 block text-xs tabular-nums text-slate-500">{detalleDestino}</span> : null}
          {a.destino.problema ? <span className="mt-0.5 block text-xs text-amber-600">{a.destino.problema}</span> : null}
        </td>
        <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums text-slate-800">{fmtGs(a.total)}</td>
        <td className="px-4 py-3.5">
          <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${e.clase}`}>{e.texto}</span>
          {a.estado === "promesa" ? <span className="mt-1 block text-xs text-slate-500">Prometió pagar el {fmtFecha(a.promesa_fecha)}</span> : null}
        </td>
        <td className="whitespace-nowrap px-6 py-3.5 text-right">
          <button type="button" onClick={onVer} aria-expanded={ver}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#4FAEB2]/60 hover:text-[#3F8E91]">
            {ver ? "Ocultar mensaje" : "Ver mensaje"} <ChevronDown className={`h-3.5 w-3.5 transition-transform ${ver ? "rotate-180" : ""}`} />
          </button>
        </td>
      </tr>
      {ver ? (
        <tr className="bg-slate-50/60">
          <td colSpan={5} className="px-6 pb-4 pt-1">
            <div className={`max-w-2xl ${BURBUJA}`}>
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

/* ───────────────────────── Bloqueo por falta de pago ───────────────────────── */

type ClienteMora = {
  cliente_id: string;
  cliente: string;
  servicio: string;
  cuotas_vencidas: number;
  deuda: number;
  promesa_fecha: string | null;
  accion: "bloquear" | "ya_bloqueado" | "sin_dominio" | "sin_proyecto" | "no_responde";
  dominios: string[];
};
type DatosMora = { hoy: string; modo: "simulacion" | "activo"; dia_corte: number; caen_hoy: ClienteMora[] };

const NO_SE_PUEDE: Record<string, string> = {
  ya_bloqueado: "Ya está bloqueado",
  sin_dominio: "No tiene el dominio cargado",
  sin_proyecto: "No tiene proyecto asociado",
  no_responde: "Su sistema no responde al bloqueo",
};

/**
 * Bloquea ahora a quienes hoy les corresponde, con las mismas reglas del bloqueo automático
 * (las calcula el servidor). Siempre pide confirmación mostrando a quién.
 */
function BloqueoPorMora({ editable }: { editable: boolean }) {
  const [d, setD] = useState<DatosMora | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [confirmar, setConfirmar] = useState(false);
  const [bloqueando, setBloqueando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);

  const load = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await fetchWithSupabaseSession("/api/cobranzas/bloqueo-mora", { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as { success?: boolean; data?: DatosMora; error?: string } | null;
      if (!res.ok || !j?.success || !j.data) throw new Error(j?.error ?? "No se pudo cargar");
      setD(j.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const bloqueables = (d?.caen_hoy ?? []).filter((c) => c.accion === "bloquear");
  const resto = (d?.caen_hoy ?? []).filter((c) => c.accion !== "bloquear");

  const bloquear = async () => {
    setBloqueando(true);
    setError(null);
    try {
      const res = await fetchWithSupabaseSession("/api/cobranzas/bloqueo-mora", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmar: true, cliente_ids: bloqueables.map((c) => c.cliente_id) }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; data?: { bloqueados: string[]; no_bloqueados: string[] }; error?: string } | null;
      if (!res.ok || !j?.success || !j.data) throw new Error(j?.error ?? "No se pudo bloquear");
      const n = j.data.bloqueados.length;
      setResultado(
        n === 0
          ? "No se bloqueó a nadie: la situación cambió desde que se cargó la lista."
          : `Se bloqueó el sistema de ${n} ${n === 1 ? "cliente" : "clientes"}: ${j.data.bloqueados.join(", ")}.` +
            (j.data.no_bloqueados.length ? ` No se pudo con: ${j.data.no_bloqueados.join(", ")}.` : "")
      );
      setConfirmar(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo bloquear");
      setConfirmar(false);
    } finally {
      setBloqueando(false);
    }
  };

  return (
    <section className={TARJETA}>
      <div className="flex flex-wrap items-center gap-4 px-6 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <ShieldOff className="h-4 w-4 text-rose-500" /> Bloquear sistemas por falta de pago
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Mismas reglas que el bloqueo automático: solo SaaS y Web, con cuota vencida, pasado el día {d?.dia_corte ?? 13} y sin promesa de pago vigente.
          </p>
          <p className="mt-2 text-sm text-slate-700">
            {cargando && !d ? (
              "Calculando a quién le corresponde…"
            ) : d ? (
              d.caen_hoy.length === 0 ? (
                "Hoy no le corresponde bloqueo a nadie."
              ) : (
                <>
                  Hoy les corresponde bloqueo a <b className="font-semibold">{d.caen_hoy.length}</b> {d.caen_hoy.length === 1 ? "cliente" : "clientes"}:{" "}
                  <b className="font-semibold">{bloqueables.length}</b> se {bloqueables.length === 1 ? "puede" : "pueden"} bloquear ahora
                  {resto.length ? ` y ${resto.length} no (ya bloqueados o sin dominio cargado)` : ""}.
                </>
              )
            ) : null}
          </p>
          <Link href="/cobranzas/bloqueos" className="mt-1 inline-block text-xs font-semibold text-[#3F8E91] no-underline hover:underline">
            Ver el detalle en Bloqueos por falta de pago
          </Link>
        </div>
        {editable ? (
          <button type="button" onClick={() => { setResultado(null); setConfirmar(true); }} disabled={bloqueables.length === 0 || cargando}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300">
            <Lock className="h-4 w-4" /> Bloquear sistemas{bloqueables.length ? ` (${bloqueables.length})` : ""}
          </button>
        ) : null}
      </div>
      {error ? <p className="border-t border-rose-100 bg-rose-50 px-6 py-3 text-sm text-rose-700">{error}</p> : null}
      {resultado ? <p className="border-t border-emerald-100 bg-emerald-50 px-6 py-3 text-sm text-emerald-700">{resultado}</p> : null}

      {confirmar && d ? (
        <CapaModal onClose={bloqueando ? undefined : () => setConfirmar(false)}>
          <div className="flex max-h-[calc(100dvh-3rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-slate-900">
                  ¿Bloquear el sistema de {bloqueables.length} {bloqueables.length === 1 ? "cliente" : "clientes"}?
                </h3>
                <p className="mt-1 text-sm text-slate-500">Se les corta el acceso ahora mismo. Se desbloquean solos cuando se registra el pago o se carga una promesa de pago.</p>
              </div>
              <button type="button" onClick={() => setConfirmar(false)} disabled={bloqueando} aria-label="Cerrar" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Se van a bloquear</p>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {bloqueables.map((c) => (
                  <li key={c.cliente_id} className="flex items-start gap-3 px-4 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-slate-800">{c.cliente}</span>
                      <span className="block truncate text-xs text-slate-500">{c.servicio} · {c.dominios.join(", ") || "sin dominio"}</span>
                    </span>
                    <span className="whitespace-nowrap text-right text-sm font-semibold tabular-nums text-slate-800">
                      {fmtGs(c.deuda)}
                      <span className="block text-xs font-normal text-slate-500">{c.cuotas_vencidas} {c.cuotas_vencidas === 1 ? "cuota vencida" : "cuotas vencidas"}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {resto.length ? (
                <>
                  <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">No se van a tocar</p>
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/60">
                    {resto.map((c) => (
                      <li key={c.cliente_id} className="flex items-center gap-3 px-4 py-2.5">
                        <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{c.cliente}</span>
                        <span className="whitespace-nowrap text-xs text-slate-500">{NO_SE_PUEDE[c.accion] ?? c.accion}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {d.modo === "simulacion" ? (
                <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                  El bloqueo automático está en modo simulación (no bloquea solo). Este botón sí bloquea de verdad.
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-6 py-4">
              <button type="button" onClick={() => setConfirmar(false)} disabled={bloqueando} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100">
                Cancelar
              </button>
              <button type="button" onClick={() => void bloquear()} disabled={bloqueando}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:bg-slate-300">
                <Lock className="h-4 w-4" /> {bloqueando ? "Bloqueando…" : `Sí, bloquear ${bloqueables.length} ${bloqueables.length === 1 ? "sistema" : "sistemas"}`}
              </button>
            </div>
          </div>
        </CapaModal>
      ) : null}
    </section>
  );
}

/* ───────────────────────── Selector de destino ───────────────────────── */

/** "Contacto adicional · Adm" → { tipo: "Contacto adicional", nombre: "Adm" }. */
function partesOpcion(o: { valor: string; etiqueta: string }) {
  const i = o.etiqueta.indexOf(" · ");
  return i < 0 ? { tipo: o.etiqueta, nombre: "" } : { tipo: o.etiqueta.slice(0, i), nombre: o.etiqueta.slice(i + 3) };
}

function IconoOpcion({ valor, className }: { valor: string; className: string }) {
  if (valor === "no_enviar") return <SinAviso className={className} />;
  if (valor === "grupo") return <UsersRound className={className} />;
  return <UserRound className={className} />;
}

/**
 * Menú propio (no el <select> del navegador). Se dibuja en un portal con posición fija para
 * que la tabla con scroll no lo recorte; se cierra con Escape, clic afuera o al hacer scroll.
 */
function SelectorDestino({ valor, opciones, ocupado, onChange }: {
  valor: string; opciones: { valor: string; etiqueta: string }[]; ocupado: boolean; onChange: (valor: string) => void;
}) {
  const boton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; arriba: boolean } | null>(null);
  const actual = opciones.find((o) => o.valor === valor) ?? opciones[0];
  const p = actual ? partesOpcion(actual) : { tipo: "—", nombre: "" };

  const abrir = () => {
    const r = boton.current?.getBoundingClientRect();
    if (!r) return;
    const alto = opciones.length * 52 + 12;
    const arriba = r.bottom + alto > window.innerHeight - 8 && r.top - alto > 8;
    setPos({ left: r.left, top: arriba ? r.top - 6 : r.bottom + 6, width: Math.max(r.width, 260), arriba });
  };

  useEffect(() => {
    if (!pos) return;
    const cerrar = () => setPos(null);
    const clic = (e: MouseEvent) => {
      if (menu.current?.contains(e.target as Node) || boton.current?.contains(e.target as Node)) return;
      cerrar();
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { cerrar(); boton.current?.focus(); } };
    document.addEventListener("mousedown", clic);
    document.addEventListener("keydown", tecla);
    window.addEventListener("scroll", cerrar, true);
    window.addEventListener("resize", cerrar);
    return () => {
      document.removeEventListener("mousedown", clic);
      document.removeEventListener("keydown", tecla);
      window.removeEventListener("scroll", cerrar, true);
      window.removeEventListener("resize", cerrar);
    };
  }, [pos]);

  return (
    <>
      <button ref={boton} type="button" disabled={ocupado} aria-haspopup="listbox" aria-expanded={!!pos} onClick={() => (pos ? setPos(null) : abrir())}
        className={`flex w-full max-w-[280px] items-center gap-2.5 rounded-xl border bg-white px-3 py-2 text-left shadow-sm transition disabled:opacity-60 ${pos ? "border-[#4FAEB2] ring-2 ring-[#4FAEB2]/20" : "border-slate-200 hover:border-[#4FAEB2]/60"}`}>
        <IconoOpcion valor={valor} className={`h-4 w-4 shrink-0 ${valor === "no_enviar" ? "text-slate-400" : "text-[#4FAEB2]"}`} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-slate-800">{p.nombre || p.tipo}</span>
          {p.nombre ? <span className="block truncate text-[11px] text-slate-500">{p.tipo}</span> : null}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${pos ? "rotate-180" : ""}`} />
      </button>
      {pos
        ? createPortal(
            <div ref={menu} role="listbox"
              style={{ position: "fixed", left: pos.left, top: pos.top, width: pos.width, transform: pos.arriba ? "translateY(-100%)" : undefined }}
              className="z-[60] overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
              {opciones.map((o) => {
                const q = partesOpcion(o);
                const elegida = o.valor === valor;
                const separa = o.valor === "no_enviar" && opciones.length > 1;
                return (
                  <div key={o.valor} className={separa ? "mt-1 border-t border-slate-100 pt-1" : ""}>
                    <button type="button" role="option" aria-selected={elegida}
                      onClick={() => { setPos(null); if (!elegida) onChange(o.valor); }}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${elegida ? "bg-[#4FAEB2]/10" : "hover:bg-slate-50"}`}>
                      <IconoOpcion valor={o.valor} className={`h-4 w-4 shrink-0 ${o.valor === "no_enviar" ? "text-slate-400" : "text-[#4FAEB2]"}`} />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[13px] font-medium ${o.valor === "no_enviar" ? "text-slate-600" : "text-slate-800"}`}>{q.nombre || q.tipo}</span>
                        {q.nombre ? <span className="block truncate text-[11px] text-slate-500">{q.tipo}</span> : null}
                      </span>
                      {elegida ? <Check className="h-4 w-4 shrink-0 text-[#3F8E91]" /> : null}
                    </button>
                  </div>
                );
              })}
            </div>,
            document.body
          )
        : null}
    </>
  );
}

/* ───────────────────────── Enviar una prueba ───────────────────────── */

/** Manda el aviso elegido a UN número escrito a mano, con un cliente real como muestra. */
function EnviarPrueba({ tipo, titulo, hayCambios }: { tipo: TipoAviso; titulo: string; hayCambios: boolean }) {
  const [telefono, setTelefono] = useState("");
  const [cliente, setCliente] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const enviar = async () => {
    setEnviando(true);
    setOk(null);
    setError(null);
    try {
      const res = await fetchWithSupabaseSession("/api/cobranzas/recordatorios/prueba", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ telefono, tipo, cliente }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; data?: { cliente: string; telefono: string }; error?: string } | null;
      if (!res.ok || !j?.success || !j.data) throw new Error(j?.error ?? "No se pudo enviar");
      setOk(`Enviado a ${fmtTel(j.data.telefono)}, con los datos de ${j.data.cliente}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <p className="text-sm font-semibold text-slate-900">Enviar una prueba</p>
      <p className="mt-0.5 text-xs text-slate-500">Manda «{titulo}» solo al número que escribas acá, con los datos de un cliente como muestra. Al cliente no le llega nada.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={ETIQUETA}>Número que lo recibe</span>
          <input type="tel" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="0981 123 456" className={CAMPO} />
        </label>
        <label className="block">
          <span className={ETIQUETA}>Cliente de muestra (opcional)</span>
          <input type="text" value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Parte del nombre" className={CAMPO} />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void enviar()} disabled={enviando || telefono.trim().length < 6}
          className="inline-flex items-center gap-2 rounded-xl border border-[#4FAEB2] bg-white px-4 py-2 text-sm font-semibold text-[#3F8E91] shadow-sm transition hover:bg-[#4FAEB2]/10 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400">
          <Send className="h-4 w-4" /> {enviando ? "Enviando…" : "Enviar prueba"}
        </button>
        {hayCambios ? <span className="text-xs text-amber-700">Tenés cambios sin guardar: la prueba sale con lo último guardado.</span> : null}
      </div>
      {ok ? <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{ok}</p> : null}
      {error ? <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p> : null}
    </div>
  );
}

/* ───────────────────────── Registro del modo de prueba ───────────────────────── */

const TITULO_AVISO: Record<TipoAviso, string> = { emision: "Factura emitida", recordatorio: "Recordatorio", vencimiento: "Día del vencimiento", mora: "Aviso de corte" };

function GruposCorrida({ filas, vacio }: { filas: FilaCorrida[]; vacio: string }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const grupos = useMemo(() => {
    const m = new Map<string, FilaCorrida[]>();
    for (const f of filas) m.set(`${f.fecha}|${f.tipo}`, [...(m.get(`${f.fecha}|${f.tipo}`) ?? []), f]);
    return [...m.entries()];
  }, [filas]);
  if (grupos.length === 0) return <p className="px-6 py-8 text-center text-sm text-slate-500">{vacio}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {grupos.map(([clave, fs]) => {
        const [fecha, tipo] = clave.split("|") as [string, TipoAviso];
        const ver = abierto === clave;
        return (
          <li key={clave}>
            <button type="button" onClick={() => { setAbierto(ver ? null : clave); setMensaje(null); }} aria-expanded={ver}
              className="flex w-full items-center gap-4 px-6 py-3 text-left transition-colors hover:bg-slate-50/70">
              <span className="w-24 shrink-0 text-sm font-semibold tabular-nums text-slate-800">{fmtFecha(fecha)}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-800">{TITULO_AVISO[tipo]}</span>
                <span className="block text-xs text-slate-500">
                  {resumenGrupo(fs)}
                </span>
              </span>
              <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${ver ? "rotate-180" : ""}`} />
            </button>
            {ver ? (
              <div className="bg-slate-50/60 px-6 pb-4">
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                  {fs.map((f) => {
                    const k = `${clave}|${f.cliente_id}`;
                    return (
                      <li key={k} className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-slate-800">{f.cliente}</span>
                            <span className="block truncate text-xs text-slate-500">A {f.destino || "—"}{f.telefono ? ` · ${fmtTel(f.telefono)}` : ""}</span>
                          </span>
                          <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-slate-800">{fmtGs(f.total)}</span>
                          <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${ESTADO_ENVIO[f.estado].clase}`}>
                            {f.estado === "omitido" || f.estado === "error" ? f.motivo ?? ESTADO_ENVIO[f.estado].texto : ESTADO_ENVIO[f.estado].texto}
                          </span>
                          <button type="button" onClick={() => setMensaje(mensaje === k ? null : k)} className="text-xs font-semibold text-[#3F8E91] hover:underline">
                            {mensaje === k ? "Ocultar mensaje" : "Ver mensaje"}
                          </button>
                        </div>
                        {mensaje === k ? <div className={`mt-2 max-w-2xl ${BURBUJA}`}><p className="whitespace-pre-wrap">{f.mensaje}</p></div> : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

const ESTADO_ENVIO: Record<FilaCorrida["estado"], { texto: string; clase: string }> = {
  enviado: { texto: "Enviado", clase: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  simulado: { texto: "Se le habría enviado (prueba)", clase: "bg-sky-50 text-sky-700 ring-sky-200" },
  pendiente: { texto: "En cola para enviar", clase: "bg-amber-50 text-amber-700 ring-amber-200" },
  enviando: { texto: "Envío sin confirmar: revisar", clase: "bg-amber-50 text-amber-700 ring-amber-200" },
  omitido: { texto: "No se le envió", clase: "bg-slate-100 text-slate-600 ring-slate-200" },
  error: { texto: "Falló el envío", clase: "bg-rose-50 text-rose-700 ring-rose-200" },
};

function resumenGrupo(fs: FilaCorrida[]): string {
  const n = (e: FilaCorrida["estado"]) => fs.filter((f) => f.estado === e).length;
  const partes: string[] = [];
  if (n("enviado")) partes.push(`${n("enviado")} ${n("enviado") === 1 ? "enviado" : "enviados"}`);
  if (n("simulado")) partes.push(`se le habría enviado a ${n("simulado")}`);
  if (n("pendiente")) partes.push(`${n("pendiente")} en cola`);
  if (n("error") + n("enviando")) partes.push(`${n("error") + n("enviando")} con problema`);
  if (n("omitido")) partes.push(`${n("omitido")} sin enviar`);
  const total = fs.filter((f) => f.estado !== "omitido").reduce((s, x) => s + x.total, 0);
  return `${partes.join(" · ")} · ${fmtGs(total)}`;
}

/** Cartel de estado del envío, con el botón para pausarlo o reanudarlo. */
function EstadoEnvio({ config, hoy, editable, onCambio }: { config: Config; hoy: string; editable: boolean; onCambio: () => void }) {
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activo = config.envio_activo && !!config.activo_desde;
  const yaEnvia = activo && (config.activo_desde as string) <= hoy;

  const cambiar = async (valor: boolean) => {
    setOcupado(true);
    setError(null);
    try {
      const res = await fetchWithSupabaseSession("/api/cobranzas/recordatorios/envio", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ activo: valor }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
      if (!res.ok || !j?.success) throw new Error(j?.error ?? "No se pudo cambiar");
      setConfirmar(false);
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cambiar");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <>
      <div className={`flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 ${activo ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
        {activo ? <Send className="h-4 w-4 shrink-0 text-emerald-600" /> : <BellOff className="h-4 w-4 shrink-0 text-amber-600" />}
        <p className={`min-w-0 flex-1 text-sm ${activo ? "text-emerald-900" : "text-amber-800"}`}>
          {yaEnvia ? (
            <><b className="font-semibold">Envío activo.</b> Cada día que toca un aviso, a partir de las {config.hora_envio}, se les envía por WhatsApp a los clientes.</>
          ) : activo ? (
            <><b className="font-semibold">Envío programado: empieza el {fmtFecha(config.activo_desde)}.</b> Hasta ese día no se le envía nada a ningún cliente; el sistema solo anota a quién le habría escrito.</>
          ) : (
            <><b className="font-semibold">Envíos en pausa: no se le envía ningún mensaje a ningún cliente.</b> El sistema solo anota cada día a quién le habría escrito y qué.</>
          )}
        </p>
        {editable ? (
          activo ? (
            <button type="button" onClick={() => void cambiar(false)} disabled={ocupado}
              className="shrink-0 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 shadow-sm hover:bg-emerald-100 disabled:opacity-60">
              {ocupado ? "Pausando…" : "Pausar envíos"}
            </button>
          ) : (
            <button type="button" onClick={() => setConfirmar(true)} disabled={ocupado}
              className="shrink-0 rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-800 shadow-sm hover:bg-amber-100 disabled:opacity-60">
              Activar envíos
            </button>
          )
        ) : null}
      </div>
      {error ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p> : null}
      {confirmar ? (
        <CapaModal onClose={ocupado ? undefined : () => setConfirmar(false)}>
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="px-6 py-5">
              <h3 className="text-base font-semibold text-slate-900">¿Activar el envío a clientes?</h3>
              <p className="mt-2 text-sm text-slate-600">
                Desde {config.activo_desde && config.activo_desde > hoy ? `el ${fmtFecha(config.activo_desde)}` : "hoy"}, cada día que toque un aviso se les va a enviar un mensaje real de WhatsApp a los clientes, a partir de las {config.hora_envio}.
              </p>
              <p className="mt-2 text-sm text-slate-600">Podés pausarlo cuando quieras desde esta misma pantalla.</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">
              <button type="button" onClick={() => setConfirmar(false)} disabled={ocupado} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100">Cancelar</button>
              <button type="button" onClick={() => void cambiar(true)} disabled={ocupado} className="rounded-xl bg-[#4FAEB2] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#3F8E91] disabled:bg-slate-300">
                {ocupado ? "Activando…" : "Sí, activar envíos"}
              </button>
            </div>
          </div>
        </CapaModal>
      ) : null}
    </>
  );
}
/** Lo que el sistema envió o anotó cada día y un ensayo de cualquier fecha. */
function RegistroPrueba({ historial, hoy, hora, activo }: { historial: FilaCorrida[]; hoy: string; hora: string; activo: boolean }) {
  const [fecha, setFecha] = useState(hoy);
  const [ensayo, setEnsayo] = useState<{ fecha: string; tipos: TipoAviso[]; filas: FilaCorrida[] } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const probar = async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await fetchWithSupabaseSession("/api/cobranzas/recordatorios/corrida", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fecha }),
      });
      const j = (await res.json().catch(() => null)) as { success?: boolean; data?: { fecha: string; tipos: TipoAviso[]; filas: FilaCorrida[] }; error?: string } | null;
      if (!res.ok || !j?.success || !j.data) throw new Error(j?.error ?? "No se pudo calcular");
      setEnsayo(j.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo calcular");
    } finally {
      setCargando(false);
    }
  };

  return (
    <section className={`${TARJETA} overflow-hidden`}>
      <div className="border-b border-slate-100 px-6 py-4">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <ClipboardList className="h-4 w-4 text-[#4FAEB2]" /> Registro de avisos
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">{activo ? `Lo que el sistema envió o anotó cada día a partir de las ${hora}, cliente por cliente.` : `Lo que el sistema anotó cada día a partir de las ${hora}: a quién le habría escrito y qué. No se envió nada.`}</p>
      </div>
      <GruposCorrida filas={historial} vacio="Todavía no hay nada anotado. Se anota los días que toca algún aviso; el próximo es el de factura emitida." />

      <div className="border-t border-slate-200 bg-slate-50/60 px-6 py-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <FlaskConical className="h-4 w-4 text-[#4FAEB2]" /> Ensayar un día
        </p>
        <p className="mt-0.5 text-xs text-slate-500">Elegí una fecha y mirá qué avisos saldrían ese día con la deuda de hoy. No guarda ni envía nada.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={`${CAMPO} w-44`} />
          <button type="button" onClick={() => void probar()} disabled={cargando || !fecha}
            className="inline-flex items-center gap-2 rounded-xl border border-[#4FAEB2] bg-white px-4 py-2 text-sm font-semibold text-[#3F8E91] shadow-sm transition hover:bg-[#4FAEB2]/10 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400">
            {cargando ? "Calculando…" : "Ver qué saldría ese día"}
          </button>
        </div>
        {error ? <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p> : null}
        {ensayo ? (
          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <p className="border-b border-slate-100 px-6 py-2.5 text-xs text-slate-500">
              {fmtFecha(ensayo.fecha)}:{" "}
              {ensayo.tipos.length ? `tocan ${ensayo.tipos.map((t) => TITULO_AVISO[t]).join(", ")}.` : "ese día no toca ningún aviso."}
            </p>
            <GruposCorrida filas={ensayo.filas} vacio="Ese día no le correspondería ningún aviso a nadie." />
          </div>
        ) : null}
      </div>
    </section>
  );
}
