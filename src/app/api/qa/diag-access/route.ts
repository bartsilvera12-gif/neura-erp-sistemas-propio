/**
 * Endpoint de diagnóstico: devuelve la decisión de `resolveQaAccess` para el
 * usuario loguéado. Solo para diagnosticar por qué un user ve 404 en QA
 * Center. NO expone datos sensibles — solo el motivo del gate.
 */
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveQaAccess } from "@/lib/qa/authorize";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const sb = await createSupabaseServerClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user?.email) {
    return NextResponse.json({ ok: false, step: "no-user" }, { status: 200 });
  }
  const decision = await resolveQaAccess(sb, user.email);
  return NextResponse.json({ email: user.email, decision }, { status: 200 });
}
