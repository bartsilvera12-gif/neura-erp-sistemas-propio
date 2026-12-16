import "server-only";

/**
 * Cliente mínimo de la API de Fireflies (GraphQL), solo servidor.
 *
 * La clave vive en `FIREFLIES_API_KEY` (Coolify, runtime) y nunca llega al
 * navegador: las pantallas hablan con /api/fireflies/*. Si la variable no
 * está, la función queda apagada (el botón "Traer de una reunión" no aparece).
 *
 * Límite de la API: 50 reuniones por consulta; 60 pedidos/minuto en Pro.
 */

const ENDPOINT = "https://api.fireflies.ai/graphql";
const TIMEOUT_MS = 20_000;

export function firefliesHabilitado(): boolean {
  return Boolean(process.env.FIREFLIES_API_KEY?.trim());
}

export class FirefliesError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const key = process.env.FIREFLIES_API_KEY?.trim();
  if (!key) throw new FirefliesError("Fireflies no está configurado.", 503);

  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new FirefliesError("No se pudo conectar con Fireflies. Probá de nuevo en un momento.");
  }
  if (res.status === 429) {
    throw new FirefliesError("Fireflies está limitando las consultas. Esperá un minuto y probá de nuevo.", 429);
  }
  const json = (await res.json().catch(() => null)) as
    | { data?: T; errors?: { message?: string; code?: string; extensions?: { code?: string } }[] }
    | null;
  const err = json?.errors?.[0];
  if (err) {
    const code = err.code ?? err.extensions?.code ?? "";
    if (code === "object_not_found") throw new FirefliesError("No se encontró la reunión.", 404);
    if (res.status === 401 || code === "invalid_arguments" || /auth|api key|token/i.test(err.message ?? "")) {
      throw new FirefliesError(`Fireflies rechazó la consulta: ${err.message ?? "sin detalle"}`, 502);
    }
    throw new FirefliesError(err.message ?? "Fireflies devolvió un error.");
  }
  if (!res.ok || !json?.data) throw new FirefliesError(`Fireflies respondió ${res.status}.`);
  return json.data;
}

export type FirefliesCanal = { id: string; nombre: string };

export type FirefliesReunion = {
  id: string;
  titulo: string;
  /** ISO 8601 (UTC). */
  fecha: string | null;
  duracionMin: number | null;
  /** Ids de los canales donde está archivada. */
  canales: string[];
  resumen: string;
  pendientes: string;
  /** false cuando Fireflies no generó resumen (reunión silenciosa o muy corta). */
  conResumen: boolean;
};

export type FirefliesFrase = { orador: string; texto: string; inicioSeg: number | null };

type TranscriptRaw = {
  id: string;
  title?: string | null;
  dateString?: string | null;
  duration?: number | null;
  channels?: { id?: string | null }[] | null;
  summary?: { short_summary?: string | null; overview?: string | null; action_items?: string | null } | null;
  sentences?: { speaker_name?: string | null; text?: string | null; start_time?: string | number | null }[] | null;
};

/** Fireflies devuelve los pendientes en markdown (`**Nombre**`, `##### **Nombre**`). */
export function limpiarMarkdown(texto: string | null | undefined): string {
  return (texto ?? "")
    .replace(/\r/g, "")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "· ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function mapReunion(t: TranscriptRaw): FirefliesReunion {
  const resumen = limpiarMarkdown(t.summary?.short_summary) || limpiarMarkdown(t.summary?.overview);
  return {
    id: t.id,
    titulo: (t.title ?? "").trim() || "Sin título",
    fecha: t.dateString ?? null,
    duracionMin: typeof t.duration === "number" && Number.isFinite(t.duration) ? Math.round(t.duration) : null,
    canales: (t.channels ?? []).map((c) => c?.id ?? "").filter(Boolean),
    resumen,
    pendientes: limpiarMarkdown(t.summary?.action_items),
    conResumen: Boolean(resumen),
  };
}

const CAMPOS_LISTA = `id title dateString duration channels { id } summary { short_summary overview action_items }`;

export async function listarCanales(): Promise<FirefliesCanal[]> {
  const d = await gql<{ channels?: { id: string; title?: string | null }[] | null }>(
    `query Canales { channels { id title } }`,
    {},
  );
  return (d.channels ?? [])
    .map((c) => ({ id: c.id, nombre: (c.title ?? "").trim() || c.id }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/**
 * Reuniones de UN canal, de la más nueva a la más vieja. `buscar` consulta a
 * Fireflies por título y por lo conversado (scope "all").
 */
export async function listarReuniones(opts: {
  canalId: string;
  buscar?: string;
  limite?: number;
}): Promise<FirefliesReunion[]> {
  const buscar = (opts.buscar ?? "").trim().slice(0, 200);
  const variables: Record<string, unknown> = {
    channelId: opts.canalId,
    limit: Math.min(Math.max(opts.limite ?? 50, 1), 50),
  };
  if (buscar) {
    variables.keyword = buscar;
    variables.scope = "all";
  }
  const d = await gql<{ transcripts?: TranscriptRaw[] | null }>(
    `query Reuniones($channelId: String, $limit: Int, $keyword: String, $scope: String) {
       transcripts(channel_id: $channelId, limit: $limit, keyword: $keyword, scope: $scope) { ${CAMPOS_LISTA} }
     }`,
    variables,
  );
  return (d.transcripts ?? [])
    .map(mapReunion)
    .sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
}

export async function obtenerReunion(
  id: string,
  conTranscripcion: boolean,
): Promise<{ reunion: FirefliesReunion; frases: FirefliesFrase[] }> {
  const d = await gql<{ transcript?: TranscriptRaw | null }>(
    `query Reunion($id: String!) {
       transcript(id: $id) { ${CAMPOS_LISTA} ${conTranscripcion ? "sentences { speaker_name text start_time }" : ""} }
     }`,
    { id },
  );
  if (!d.transcript) throw new FirefliesError("No se encontró la reunión.", 404);
  const frases = (d.transcript.sentences ?? [])
    .map((s) => {
      const n = Number(s.start_time);
      return {
        orador: (s.speaker_name ?? "").trim() || "Sin identificar",
        texto: (s.text ?? "").trim(),
        inicioSeg: Number.isFinite(n) ? n : null,
      };
    })
    .filter((f) => f.texto);
  return { reunion: mapReunion(d.transcript), frases };
}

function mmss(seg: number | null): string {
  if (seg == null) return "";
  const s = Math.max(0, Math.floor(seg));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}

/**
 * Transcripción legible: junta las frases seguidas del mismo orador en un
 * párrafo, con la hora de inicio. Es lo que se adjunta como .txt al comentario.
 */
export function armarTranscripcion(frases: FirefliesFrase[]): string {
  const bloques: string[] = [];
  let orador = "";
  let inicio: number | null = null;
  let partes: string[] = [];
  const cerrar = () => {
    if (!partes.length) return;
    const t = mmss(inicio);
    bloques.push(`${t ? `[${t}] ` : ""}${orador}:\n${partes.join(" ")}`);
    partes = [];
  };
  for (const f of frases) {
    if (f.orador !== orador) {
      cerrar();
      orador = f.orador;
      inicio = f.inicioSeg;
    }
    partes.push(f.texto);
  }
  cerrar();
  return bloques.join("\n\n");
}
