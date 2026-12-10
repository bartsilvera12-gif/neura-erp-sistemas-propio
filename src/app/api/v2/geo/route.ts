/**
 * Ciudades y barrios de Paraguay (INE, códigos geográficos CNPV 2022). Mismo catálogo que RRHH.
 *   GET /api/v2/geo              → todas las ciudades (distritos)
 *   GET /api/v2/geo?ciudad=0000  → los barrios y localidades de esa ciudad
 */
import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import datos from "@/erp2/modules/geo/paraguay.json";

export const runtime = "nodejs";

type Fila = { c: string; n: string; d: string; b: string[] };
const FILAS = datos as Fila[];

export async function GET(request: Request) {
  try {
    await ctxV2(request, null);
    const ciudad = new URL(request.url).searchParams.get("ciudad");
    if (ciudad) return ok(FILAS.find((f) => f.c === ciudad)?.b ?? []);
    return ok(FILAS.map((f) => ({ codigo: f.c, nombre: f.n, departamento: f.d })));
  } catch (err) {
    return fallo(err, "GET /geo");
  }
}
