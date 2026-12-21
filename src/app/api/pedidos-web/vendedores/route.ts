import { NextRequest, NextResponse } from "next/server";
import { getAuthWithRol } from "@/lib/middleware/auth";
import { EMPRESA_NEURA, poolNeuraMarket } from "@/lib/neura-market/db";

/** Usuarios activos de Neura que se pueden asignar como vendedor de un pedido web. */
export async function GET(req: NextRequest) {
  const auth = await getAuthWithRol(req);
  if (!auth) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });
  if (auth.empresa_id !== EMPRESA_NEURA) {
    return NextResponse.json({ success: false, error: "Modulo solo disponible para Neura" }, { status: 403 });
  }
  const { rows } = await poolNeuraMarket().query(
    `SELECT id, nombre FROM neura.usuarios
      WHERE empresa_id = $1::uuid AND coalesce(estado, 'activo') = 'activo'
      ORDER BY (area = 'ventas') DESC, nombre`,
    [EMPRESA_NEURA]
  );
  return NextResponse.json({ success: true, data: { vendedores: rows } });
}
