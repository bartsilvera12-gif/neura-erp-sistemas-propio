"use client";

/**
 * Link que aparece en las tarjetas del kanban de Proyectos que están en
 * la columna QA. Al clickear hace un GET al endpoint `from-crm` para
 * resolver qué proyecto del QA Center está vinculado, y redirige al
 * detalle. Si no hay vínculo (caso raro: la tarjeta ya estaba en QA
 * antes del bloqueo de Etapa 3), lleva a la pestaña QA del proyecto
 * para que el usuario cargue los datos.
 */

import { useState } from "react";

export default function AbrirEnQaCenterLink({
  proyectoCrmId,
}: { proyectoCrmId: string }) {
  const [busy, setBusy] = useState(false);

  async function abrir(e: React.MouseEvent): Promise<void> {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/qa/projects/from-crm?source_project_id=${proyectoCrmId}`, { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.data?.id) {
        window.location.href = `/dashboard/qa-center#proyecto-${body.data.id}`;
      } else {
        // No está vinculado: llevamos al tab QA para cargar los datos.
        window.location.href = `/dashboard/proyectos/${proyectoCrmId}?tab=qa`;
      }
    } catch {
      window.location.href = `/dashboard/proyectos/${proyectoCrmId}?tab=qa`;
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={abrir}
      disabled={busy}
      className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50"
      title="Abrir este proyecto en el QA Center"
      data-testid="abrir-en-qa-center"
    >
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" />
      </svg>
      {busy ? "Abriendo…" : "QA Center"}
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 17l10-10M7 7h10v10" />
      </svg>
    </button>
  );
}
