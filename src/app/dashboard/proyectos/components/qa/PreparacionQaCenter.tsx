"use client";

/**
 * Sección "Preparación QA Center" dentro de la pestaña QA del proyecto CRM.
 *
 * Deja al PM cargar los 4 datos obligatorios para que el bot de QA Center
 * pueda probar el ERP/Web:
 *   - URL del deploy
 *   - Repo de GitHub
 *   - Credenciales (email + password del usuario QA solo-lectura)
 *   - Tipo: ERP o Web
 *
 * Al guardar llama a POST /api/qa/projects/from-crm que crea (o actualiza)
 * la entrada en QA Center y la autoriza por 72h automáticamente.
 *
 * Es la precondición para mover la tarjeta a la columna QA del kanban:
 * si no está vinculado, el kanban bloquea el drag con un mensaje que
 * pide completar esta sección primero (Etapa 3 del plan).
 */

import { useEffect, useState } from "react";
import RepoSelector from "@/app/dashboard/qa-center/_ui/RepoSelector";

type Props = {
  projectId: string;
  projectName: string;
};

type QaProyectoVinculado = {
  id: string;
  slug: string;
  name: string;
  target_base_url: string;
  repo_url: string | null;
  tipo_proyecto?: "erp" | "web";
  estado_entrega?: "en_desarrollo" | "en_qa" | "entregado";
  autorizacion_qa_hasta?: string | null;
};

