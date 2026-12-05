"use client";

/**
 * Archivos del chat, como en WhatsApp: fotos y videos, documentos y audios enviados y
 * recibidos en la conversación abierta, con buscador y filtro enviados / recibidos.
 *
 * Sale de los mensajes ya cargados del chat (los últimos 1000, los mismos que se ven en la
 * conversación): no pide nada nuevo al servidor. Los adjuntos se abren y descargan con las
 * mismas funciones que usa la burbuja del mensaje (se reciben por props).
 */
import { useMemo, useState } from "react";
import { Download, FileText, Image as ImageIcon, MessageSquareText, Mic, Play, Search, X } from "lucide-react";

export type MensajeArchivo = {
  id: string;
  from_me: boolean;
  message_type: string;
  content: string | null;
  created_at: string;
};

type Pestana = "fotos" | "documentos" | "audios";
type Quien = "todos" | "enviados" | "recibidos";

type Item = {
  m: MensajeArchivo;
  url: string | null;
  nombre: string;
  pie: string | null;
  esVideo: boolean;
};

const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const TZ = "America/Asuncion";
const mesDe = (iso: string) => {
  const t = new Date(iso).toLocaleDateString("es-PY", { month: "long", year: "numeric", timeZone: TZ });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const fechaCorta = (iso: string) =>
  new Date(iso).toLocaleString("es-PY", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: TZ });

/** Agrupa por mes, del más nuevo al más viejo (como la galería de WhatsApp). */
function porMes(items: Item[]): [string, Item[]][] {
  const grupos = new Map<string, Item[]>();
  for (const it of items) {
    const k = mesDe(it.m.created_at);
    grupos.set(k, [...(grupos.get(k) ?? []), it]);
  }
  return [...grupos.entries()];
}

