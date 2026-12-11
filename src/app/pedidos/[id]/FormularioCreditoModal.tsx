"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api/fetch-with-supabase-session";
import {
  CREDITO_PDFS_ESPERADOS,
  type CreditoAdjunto,
  type CreditoDatos,
  type CreditoReferencia,
} from "@/lib/pedidos/credito-datos";

const INPUT =
  "w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/40 disabled:bg-slate-50 disabled:text-slate-500";

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="text-sm block">
      <div className="text-slate-600 mb-1">{label}</div>
      {children}
    </label>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <div className="mb-2 flex items-center gap-2">
        <span className="h-4 w-1 rounded-full bg-[#4FAEB2]" aria-hidden />
        <h3 className="text-sm font-semibold text-slate-800">{titulo}</h3>
      </div>
      {children}
    </div>
  );
}

function refVacia(): CreditoReferencia {
  return { nombre: "", telefono: "", vinculo: "" };
}

export default function FormularioCreditoModal({
  pedidoId,
  clienteId,
  initial,
  readOnly,
  onClose,
  onSaved,
}: {
  pedidoId: string;
  clienteId: string | null;
  initial: CreditoDatos | null;
  readOnly: boolean;
  onClose: () => void;
  onSaved: (d: CreditoDatos) => void;
}) {
  const [personales, setPersonales] = useState({
    ci: initial?.personales?.ci ?? "",
    nombres: initial?.personales?.nombres ?? "",
    estado_civil: initial?.personales?.estado_civil ?? "",
    fecha_nacimiento: initial?.personales?.fecha_nacimiento ?? "",
    direccion: initial?.personales?.direccion ?? "",
    barrio: initial?.personales?.barrio ?? "",
    ciudad: initial?.personales?.ciudad ?? "",
    celular: initial?.personales?.celular ?? "",
  });
  const [laboral, setLaboral] = useState({
    nombre_empresa: initial?.laboral?.nombre_empresa ?? "",
    cargo: initial?.laboral?.cargo ?? "",
    direccion: initial?.laboral?.direccion ?? "",
    ciudad: initial?.laboral?.ciudad ?? "",
    barrio: initial?.laboral?.barrio ?? "",
    telefono: initial?.laboral?.telefono ?? "",
    salario: initial?.laboral?.salario ?? "",
  });
  const refsIniciales = (initial?.referencias_personales ?? []).slice(0, 3);
  while (refsIniciales.length < 3) refsIniciales.push(refVacia());
  const [refs, setRefs] = useState<CreditoReferencia[]>(refsIniciales);
  const [adjuntos, setAdjuntos] = useState<CreditoAdjunto[]>(initial?.iva_pdfs ?? []);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const cargarUrls = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/pedidos/${pedidoId}/credito/adjuntos`);
      const j = (await res.json()) as { success?: boolean; data?: { urls?: Record<string, string> } };
      setUrls(j.data?.urls ?? {});
    } catch {
      /* noop */
    }
  }, [pedidoId]);

  useEffect(() => {
    void cargarUrls();
  }, [cargarUrls]);

  // Autofill desde el cliente seleccionado (solo campos vacíos; no pisa lo que ya cargó el usuario)
  useEffect(() => {
    if (!clienteId || readOnly) return;
    let cancelado = false;
    (async () => {
      try {
        const res = await apiFetch(`/api/clientes/${clienteId}`);
        if (!res.ok) return;
        const j = (await res.json()) as { success?: boolean; data?: { cliente?: Record<string, unknown> } };
        const cli = j?.data?.cliente;
        if (!cli || cancelado) return;
        const str = (k: string) => (typeof cli[k] === "string" ? (cli[k] as string).trim() : "");
        setPersonales((p) => ({
          ...p,
          ci: p.ci || str("documento") || str("ruc") || "",
          nombres:
            p.nombres ||
            str("nombre_contacto") ||
            str("nombre") ||
            str("razon_social") ||
            "",
          celular: p.celular || str("telefono") || str("telefono_secundario") || "",
          direccion: p.direccion || str("direccion") || "",
          ciudad: p.ciudad || str("ciudad") || "",
        }));
      } catch {
        /* silencioso: prefill es best-effort */
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [clienteId, readOnly]);

  const updRef = (idx: number, patch: Partial<CreditoReferencia>) => {
    setRefs((arr) => arr.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const subirUno = async (file: File): Promise<CreditoAdjunto | null> => {
    const fd = new FormData();
    fd.append("file", file);
    const res = await apiFetch(`/api/pedidos/${pedidoId}/credito/adjuntos`, {
      method: "POST",
      body: fd,
    });
    const j = (await res.json()) as {
      success?: boolean;
      error?: string;
      data?: { adjunto?: CreditoAdjunto };
    };
    if (!res.ok || !j.success) throw new Error(j.error ?? `HTTP ${res.status}`);
    return j.data?.adjunto ?? null;
  };

  const subir = async (files: FileList | File[]) => {
    const lista = Array.from(files);
    if (lista.length === 0) return;
    setUploading(true);
    setErr(null);
    try {
      const restante = CREDITO_PDFS_ESPERADOS - adjuntos.length;
      if (restante <= 0) throw new Error(`Ya cargaste los ${CREDITO_PDFS_ESPERADOS} PDFs.`);
      const aSubir = lista.slice(0, restante);
      const nuevos: CreditoAdjunto[] = [];
      let errorParcial: string | null = null;
      for (const f of aSubir) {
        try {
          const a = await subirUno(f);
          if (a) nuevos.push(a);
        } catch (e) {
          errorParcial = (e as Error).message;
        }
      }
      if (nuevos.length) {
        setAdjuntos((arr) => [...arr, ...nuevos]);
        await cargarUrls();
      }
      if (errorParcial) setErr(errorParcial);
      if (lista.length > aSubir.length) {
        setErr(`Se cargaron ${aSubir.length} archivos (máximo ${CREDITO_PDFS_ESPERADOS}).`);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const borrarAdjunto = async (path: string) => {
    if (!confirm("¿Eliminar este PDF?")) return;
    try {
      const res = await apiFetch(`/api/pedidos/${pedidoId}/credito/adjuntos?path=${encodeURIComponent(path)}`, {
        method: "DELETE",
      });
      const j = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !j.success) throw new Error(j.error ?? `HTTP ${res.status}`);
      setAdjuntos((arr) => arr.filter((a) => a.path !== path));
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const guardar = async () => {
    setSaving(true);
    setErr(null);
    setOk(null);
    try {
      const payload: CreditoDatos = {
        personales,
        laboral,
        referencias_personales: refs.filter((r) => r.nombre || r.telefono || r.vinculo),
        iva_pdfs: adjuntos,
        completado_at: new Date().toISOString(),
      };
      const res = await apiFetch(`/api/pedidos/${pedidoId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ credito_datos: payload }),
      });
      const j = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !j.success) throw new Error(j.error ?? `HTTP ${res.status}`);
      setOk("Formulario guardado.");
      onSaved(payload);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl my-8">
        <div className="sticky top-0 bg-white border-b border-slate-100 px-5 py-3 rounded-t-xl flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-800">Solicitud de crédito</h2>
            <p className="text-xs text-slate-500">Completá los datos del cliente y adjuntá las 6 últimas declaraciones de IVA (PDF).</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl leading-none" aria-label="Cerrar">×</button>
        </div>

        <div className="px-5 py-4">
          {err ? <div className="mb-3 rounded-lg border border-red-200 bg-red-50 text-red-700 p-2 text-sm">{err}</div> : null}
          {ok ? <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 p-2 text-sm">{ok}</div> : null}

          <Seccion titulo="Datos personales">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <Campo label="CI *"><input className={INPUT} value={personales.ci} onChange={(e) => setPersonales({ ...personales, ci: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Nombres *"><input className={INPUT} value={personales.nombres} onChange={(e) => setPersonales({ ...personales, nombres: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Estado civil">
                <select className={INPUT} value={personales.estado_civil} onChange={(e) => setPersonales({ ...personales, estado_civil: e.target.value })} disabled={readOnly}>
                  <option value="">—</option>
                  <option value="soltero">Soltero/a</option>
                  <option value="casado">Casado/a</option>
                  <option value="union_libre">Unión libre</option>
                  <option value="divorciado">Divorciado/a</option>
                  <option value="viudo">Viudo/a</option>
                </select>
              </Campo>
              <Campo label="Fecha de nacimiento"><input type="date" className={INPUT} value={personales.fecha_nacimiento} onChange={(e) => setPersonales({ ...personales, fecha_nacimiento: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Celular *"><input className={INPUT} value={personales.celular} onChange={(e) => setPersonales({ ...personales, celular: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Dirección particular"><input className={INPUT} value={personales.direccion} onChange={(e) => setPersonales({ ...personales, direccion: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Barrio"><input className={INPUT} value={personales.barrio} onChange={(e) => setPersonales({ ...personales, barrio: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Ciudad"><input className={INPUT} value={personales.ciudad} onChange={(e) => setPersonales({ ...personales, ciudad: e.target.value })} disabled={readOnly} /></Campo>
            </div>
          </Seccion>

          <Seccion titulo="Datos laborales">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <Campo label="Nombre de la empresa"><input className={INPUT} value={laboral.nombre_empresa} onChange={(e) => setLaboral({ ...laboral, nombre_empresa: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Cargo"><input className={INPUT} value={laboral.cargo} onChange={(e) => setLaboral({ ...laboral, cargo: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Salario"><input className={INPUT} value={laboral.salario} onChange={(e) => setLaboral({ ...laboral, salario: e.target.value })} disabled={readOnly} placeholder="Gs. 3.000.000" /></Campo>
              <Campo label="Dirección laboral"><input className={INPUT} value={laboral.direccion} onChange={(e) => setLaboral({ ...laboral, direccion: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Barrio"><input className={INPUT} value={laboral.barrio} onChange={(e) => setLaboral({ ...laboral, barrio: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Ciudad"><input className={INPUT} value={laboral.ciudad} onChange={(e) => setLaboral({ ...laboral, ciudad: e.target.value })} disabled={readOnly} /></Campo>
              <Campo label="Teléfono laboral"><input className={INPUT} value={laboral.telefono} onChange={(e) => setLaboral({ ...laboral, telefono: e.target.value })} disabled={readOnly} /></Campo>
            </div>
          </Seccion>

          <Seccion titulo="Referencias personales (3)">
            <div className="space-y-2">
              {refs.map((r, i) => (
                <div key={i} className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-lg border border-slate-100 p-2">
                  <input placeholder={`Nombre ${i + 1}`} className={INPUT} value={r.nombre} onChange={(e) => updRef(i, { nombre: e.target.value })} disabled={readOnly} />
                  <input placeholder="Teléfono" className={INPUT} value={r.telefono} onChange={(e) => updRef(i, { telefono: e.target.value })} disabled={readOnly} />
                  <input placeholder="Vínculo (ej. hermano, amigo)" className={INPUT} value={r.vinculo} onChange={(e) => updRef(i, { vinculo: e.target.value })} disabled={readOnly} />
                </div>
              ))}
            </div>
          </Seccion>

          <Seccion titulo={`Declaraciones de IVA (${adjuntos.length}/${CREDITO_PDFS_ESPERADOS} PDFs)`}>
            <div className="space-y-2">
              {adjuntos.map((a) => (
                <div key={a.path} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1 truncate">
                    <span className="inline-flex items-center justify-center h-5 w-5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold mr-2 align-middle">PDF</span>
                    {urls[a.path] ? (
                      <a href={urls[a.path]} target="_blank" rel="noreferrer" className="text-[#4FAEB2] hover:underline">{a.nombre}</a>
                    ) : (
                      <span className="text-slate-700">{a.nombre}</span>
                    )}
                    <span className="ml-2 text-xs text-slate-400">{Math.round(a.size_bytes / 1024)} KB</span>
                  </div>
                  {!readOnly ? (
                    <button type="button" onClick={() => void borrarAdjunto(a.path)} className="text-xs text-red-500 hover:text-red-700 ml-2">Eliminar</button>
                  ) : null}
                </div>
              ))}
              {!readOnly && adjuntos.length < CREDITO_PDFS_ESPERADOS ? (
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInput}
                    type="file"
                    accept="application/pdf,.pdf"
                    multiple
                    disabled={uploading}
                    onChange={(e) => {
                      const fs = e.target.files;
                      if (fs && fs.length > 0) void subir(fs);
                    }}
                    className="text-xs file:mr-2 file:rounded-md file:border file:border-slate-200 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-50"
                  />
                  {uploading ? <span className="text-xs text-slate-500">Subiendo…</span> : null}
                </div>
              ) : null}
              {adjuntos.length < CREDITO_PDFS_ESPERADOS ? (
                <p className="text-xs text-amber-700">Faltan {CREDITO_PDFS_ESPERADOS - adjuntos.length} PDFs de las últimas 6 declaraciones.</p>
              ) : (
                <p className="text-xs text-emerald-700">Las 6 declaraciones están cargadas.</p>
              )}
            </div>
          </Seccion>
        </div>

        <div className="sticky bottom-0 bg-white border-t border-slate-100 px-5 py-3 rounded-b-xl flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm hover:bg-slate-50">
            {readOnly ? "Cerrar" : "Cancelar"}
          </button>
          {!readOnly ? (
            <button onClick={() => void guardar()} disabled={saving} className="rounded-lg bg-[#4FAEB2] text-white px-5 py-2 text-sm font-medium hover:bg-[#3f9699] disabled:opacity-50">
              {saving ? "Guardando…" : "Guardar formulario"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