export default function PreparacionQaCenter({ projectId, projectName }: Props) {
  const [cargando, setCargando] = useState(true);
  const [vinculado, setVinculado] = useState<QaProyectoVinculado | null>(null);

  // Form
  const [url, setUrl] = useState("");
  const [repo, setRepo] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tipo, setTipo] = useState<"erp" | "web">("erp");

  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: "ok" | "err"; texto: string } | null>(null);

  // 1) Chequear si ya está vinculado
  useEffect(() => {
    let cancel = false;
    (async () => {
      setCargando(true);
      try {
        const res = await fetch(`/api/qa/projects/from-crm?source_project_id=${projectId}`, { cache: "no-store" });
        const body = await res.json().catch(() => ({}));
        if (cancel) return;
        if (res.ok && body.data) {
          setVinculado(body.data as QaProyectoVinculado);
          const v = body.data as QaProyectoVinculado;
          // Pre-poblar el form con los datos actuales
          setUrl(v.target_base_url ?? "");
          setRepo(v.repo_url ?? "");
          setTipo((v.tipo_proyecto ?? "erp") as "erp" | "web");
        }
      } catch { /* ignore */ }
      finally { if (!cancel) setCargando(false); }
    })();
    return () => { cancel = true; };
  }, [projectId]);

  const puedeGuardar = url.trim() && repo.trim() && email.trim() && password.trim() && !guardando;

  async function guardar(): Promise<void> {
    setGuardando(true); setMsg(null);
    try {
      const res = await fetch("/api/qa/projects/from-crm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source_project_id: projectId,
          name: projectName || "Proyecto desde CRM",
          repo_url: repo.trim(),
          target_base_url: url.trim(),
          tipo_proyecto: tipo,
          credenciales: { email: email.trim(), password },
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ tipo: "err", texto: body.error ?? `HTTP ${res.status}` });
        return;
      }
      const qaProject = body.data as QaProyectoVinculado;
      setVinculado(qaProject);
      setPassword(""); // borramos del state por seguridad; queda cifrado en DB

      // ETAPA 5 — Auto-ejecutar el primer sandbox. Es el cierre del flujo:
      // el user carga los datos → se crea en QA Center → se dispara el bot
      // sin que haya que apretar nada más. Si falla el encolado, no es
      // fatal: el proyecto queda vinculado y se puede correr manual después.
      let runNota = "";
      try {
        const runRes = await fetch(`/api/qa/interactuar-agente/${qaProject.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientRequestId: `from-crm-${Date.now()}` }),
        });
        const runBody = await runRes.json().catch(() => ({}));
        if (runRes.ok && runBody.run_id) {
          runNota = ` Sandbox encolado (run ${String(runBody.run_id).slice(0, 8)}).`;
        } else {
          runNota = " Sandbox no se pudo encolar: corrélo manual desde QA Center.";
        }
      } catch {
        runNota = " Sandbox no se pudo encolar: corrélo manual desde QA Center.";
      }

      setMsg({ tipo: "ok", texto: `Vinculado con QA Center. Autorizado por 72h.${runNota}` });
    } catch (e) {
      setMsg({ tipo: "err", texto: e instanceof Error ? e.message : "error de red" });
    } finally { setGuardando(false); }
  }

  if (cargando) {
    return (
      <div className="animate-pulse rounded-xl border border-slate-200 bg-white p-4">
        <div className="h-4 w-48 rounded bg-slate-200/70" />
        <div className="mt-2 h-3 w-96 rounded bg-slate-200/50" />
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-[#0B3A3D] to-[#285C62] px-4 py-3 text-white">
        <div className="flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" />
          </svg>
          <h3 className="text-sm font-semibold">Preparación QA Center</h3>
        </div>
        {vinculado ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-100 ring-1 ring-emerald-300/40">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            Vinculado
          </span>
        ) : (
          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-100 ring-1 ring-amber-300/40">
            Sin vincular
          </span>
        )}
      </div>

      <div className="p-4">
        <p className="mb-4 text-xs text-slate-600">
          Para mover este proyecto a la columna <strong>QA</strong> del kanban, el bot de QA Center necesita conocer dónde probar y con qué usuario. Cargá los 4 datos y el vínculo queda listo.
          {vinculado && (
            <> El proyecto ya está vinculado — podés editar los datos y volver a guardar para actualizar.</>
          )}
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="URL del deploy" obligatorio hint="Donde está publicado el ERP o web (staging, dev, no producción).">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://acaihouse.neura.com.py"
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              data-testid="prep-qa-url"
            />
          </Field>

          <Field label="Repositorio GitHub" obligatorio hint="Busca y elige el repo (owners autorizados por Neura).">
            <RepoSelector
              value={repo || null}
              onChange={(url) => setRepo(url ?? "")}
              testid="prep-qa-repo"
            />
          </Field>

          <Field label="Email QA" obligatorio hint="Usuario de SOLO lectura para que el bot haga login.">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="qa@cliente.com"
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              data-testid="prep-qa-email"
            />
          </Field>

          <Field label="Password QA" obligatorio hint="Se cifra en DB; no vuelve a mostrarse en texto plano.">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={vinculado ? "•••••••• (dejar vacío para no cambiar)" : "••••••••"}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-[#0EA5E9] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              data-testid="prep-qa-password"
            />
          </Field>

          <Field label="Tipo de proyecto" obligatorio hint="ERP = menú con <a href>. Web = SPA con tabs/botones (Alpino, admin paneles).">
            <div className="grid grid-cols-2 gap-2" data-testid="prep-qa-tipo">
              <label className={`flex cursor-pointer items-center justify-center gap-1.5 rounded border px-2 py-1.5 text-xs font-medium ${tipo === "erp" ? "border-sky-500 bg-sky-50 text-sky-700" : "border-slate-300 bg-white text-slate-600"}`}>
                <input type="radio" name="prep-tipo" value="erp" checked={tipo === "erp"} onChange={() => setTipo("erp")} className="accent-sky-600" />
                ERP
              </label>
              <label className={`flex cursor-pointer items-center justify-center gap-1.5 rounded border px-2 py-1.5 text-xs font-medium ${tipo === "web" ? "border-violet-500 bg-violet-50 text-violet-700" : "border-slate-300 bg-white text-slate-600"}`}>
                <input type="radio" name="prep-tipo" value="web" checked={tipo === "web"} onChange={() => setTipo("web")} className="accent-violet-600" />
                Web
              </label>
            </div>
          </Field>
        </div>

        {msg && (
          <div className={`mt-3 rounded-md border px-3 py-2 text-xs ${msg.tipo === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`} data-testid="prep-qa-msg">
            {msg.texto}
          </div>
        )}

        <div className="mt-4 flex items-center justify-between gap-2">
          {vinculado ? (
            <a
              href={`/dashboard/qa-center#proyecto-${vinculado.id}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
              </svg>
              Abrir en QA Center
            </a>
          ) : <span />}

          <button
            onClick={guardar}
            disabled={!puedeGuardar}
            data-testid="prep-qa-guardar"
            className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {guardando ? "Guardando…" : vinculado ? "Actualizar datos QA" : "Guardar y vincular a QA Center"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, obligatorio, hint, children }: { label: string; obligatorio?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-700">
        {label}
        {obligatorio && <span className="text-rose-600">*</span>}
      </span>
      {children}
      {hint && <span className="mt-0.5 block text-[10px] text-slate-500">{hint}</span>}
    </label>
  );
}
