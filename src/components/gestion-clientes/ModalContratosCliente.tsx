"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileSignature, FileText, Loader2, Upload, X } from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import { CapaModal, ALTO_MAX_MODAL } from "@/erp2/components/CapaModal";

type Contrato = {
  id: string;
  titulo: string;
  archivo_nombre: string;
  archivo_mime: string | null;
  archivo_bytes: number | null;
  subido_por: string | null;
  created_at: string;
};

const ACEPTA = ".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp";
const MAX_MB = 20;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithSupabaseSession(url, { cache: "no-store", ...init });
  const j = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: string } | null;
  if (!res.ok || !j?.success) throw new Error(j?.error || `Error ${res.status}`);
  return j.data as T;
}

function peso(b: number | null): string {
  if (!b) return "";
  return b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}
function fecha(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
  } catch { return iso.slice(0, 10); }
}

/**
 * Contratos del cliente: se cargan (PDF, Word o foto) y quedan guardados para
 * descargarlos cuando haga falta. Cada uno muestra quién lo subió y cuándo.
 */
export function ModalContratosCliente({
  clienteId,
  clienteNombre,
  onClose,
}: {
  clienteId: string;
  clienteNombre: string;
  onClose: () => void;
}) {
  const [lista, setLista] = useState<Contrato[] | null>(null);
  const [titulo, setTitulo] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [bajando, setBajando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const url = `/api/clientes/${clienteId}/contratos`;
  const cargar = useCallback(async () => {
    try { setLista(await api<Contrato[]>(url)); }
    catch (e) { setLista([]); setError(e instanceof Error ? e.message : "No se pudieron cargar los contratos"); }
  }, [url]);
  useEffect(() => { void cargar(); }, [cargar]);

  function elegir(f: File | undefined) {
    setError(null);
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) { setError(`El archivo supera ${MAX_MB} MB.`); return; }
    setArchivo(f);
    if (!titulo.trim()) setTitulo(f.name.replace(/\.[^.]+$/, ""));
  }
  async function subir() {
    if (!archivo || subiendo) return;
    setSubiendo(true); setError(null);
    try {
      const fd = new FormData();
      fd.append("file", archivo);
      fd.append("titulo", titulo.trim());
      const nuevo = await api<Contrato>(url, { method: "POST", body: fd });
      setLista((l) => [nuevo, ...(l ?? [])]);
      setArchivo(null); setTitulo("");
      if (input.current) input.current.value = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir el contrato");
    } finally { setSubiendo(false); }
  }
  async function descargar(c: Contrato) {
    if (bajando) return;
    setBajando(c.id); setError(null);
    try {
      const r = await api<{ url: string }>(`${url}/${c.id}`);
      const a = document.createElement("a");
      a.href = r.url; a.download = c.archivo_nombre; a.rel = "noopener";
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo descargar el contrato");
    } finally { setBajando(null); }
  }

  return (
    <CapaModal onClose={subiendo ? undefined : onClose} z="z-[120]">
      <div role="dialog" aria-modal="true" aria-labelledby="contratos-cliente-titulo"
        className={`flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ring-1 ring-[#4FAEB2]/15 ${ALTO_MAX_MODAL}`}>
        <div className="flex shrink-0 items-start gap-3 border-b border-slate-100 bg-gradient-to-r from-[#4FAEB2]/12 via-[#4FAEB2]/5 to-transparent px-5 py-4">
          <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#4FAEB2]/15 text-[#2F6E71]">
            <FileSignature className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="contratos-cliente-titulo" className="text-[16px] font-semibold text-slate-900">Contratos del cliente</h2>
            <p className="truncate text-[12.5px] text-slate-500">{clienteNombre} · subí los contratos y descargalos cuando los necesites</p>
          </div>
          <button type="button" onClick={onClose} disabled={subiendo} aria-label="Cerrar" className="rounded-lg p-1.5 text-slate-400 hover:bg-white/70 hover:text-slate-700 disabled:opacity-50">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Subir */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Subir un contrato</p>
            <input ref={input} type="file" accept={ACEPTA} className="hidden" onChange={(e) => elegir(e.target.files?.[0])} />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" disabled={subiendo} onClick={() => input.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60">
                <FileText className="h-4 w-4 text-slate-400" aria-hidden /> {archivo ? "Cambiar archivo" : "Elegir archivo"}
              </button>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-slate-500" title={archivo?.name}>
                {archivo ? `${archivo.name} · ${peso(archivo.size)}` : `PDF, Word o foto, hasta ${MAX_MB} MB.`}
              </span>
            </div>
            {archivo ? (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="min-w-[200px] flex-1">
                  <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Nombre del contrato</span>
                  <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={150} placeholder="Ej: Contrato de servicio 2026"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20" />
                </label>
                <button type="button" disabled={subiendo} onClick={() => void subir()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#4FAEB2] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#3F8E91] disabled:opacity-60">
                  {subiendo ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
                  {subiendo ? "Subiendo…" : "Subir contrato"}
                </button>
              </div>
            ) : null}
          </div>

          {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}

          {/* Lista */}
          {lista == null ? (
            <p className="flex items-center gap-2 py-6 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Cargando…</p>
          ) : lista.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
              Este cliente todavía no tiene contratos cargados.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {lista.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-3.5 py-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500"><FileText className="h-4 w-4" aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-semibold text-slate-800" title={c.titulo}>{c.titulo}</p>
                    <p className="truncate text-[12px] text-slate-500" title={c.archivo_nombre}>
                      {c.archivo_nombre}{c.archivo_bytes ? ` · ${peso(c.archivo_bytes)}` : ""}
                    </p>
                    <p className="text-[12px] text-slate-400">Subido{c.subido_por ? ` por ${c.subido_por}` : ""} · {fecha(c.created_at)}</p>
                  </div>
                  <button type="button" disabled={bajando === c.id} onClick={() => void descargar(c)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#4FAEB2]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#3F8E91] transition hover:bg-[#4FAEB2]/10 disabled:opacity-60">
                    {bajando === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
                    Descargar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex shrink-0 justify-end border-t border-slate-100 px-5 py-3">
          <button type="button" onClick={onClose} disabled={subiendo} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50">Cerrar</button>
        </div>
      </div>
    </CapaModal>
  );
}