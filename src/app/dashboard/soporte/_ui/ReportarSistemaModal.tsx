"use client";

/**
 * "Reportar del sistema": ticket sobre nuestro propio sistema (no de un cliente).
 * Se elige la parte, se describe y se adjunta captura o video (también pegando con Ctrl+V).
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppWindow, Bot, Globe, MessageCircle, MessagesSquare, MoreHorizontal, Paperclip, Receipt, Smartphone, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { apiSoporte, subirArchivos } from "./api";
import { claseBoton, claseEtiqueta, claseInput } from "./ui";

const PARTES: { id: string; icono: LucideIcon }[] = [
  { id: "ERP web", icono: AppWindow },
  { id: "Facturación", icono: Receipt },
  { id: "Conversaciones (WhatsApp)", icono: MessagesSquare },
  { id: "Chat interno", icono: MessageCircle },
  { id: "App móvil", icono: Smartphone },
  { id: "Neurita", icono: Bot },
  { id: "Webs de clientes", icono: Globe },
  { id: "Otro", icono: MoreHorizontal },
];

const MAX_MB = 50;

export default function ReportarSistemaModal({ alCerrar }: { alCerrar: () => void }) {
  const router = useRouter();
  const [parte, setParte] = useState<string | null>(null);
  const [descripcion, setDescripcion] = useState("");
  const [archivos, setArchivos] = useState<File[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const sumar = (lista: File[]) => {
    const grandes = lista.filter((f) => f.size > MAX_MB * 1024 * 1024);
    if (grandes.length) setError(`"${grandes[0].name}" pesa más de ${MAX_MB} MB.`);
    setArchivos((prev) => [...prev, ...lista.filter((f) => f.size <= MAX_MB * 1024 * 1024)]);
  };

  // Pegar una captura con Ctrl+V en cualquier parte del formulario.
  useEffect(() => {
    const alPegar = (e: ClipboardEvent) => {
      const fs = Array.from(e.clipboardData?.files ?? []);
      if (fs.length) {
        e.preventDefault();
        sumar(fs.map((f, i) => (f.name === "image.png" ? new File([f], `captura-${Date.now()}-${i}.png`, { type: f.type }) : f)));
      }
    };
    window.addEventListener("paste", alPegar);
    return () => window.removeEventListener("paste", alPegar);
  }, []);

  async function enviar() {
    if (!parte) return setError("Elegí qué parte del sistema es.");
    if (descripcion.trim().length < 5) return setError("Contá qué pasa.");
    setEnviando(true);
    setError(null);
    try {
      const r = await apiSoporte<{ ticket: { id: string; numero: number } }>("/api/soporte/tickets/sistema", {
        method: "POST",
        json: { parte, descripcion, navegador: navigator.userAgent },
      });
      if (archivos.length) {
        const s = await subirArchivos(r.ticket.id, archivos);
        if (s.errores.length) alert(`El ticket se creó, pero no se pudieron subir: ${s.errores.join(", ")}. Podés subirlos desde el ticket.`);
      }
      router.push(`/dashboard/soporte/tickets/${r.ticket.id}`);
    } catch (e) {
      setError((e as Error).message);
      setEnviando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/40 p-4" onClick={enviando ? undefined : alCerrar}>
      <div className="w-full max-w-xl overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="text-[15px] font-bold text-slate-900">Reportar del sistema</h3>
            <p className="text-[12px] text-slate-500">Algo de nuestro sistema que no anda o que hay que cambiar.</p>
          </div>
          <button type="button" onClick={alCerrar} disabled={enviando} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Cerrar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div>
            <p className={claseEtiqueta}>¿Qué parte es?</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup">
              {PARTES.map(({ id, icono: Icono }) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={parte === id}
                  onClick={() => setParte(id)}
                  className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-center text-[12px] font-semibold transition ${
                    parte === id ? "border-[#4FAEB2] bg-[#4FAEB2]/10 text-[#2F6E71]" : "border-slate-200 text-slate-600 hover:border-slate-300"
                  }`}
                >
                  <Icono className="h-5 w-5" />
                  {id}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className={claseEtiqueta} htmlFor="sistema-desc">Descripción</label>
            <textarea
              id="sistema-desc"
              rows={4}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Qué pasa, dónde y desde cuándo…"
              className={`${claseInput} resize-y`}
            />
          </div>

          <div>
            <p className={claseEtiqueta}>Captura o video</p>
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); sumar(Array.from(e.dataTransfer.files)); }}
              className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center"
            >
              <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#2F6E71] hover:underline">
                <Paperclip className="h-4 w-4" /> Elegir archivos
              </button>
              <p className="mt-1 text-[11.5px] text-slate-500">o arrastralos acá, o pegá una captura con Ctrl+V · hasta {MAX_MB} MB c/u</p>
              <input ref={fileRef} type="file" multiple accept="image/*,video/*,.pdf,.txt,.log" className="hidden" onChange={(e) => { sumar(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
            </div>
            {archivos.length ? (
              <ul className="mt-2 space-y-1">
                {archivos.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-[12px] text-slate-700">
                    <span className="truncate">{f.name}</span>
                    <button type="button" onClick={() => setArchivos((p) => p.filter((_, j) => j !== i))} className="ml-2 text-slate-400 hover:text-rose-600" aria-label={`Quitar ${f.name}`}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-700">{error}</p> : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <button type="button" onClick={alCerrar} disabled={enviando} className={claseBoton("secundario")}>Cancelar</button>
          <button type="button" onClick={() => void enviar()} disabled={enviando} className={claseBoton("primario")}>
            {enviando ? "Creando…" : "Crear ticket"}
          </button>
        </div>
      </div>
    </div>
  );
}