export default function PanelArchivosChat({
  mensajes,
  urlDe,
  nombreDe,
  pieDe,
  esImagen,
  alCerrar,
  alVerImagen,
  alDescargar,
  alIrAlMensaje,
}: {
  mensajes: MensajeArchivo[];
  urlDe: (m: MensajeArchivo) => string | null;
  nombreDe: (m: MensajeArchivo) => string;
  pieDe: (m: MensajeArchivo) => string | null;
  /** Documento que en realidad es una imagen (va con las fotos). */
  esImagen: (m: MensajeArchivo) => boolean;
  alCerrar: () => void;
  alVerImagen: (url: string, nombre: string) => void;
  alDescargar: (url: string, nombre: string) => void;
  alIrAlMensaje: (id: string) => void;
}) {
  const [pestana, setPestana] = useState<Pestana>("fotos");
  const [quien, setQuien] = useState<Quien>("todos");
  const [busca, setBusca] = useState("");

  const grupos = useMemo(() => {
    const fotos: Item[] = [];
    const documentos: Item[] = [];
    const audios: Item[] = [];
    for (const m of mensajes) {
      const t = m.message_type;
      if (t !== "image" && t !== "sticker" && t !== "video" && t !== "document" && t !== "audio") continue;
      const it: Item = { m, url: urlDe(m), nombre: nombreDe(m), pie: pieDe(m), esVideo: t === "video" };
      if (t === "audio") audios.push(it);
      else if (t === "image" || t === "sticker" || t === "video" || (t === "document" && esImagen(m))) fotos.push(it);
      else documentos.push(it);
    }
    const nuevoPrimero = (a: Item, b: Item) => b.m.created_at.localeCompare(a.m.created_at);
    return { fotos: fotos.sort(nuevoPrimero), documentos: documentos.sort(nuevoPrimero), audios: audios.sort(nuevoPrimero) };
  }, [mensajes, urlDe, nombreDe, pieDe, esImagen]);

  const q = sinTildes(busca.trim());
  const filtrar = (lista: Item[]) =>
    lista.filter((it) => {
      if (quien === "enviados" && !it.m.from_me) return false;
      if (quien === "recibidos" && it.m.from_me) return false;
      if (q && !sinTildes(`${it.nombre} ${it.pie ?? ""}`).includes(q)) return false;
      return true;
    });
  const visibles = filtrar(grupos[pestana]);

  const PESTANAS: { id: Pestana; label: string; icon: typeof ImageIcon }[] = [
    { id: "fotos", label: "Fotos", icon: ImageIcon },
    { id: "documentos", label: "Documentos", icon: FileText },
    { id: "audios", label: "Audios", icon: Mic },
  ];

  const quienEtiqueta = (m: MensajeArchivo) => (m.from_me ? "Enviado" : "Recibido");

  return (
    <aside className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[420px] flex-col border-l border-slate-200 bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <div>
          <p className="text-[14px] font-semibold text-slate-900">Archivos del chat</p>
          <p className="text-[11px] text-slate-500">Enviados y recibidos en esta conversación</p>
        </div>
        <button type="button" onClick={alCerrar} aria-label="Cerrar archivos" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-2.5 border-b border-slate-100 px-4 py-3">
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
          {PESTANAS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={pestana === id}
              onClick={() => setPestana(id)}
              className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11.5px] font-semibold transition ${
                pestana === id ? "bg-white text-[#2F6E71] shadow-sm" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
              <span className="text-[10.5px] font-medium text-slate-400">{grupos[id].length}</span>
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={pestana === "documentos" ? "Buscar documento por nombre…" : "Buscar por nombre o texto…"}
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-[12.5px] outline-none focus:border-[#4FAEB2] focus:ring-2 focus:ring-[#4FAEB2]/20"
          />
        </div>
        <div className="flex gap-1.5">
          {(["todos", "enviados", "recibidos"] as Quien[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setQuien(k)}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize transition ${
                quien === k ? "border-[#4FAEB2] bg-[#4FAEB2]/10 text-[#2F6E71]" : "border-slate-200 text-slate-500 hover:border-slate-300"
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {visibles.length === 0 ? (
          <p className="py-10 text-center text-[12.5px] text-slate-400">
            {grupos[pestana].length === 0
              ? pestana === "fotos"
                ? "No hay fotos ni videos en este chat."
                : pestana === "documentos"
                  ? "No hay documentos en este chat."
                  : "No hay audios en este chat."
              : "Nada coincide con la búsqueda."}
          </p>
        ) : (
          porMes(visibles).map(([mes, items]) => (
            <div key={mes} className="mb-4">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{mes}</p>
              {pestana === "fotos" ? (
                <div className="grid grid-cols-3 gap-1.5">
                  {items.map((it) => (
                    <button
                      key={it.m.id}
                      type="button"
                      title={`${quienEtiqueta(it.m)} · ${fechaCorta(it.m.created_at)}`}
                      onClick={() => {
                        if (!it.url) return alIrAlMensaje(it.m.id);
                        if (it.esVideo) alDescargar(it.url, it.nombre);
                        else alVerImagen(it.url, it.nombre);
                      }}
                      className="group relative aspect-square overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                    >
                      {it.url && !it.esVideo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={it.url} alt={it.nombre} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />
                      ) : (
                        <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-500">
                          {it.esVideo ? <Play className="h-6 w-6" /> : <ImageIcon className="h-6 w-6" />}
                          <span className="text-[10px]">{it.esVideo ? "Video" : "Sin vista"}</span>
                        </span>
                      )}
                      <span
                        className={`absolute bottom-1 left-1 rounded px-1 text-[9.5px] font-semibold ${
                          it.m.from_me ? "bg-[#4FAEB2] text-white" : "bg-white/90 text-slate-700"
                        }`}
                      >
                        {it.m.from_me ? "Enviado" : "Recibido"}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {items.map((it) => (
                    <li key={it.m.id} className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                      <div className="flex items-start gap-2.5">
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            pestana === "audios" ? "bg-violet-50 text-violet-600" : "bg-sky-50 text-sky-600"
                          }`}
                        >
                          {pestana === "audios" ? <Mic className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[12.5px] font-medium text-slate-800" title={it.nombre}>
                            {pestana === "audios" ? "Audio" : it.nombre}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            <span className={it.m.from_me ? "text-[#2F6E71]" : ""}>{quienEtiqueta(it.m)}</span> · {fechaCorta(it.m.created_at)}
                          </p>
                          {pestana === "audios" && it.url ? (
                            <audio controls preload="none" src={it.url} className="mt-1.5 h-8 w-full" />
                          ) : null}
                          {it.pie && pestana === "documentos" ? <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">{it.pie}</p> : null}
                        </div>
                      </div>
                      <div className="mt-1.5 flex justify-end gap-3 text-[11px] font-semibold">
                        <button type="button" onClick={() => alIrAlMensaje(it.m.id)} className="inline-flex items-center gap-1 text-slate-500 hover:text-[#2F6E71]">
                          <MessageSquareText className="h-3 w-3" /> Ver en el chat
                        </button>
                        {it.url ? (
                          <button type="button" onClick={() => alDescargar(it.url!, it.nombre)} className="inline-flex items-center gap-1 text-[#2F6E71] hover:underline">
                            <Download className="h-3 w-3" /> Descargar
                          </button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
