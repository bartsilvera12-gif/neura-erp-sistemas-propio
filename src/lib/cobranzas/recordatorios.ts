import "server-only";
import { getChatPostgresPool, quoteSchemaTable } from "@/lib/supabase/chat-pg-pool";
import { assertAllowedChatDataSchema } from "@/lib/supabase/chat-data-schema";
import { nombreClienteDisplay } from "@/lib/clientes/display-name";
import { telefonoSignificativo } from "@/lib/telefono";
import { DIA_CORTE } from "@/lib/cobranzas/bloqueo-mora";
import { hoyAsuncionYmd } from "@/lib/cobranzas/cobranzas-data";

/**
 * Recordatorios de cobranza por WhatsApp — FASE 1: configuración y vista previa.
 *
 * Este archivo SOLO lee la deuda y arma el texto que se enviaría. No existe ninguna
 * función de envío: nada de acá escribe en WhatsApp ni en las conversaciones.
 *
 * A quién le corresponde aviso (misma regla que Cobranzas y que el bloqueo por mora):
 *  · cliente activo, con cuotas de suscripción con saldo (facturas con suscripcion_id);
 *  · solo servicios SaaS y Web (el tipo sale del plan; si el plan no lo tiene, del cliente).
 *    Contable y el resto no entran;
 *  · no se adelantan cuotas que vencen en meses futuros.
 */

function pool() {
  const p = getChatPostgresPool();
  if (!p) throw new Error("Pool no disponible.");
  return p;
}

export class RecordatorioError extends Error {}

export type TipoAviso = "emision" | "recordatorio" | "vencimiento" | "mora";
const TIPOS_CON_AVISO = ["saas", "web"];
const ESTADOS_NO_DEUDA = ["pagado", "anulado", "corregida nc"];

export type ConfigRecordatorios = {
  envio_activo: boolean;
  /** Primer día (YYYY-MM-DD) en que se envía de verdad. Antes de esa fecha solo se anota. */
  activo_desde: string | null;
  dia_emision: number;
  dia_recordatorio: number;
  avisar_vencimiento: boolean;
  dia_aviso_corte: number;
  hora_envio: string; // HH:MM
  /** Segundos de espera entre un mensaje y el siguiente. */
  pausa_segundos: number;
  datos_pago: string;
  firma: string;
  texto_emision: string;
  texto_recordatorio: string;
  texto_vencimiento: string;
  texto_mora: string;
  updated_at: string | null;
};

export const VARIABLES: Array<{ clave: string; ayuda: string }> = [
  { clave: "{saludo}", ayuda: "Estimado/a + nombre de la persona (o \"Estimado cliente:\" si va a un grupo o a un contacto genérico)" },
  { clave: "{cliente}", ayuda: "Nombre del cliente" },
  { clave: "{detalle}", ayuda: "La factura o las facturas, a nombre de quién, con mes y monto" },
  { clave: "{total}", ayuda: "Total adeudado" },
  { clave: "{vencimiento}", ayuda: "Fecha de vencimiento" },
  { clave: "{dia_corte}", ayuda: "Día del mes en que se suspende el servicio" },
  { clave: "{datos_pago}", ayuda: "Los datos de la cuenta cargados arriba" },
  { clave: "{firma}", ayuda: "La firma cargada arriba" },
];

export const TEXTOS_POR_DEFECTO: Record<TipoAviso, string> = {
  emision:
    "{saludo}\n\nLe informamos la emisión de {detalle}.\n\nFecha de vencimiento: {vencimiento}.\n\n{datos_pago}\n\nLe agradecemos remitirnos el comprobante de pago por este mismo medio.\n\nAtentamente,\n{firma}",
  recordatorio:
    "{saludo}\n\nLe recordamos que el {vencimiento} vence el plazo de pago de {detalle}.\n\n{datos_pago}\n\nLe agradecemos remitirnos el comprobante de pago por este mismo medio.\n\nAtentamente,\n{firma}",
  vencimiento:
    "{saludo}\n\nLe informamos que hoy vence el plazo de pago de {detalle}.\n\n{datos_pago}\n\nSi ya realizó el pago, le agradecemos remitirnos el comprobante por este mismo medio.\n\nAtentamente,\n{firma}",
  mora:
    "{saludo}\n\nLe informamos que registra un saldo vencido correspondiente a {detalle}.\n\nLe solicitamos regularizar el pago a la brevedad. De no registrarse, el servicio será suspendido el día {dia_corte}, conforme a las condiciones vigentes.\n\n{datos_pago}\n\nSi ya realizó el pago, le agradecemos remitirnos el comprobante por este mismo medio.\n\nAtentamente,\n{firma}",
};
const FIRMA_POR_DEFECTO = "Departamento de Administración\nNeura";

const CONFIG_BASE: ConfigRecordatorios = {
  envio_activo: false,
  activo_desde: null,
  dia_emision: 1,
  dia_recordatorio: 8,
  avisar_vencimiento: true,
  dia_aviso_corte: 12,
  hora_envio: "09:00",
  pausa_segundos: 3,
  datos_pago: "",
  firma: FIRMA_POR_DEFECTO,
  texto_emision: TEXTOS_POR_DEFECTO.emision,
  texto_recordatorio: TEXTOS_POR_DEFECTO.recordatorio,
  texto_vencimiento: TEXTOS_POR_DEFECTO.vencimiento,
  texto_mora: TEXTOS_POR_DEFECTO.mora,
  updated_at: null,
};

const texto = (v: unknown, def: string) => (typeof v === "string" && v.trim() ? v : def);

export async function leerConfig(schemaRaw: string, empresaId: string): Promise<ConfigRecordatorios> {
  const t = quoteSchemaTable(assertAllowedChatDataSchema(schemaRaw), "cobranza_recordatorios_config");
  const { rows } = await pool().query(`SELECT * FROM ${t} WHERE empresa_id = $1::uuid`, [empresaId]);
  const r = rows[0] as Record<string, unknown> | undefined;
  if (!r) return { ...CONFIG_BASE };
  return {
    envio_activo: r.envio_activo === true,
    activo_desde: r.activo_desde ? (r.activo_desde instanceof Date ? r.activo_desde.toISOString() : String(r.activo_desde)).slice(0, 10) : null,
    dia_emision: Number(r.dia_emision) || CONFIG_BASE.dia_emision,
    dia_recordatorio: Number(r.dia_recordatorio) || CONFIG_BASE.dia_recordatorio,
    avisar_vencimiento: r.avisar_vencimiento !== false,
    dia_aviso_corte: Number(r.dia_aviso_corte) || CONFIG_BASE.dia_aviso_corte,
    hora_envio: String(r.hora_envio ?? CONFIG_BASE.hora_envio).slice(0, 5),
    pausa_segundos: Number(r.pausa_segundos) || CONFIG_BASE.pausa_segundos,
    datos_pago: typeof r.datos_pago === "string" ? r.datos_pago : "",
    firma: texto(r.firma, FIRMA_POR_DEFECTO),
    texto_emision: texto(r.texto_emision, TEXTOS_POR_DEFECTO.emision),
    texto_recordatorio: texto(r.texto_recordatorio, TEXTOS_POR_DEFECTO.recordatorio),
    texto_vencimiento: texto(r.texto_vencimiento, TEXTOS_POR_DEFECTO.vencimiento),
    texto_mora: texto(r.texto_mora, TEXTOS_POR_DEFECTO.mora),
    updated_at: r.updated_at ? new Date(r.updated_at as string).toISOString() : null,
  };
}

export type ConfigEditable = Omit<ConfigRecordatorios, "envio_activo" | "activo_desde" | "updated_at">;

/** Valida y normaliza lo que llega del formulario. `envio_activo` NO se puede cambiar desde acá. */
export function parseConfig(b: Record<string, unknown>): ConfigEditable {
  const dia = (v: unknown, nombre: string) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 1 || n > 28) throw new RecordatorioError(`${nombre}: elegí un día entre 1 y 28.`);
    return n;
  };
  const hora = String(b.hora_envio ?? "").trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) throw new RecordatorioError("La hora de envío no es válida.");
  const pausa = Math.round(Number(b.pausa_segundos ?? CONFIG_BASE.pausa_segundos));
  if (!Number.isFinite(pausa) || pausa < 1 || pausa > 600) throw new RecordatorioError("Pausa entre mensajes: elegí entre 1 segundo y 10 minutos.");
  const largo = (v: unknown, max: number, nombre: string) => {
    const s = String(v ?? "").replace(/\r\n/g, "\n").trim();
    if (s.length > max) throw new RecordatorioError(`${nombre}: el texto es demasiado largo.`);
    return s;
  };
  const cfg: ConfigEditable = {
    dia_emision: dia(b.dia_emision, "Día del aviso de emisión"),
    dia_recordatorio: dia(b.dia_recordatorio, "Día del recordatorio"),
    avisar_vencimiento: b.avisar_vencimiento !== false,
    dia_aviso_corte: dia(b.dia_aviso_corte, "Día del aviso de corte"),
    hora_envio: hora,
    pausa_segundos: pausa,
    datos_pago: largo(b.datos_pago, 800, "Datos de pago"),
    firma: largo(b.firma, 200, "Firma"),
    texto_emision: largo(b.texto_emision, 1500, "Texto del aviso de emisión"),
    texto_recordatorio: largo(b.texto_recordatorio, 1500, "Texto del recordatorio"),
    texto_vencimiento: largo(b.texto_vencimiento, 1500, "Texto del vencimiento"),
    texto_mora: largo(b.texto_mora, 1500, "Texto del aviso de corte"),
  };
  if (cfg.dia_aviso_corte >= DIA_CORTE) throw new RecordatorioError(`El aviso de corte tiene que salir antes del día ${DIA_CORTE}, que es cuando se suspende el servicio.`);
  return cfg;
}

export async function guardarConfig(schemaRaw: string, empresaId: string, cfg: ConfigEditable, usuarioId: string): Promise<void> {
  const t = quoteSchemaTable(assertAllowedChatDataSchema(schemaRaw), "cobranza_recordatorios_config");
  await pool().query(
    `INSERT INTO ${t} (empresa_id, dia_recordatorio, avisar_vencimiento, dia_aviso_corte, hora_envio, datos_pago, firma,
                       texto_recordatorio, texto_vencimiento, texto_mora, updated_at, updated_by, dia_emision, texto_emision, pausa_segundos)
     VALUES ($1::uuid, $2, $3, $4, $5::time, $6, $7, $8, $9, $10, now(), $11::uuid, $12, $13, $14)
     ON CONFLICT (empresa_id) DO UPDATE SET
       dia_recordatorio = EXCLUDED.dia_recordatorio, avisar_vencimiento = EXCLUDED.avisar_vencimiento,
       dia_aviso_corte = EXCLUDED.dia_aviso_corte, hora_envio = EXCLUDED.hora_envio, datos_pago = EXCLUDED.datos_pago,
       firma = EXCLUDED.firma, texto_recordatorio = EXCLUDED.texto_recordatorio, texto_vencimiento = EXCLUDED.texto_vencimiento,
       texto_mora = EXCLUDED.texto_mora, dia_emision = EXCLUDED.dia_emision, texto_emision = EXCLUDED.texto_emision, pausa_segundos = EXCLUDED.pausa_segundos, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [empresaId, cfg.dia_recordatorio, cfg.avisar_vencimiento, cfg.dia_aviso_corte, cfg.hora_envio, cfg.datos_pago, cfg.firma,
      cfg.texto_recordatorio, cfg.texto_vencimiento, cfg.texto_mora, usuarioId, cfg.dia_emision, cfg.texto_emision, cfg.pausa_segundos]
  );
}

/* ───────────────────────── Destino por cliente ───────────────────────── */

export type OpcionDestino = { valor: string; etiqueta: string };

export type DestinoAviso = {
  tipo: "principal" | "contacto" | "grupo" | "no_enviar";
  /** Valor del selector: "principal", "no_enviar", "grupo" o "contacto:<id>". */
  valor: string;
  nombre: string;
  /** Solo para grupos: el identificador del grupo de WhatsApp. */
  jid?: string | null;
  /** Teléfono en formato internacional (595…) o null si no es un celular válido. */
  telefono: string | null;
  telefono_cargado: string;
  problema: string | null;
};

/**
 * Número de WhatsApp en formato internacional, solo dígitos. Devuelve null si no sirve.
 *  · Paraguay (09…, 5959…, +595 9…) → 5959XXXXXXXX.
 *  · Del exterior: solo si está cargado con "+" y el código de país (p. ej. +55 31 9595-4992).
 */
export function normalizarCelular(valor: string | null | undefined): string | null {
  const crudo = String(valor ?? "").trim();
  const digitos = crudo.replace(/\D/g, "");
  if (crudo.startsWith("+") && !digitos.startsWith("595")) return digitos.length >= 8 && digitos.length <= 15 ? digitos : null;
  const sig = telefonoSignificativo(crudo);
  return /^9\d{8}$/.test(sig) ? `595${sig}` : null;
}

/** "LIC. YESSICA GUZMÁN ☘️" → "Lic. Yessica Guzmán". */
export function nombrePropio(valor: string | null | undefined): string {
  const limpio = String(valor ?? "")
    .replace(/[^\p{L}\p{N}\s.'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return limpio
    .toLowerCase()
    .split(" ")
    .map((p) => p.replace(/(^|\.)(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase()))
    .join(" ");
}

/** Un contacto llamado "ADM", "Administración", etc. no es una persona: se saluda en general. */
function esNombreGenerico(nombre: string): boolean {
  const n = nombre.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z]/g, "");
  return n.length < 3 || ["adm", "admin", "administracion", "contabilidad", "pagos", "cobranzas", "tesoreria"].includes(n);
}

const sinTildes = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]/g, "");

/** Persona a la que se le habla, o "" si va a un grupo o a un contacto genérico (ADM). */
function personaDe(destino: DestinoAviso): string {
  return destino.tipo === "grupo" || !destino.nombre || esNombreGenerico(destino.nombre) ? "" : destino.nombre;
}

/** Se saluda a la persona por su nombre; si no hay una persona concreta, "Estimado cliente:". */
function saludoPara(destino: DestinoAviso): string {
  const persona = personaDe(destino);
  return persona ? `Estimado/a ${persona}:` : "Estimado cliente:";
}

/**
 * El aviso SIEMPRE nombra al cliente al que va dirigido (pedido del negocio): la factura se
 * presenta "a nombre de <cliente>". Solo se omite cuando el saludo ya lo nombra, es decir,
 * cuando el cliente es la misma persona a la que se le escribe.
 */
function aNombreDe(destino: DestinoAviso, cliente: string): string {
  const nombre = cliente.trim();
  if (!nombre || sinTildes(personaDe(destino)) === sinTildes(nombre)) return "";
  return `, a nombre de ${nombre}`;
}

export async function guardarDestino(
  schemaRaw: string,
  empresaId: string,
  clienteId: string,
  valor: string,
  usuarioId: string
): Promise<void> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const t = quoteSchemaTable(schema, "cobranza_recordatorio_destinos");
  if (valor === "principal") {
    await pool().query(`DELETE FROM ${t} WHERE empresa_id = $1::uuid AND cliente_id = $2::uuid`, [empresaId, clienteId]);
    return;
  }
  if (valor === "no_enviar") {
    await pool().query(
      `INSERT INTO ${t} (empresa_id, cliente_id, destino, updated_by) VALUES ($1::uuid, $2::uuid, 'no_enviar', $3::uuid)
       ON CONFLICT (empresa_id, cliente_id) DO UPDATE SET destino = 'no_enviar', contacto_id = NULL, chat_contact_id = NULL, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [empresaId, clienteId, usuarioId]
    );
    return;
  }
  const m = /^contacto:([0-9a-f-]{36})$/i.exec(valor);
  if (!m) throw new RecordatorioError("Destino no válido.");
  const tC = quoteSchemaTable(schema, "cliente_contactos");
  const { rows } = await pool().query(`SELECT 1 FROM ${tC} WHERE id = $1::uuid AND cliente_id = $2::uuid AND empresa_id = $3::uuid`, [m[1], clienteId, empresaId]);
  if (rows.length === 0) throw new RecordatorioError("Ese contacto no pertenece al cliente.");
  await pool().query(
    `INSERT INTO ${t} (empresa_id, cliente_id, destino, contacto_id, updated_by) VALUES ($1::uuid, $2::uuid, 'contacto', $3::uuid, $4::uuid)
     ON CONFLICT (empresa_id, cliente_id) DO UPDATE SET destino = 'contacto', contacto_id = EXCLUDED.contacto_id, chat_contact_id = NULL, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [empresaId, clienteId, m[1], usuarioId]
  );
}

/* ───────────────────────── Vista previa ───────────────────────── */

export type FacturaAviso = { numero: string; vencimiento: string; saldo: number; vencida: boolean };

export type EstadoAviso = "listo" | "sin_telefono" | "promesa" | "no_enviar";

export type AvisoPrevio = {
  cliente_id: string;
  cliente: string;
  servicio: string;
  facturas: FacturaAviso[];
  total: number;
  promesa_fecha: string | null;
  destino: DestinoAviso;
  opciones_destino: OpcionDestino[];
  estado: EstadoAviso;
  mensaje: string;
};

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const fmtFecha = (ymd: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd;
};
const mesDe = (ymd: string) => {
  const m = /^(\d{4})-(\d{2})/.exec(ymd);
  return m ? `${MESES[Number(m[2]) - 1]} de ${m[1]}` : "";
};
const fmtGs = (n: number) => `Gs. ${Math.round(n).toLocaleString("es-PY")}`;

function detalleDe(facturas: FacturaAviso[], aNombre: string): string {
  if (facturas.length === 1) {
    const f = facturas[0]!;
    return `la factura ${f.numero}${aNombre}, correspondiente a ${mesDe(f.vencimiento)}, por ${fmtGs(f.saldo)}`;
  }
  const lineas = facturas.map((f) => `• ${f.numero}, ${mesDe(f.vencimiento)}, ${fmtGs(f.saldo)}${f.vencida ? ` (venció el ${fmtFecha(f.vencimiento)})` : ""}`);
  return `las siguientes facturas${aNombre}:\n${lineas.join("\n")}\nTotal: ${fmtGs(facturas.reduce((a, f) => a + f.saldo, 0))}`;
}

export function armarMensaje(
  plantilla: string,
  d: { destino: DestinoAviso; cliente: string; facturas: FacturaAviso[]; cfg: Pick<ConfigRecordatorios, "datos_pago" | "firma"> }
): string {
  const total = d.facturas.reduce((a, f) => a + f.saldo, 0);
  const proximo = d.facturas.map((f) => f.vencimiento).sort()[0] ?? "";
  const datosPago = d.cfg.datos_pago.trim() ? `Datos para el pago:\n${d.cfg.datos_pago.trim()}` : "";
  const valores: Record<string, string> = {
    "{saludo}": saludoPara(d.destino),
    "{cliente}": d.cliente.trim(),
    "{detalle}": detalleDe(d.facturas, aNombreDe(d.destino, d.cliente)),
    "{total}": fmtGs(total),
    "{vencimiento}": fmtFecha(proximo),
    "{dia_corte}": String(DIA_CORTE),
    "{datos_pago}": datosPago,
    "{firma}": d.cfg.firma.trim(),
  };
  let out = plantilla;
  for (const [k, v] of Object.entries(valores)) out = out.split(k).join(v);
  // Una variable vacía (p. ej. sin datos de pago) no debe dejar un hueco de líneas en blanco.
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

type FilaCuota = {
  cliente_id: string;
  numero_factura: string | null;
  fecha_vencimiento: string;
  saldo: string | number;
  tipo: string;
};

export type VistaPrevia = Record<TipoAviso, AvisoPrevio[]>;

/**
 * Qué se enviaría si cada aviso saliera HOY, con los datos de Cobranzas:
 *  · recordatorio y vencimiento → cuotas que todavía no vencieron;
 *  · mora (aviso de corte)      → cuotas vencidas; con promesa de pago vigente no se avisa.
 * Solo lee.
 */
export async function armarVistaPrevia(schemaRaw: string, empresaId: string, hoy: string, cfg: ConfigRecordatorios, corrida = false): Promise<VistaPrevia> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const T = (n: string) => quoteSchemaTable(schema, n);

  const { rows: cuotas } = await pool().query<FilaCuota>(
    `SELECT f.cliente_id::text AS cliente_id, f.numero_factura, f.fecha_vencimiento::text AS fecha_vencimiento, f.saldo,
            lower(coalesce(nullif(trim(pl.tipo_servicio), ''), c.tipo_servicio_cliente, '')) AS tipo
       FROM ${T("facturas")} f
       JOIN ${T("clientes")} c ON c.id = f.cliente_id
       JOIN ${T("suscripciones")} s ON s.id = f.suscripcion_id
       LEFT JOIN ${T("planes")} pl ON pl.id = s.plan_id
      WHERE f.empresa_id = $1::uuid AND f.saldo > 0 AND f.fecha_vencimiento IS NOT NULL
        AND lower(trim(coalesce(f.estado, ''))) <> ALL($2::text[])
        AND c.deleted_at IS NULL AND lower(trim(coalesce(c.estado, 'activo'))) = 'activo'
        AND to_char(f.fecha_vencimiento, 'YYYY-MM') <= $3
        AND lower(coalesce(nullif(trim(pl.tipo_servicio), ''), c.tipo_servicio_cliente, '')) = ANY($4::text[])
      ORDER BY f.fecha_vencimiento, f.numero_factura`,
    [empresaId, ESTADOS_NO_DEUDA, hoy.slice(0, 7), TIPOS_CON_AVISO]
  );
  const vacio: VistaPrevia = { emision: [], recordatorio: [], vencimiento: [], mora: [] };
  if (cuotas.length === 0) return vacio;

  const ids = [...new Set(cuotas.map((c) => c.cliente_id))];
  const [clientesQ, contactosQ, destinosQ, promesasQ] = await Promise.all([
    pool().query(
      `SELECT id::text AS id, tipo_cliente, empresa, nombre_contacto, nombre, razon_social, telefono FROM ${T("clientes")} WHERE id = ANY($1::uuid[])`,
      [ids]
    ),
    pool().query(
      `SELECT id::text AS id, cliente_id::text AS cliente_id, nombre, telefono FROM ${T("cliente_contactos")} WHERE empresa_id = $1::uuid AND cliente_id = ANY($2::uuid[]) ORDER BY created_at`,
      [empresaId, ids]
    ),
    pool().query(
      `SELECT d.cliente_id::text AS cliente_id, d.destino, d.contacto_id::text AS contacto_id, k.name AS grupo_nombre, k.wa_jid AS grupo_jid
         FROM ${T("cobranza_recordatorio_destinos")} d LEFT JOIN ${T("chat_contacts")} k ON k.id = d.chat_contact_id
        WHERE d.empresa_id = $1::uuid AND d.cliente_id = ANY($2::uuid[])`,
      [empresaId, ids]
    ),
    pool().query(
      `SELECT DISTINCT ON (cliente_id) cliente_id::text AS cliente_id, fecha_promesa::text AS fecha_promesa
         FROM ${T("cobranza_promesas")} WHERE empresa_id = $1::uuid AND estado = 'pendiente' AND cliente_id = ANY($2::uuid[])
        ORDER BY cliente_id, created_at DESC`,
      [empresaId, ids]
    ),
  ]);

  type Fila = Record<string, unknown>;
  const cliente = new Map<string, Fila>((clientesQ.rows as Fila[]).map((r) => [String(r.id), r]));
  const contactos = new Map<string, Fila[]>();
  for (const r of contactosQ.rows as Fila[]) contactos.set(String(r.cliente_id), [...(contactos.get(String(r.cliente_id)) ?? []), r]);
  const destinoCargado = new Map<string, Fila>((destinosQ.rows as Fila[]).map((r) => [String(r.cliente_id), r]));
  const promesa = new Map<string, string>((promesasQ.rows as Fila[]).map((r) => [String(r.cliente_id), String(r.fecha_promesa ?? "").slice(0, 10)]));

  const resolverDestino = (cid: string): { destino: DestinoAviso; opciones: OpcionDestino[] } => {
    const c = cliente.get(cid) ?? {};
    const suyos = contactos.get(cid) ?? [];
    const telPrincipal = String(c.telefono ?? "").trim();
    const nombrePrincipal = nombrePropio(String(c.nombre_contacto ?? "") || String(c.nombre ?? ""));
    const opciones: OpcionDestino[] = [
      { valor: "principal", etiqueta: `Contacto principal · ${nombrePrincipal || "sin nombre"}` },
      ...suyos.map((k) => ({ valor: `contacto:${String(k.id)}`, etiqueta: `Contacto adicional · ${nombrePropio(String(k.nombre ?? "")) || "sin nombre"}` })),
    ];
    const d = destinoCargado.get(cid);
    const principal = (): DestinoAviso => {
      const tel = normalizarCelular(telPrincipal);
      return { tipo: "principal", valor: "principal", nombre: nombrePrincipal, telefono: tel, telefono_cargado: telPrincipal, problema: tel ? null : telPrincipal ? "El teléfono cargado no es un celular válido" : "Sin teléfono cargado" };
    };
    let destino: DestinoAviso;
    if (d?.destino === "no_enviar") {
      destino = { tipo: "no_enviar", valor: "no_enviar", nombre: "", telefono: null, telefono_cargado: "", problema: null };
    } else if (d?.destino === "grupo") {
      const jid = String(d.grupo_jid ?? "");
      const nombre = String(d.grupo_nombre ?? "").trim() || "Grupo de WhatsApp";
      destino = { tipo: "grupo", valor: "grupo", nombre, jid: jid.endsWith("@g.us") ? jid : null, telefono: null, telefono_cargado: "", problema: jid.endsWith("@g.us") ? null : "El grupo ya no existe en Conversaciones" };
      opciones.push({ valor: "grupo", etiqueta: `Grupo de WhatsApp · ${nombre}` });
    } else if (d?.destino === "contacto") {
      const k = suyos.find((x) => String(x.id) === String(d.contacto_id));
      if (!k) destino = { ...principal(), problema: "El contacto elegido se borró: va al contacto principal" };
      else {
        const cargado = String(k.telefono ?? "").trim();
        const tel = normalizarCelular(cargado);
        destino = { tipo: "contacto", valor: `contacto:${String(k.id)}`, nombre: nombrePropio(String(k.nombre ?? "")), telefono: tel, telefono_cargado: cargado, problema: tel ? null : cargado ? "El teléfono cargado no es un celular válido" : "Sin teléfono cargado" };
      }
    } else destino = principal();
    opciones.push({ valor: "no_enviar", etiqueta: "No enviarle recordatorios" });
    return { destino, opciones };
  };

  const porCliente = new Map<string, FilaCuota[]>();
  for (const q of cuotas) porCliente.set(q.cliente_id, [...(porCliente.get(q.cliente_id) ?? []), q]);

  const plantilla: Record<TipoAviso, string> = { emision: cfg.texto_emision, recordatorio: cfg.texto_recordatorio, vencimiento: cfg.texto_vencimiento, mora: cfg.texto_mora };
  const out: VistaPrevia = { emision: [], recordatorio: [], vencimiento: [], mora: [] };

  for (const [cid, qs] of porCliente) {
    const c = cliente.get(cid);
    if (!c) continue;
    const nombre = nombreClienteDisplay(c, cid.slice(0, 8));
    const tipos = new Set(qs.map((q) => q.tipo));
    const servicio = tipos.has("saas") && tipos.has("web") ? "SaaS + Web" : tipos.has("web") ? "Web" : "SaaS";
    const { destino, opciones } = resolverDestino(cid);
    const prom = promesa.get(cid) || null;
    const facturas: FacturaAviso[] = qs.map((q) => ({
      numero: q.numero_factura ?? "s/n",
      vencimiento: String(q.fecha_vencimiento).slice(0, 10),
      saldo: Number(q.saldo) || 0,
      vencida: String(q.fecha_vencimiento).slice(0, 10) < hoy,
    }));

    const armar = (tipo: TipoAviso, fs: FacturaAviso[], respetaPromesa: boolean): AvisoPrevio => {
      const conPromesa = respetaPromesa && prom !== null && prom >= hoy;
      const estado: EstadoAviso =
        destino.tipo === "no_enviar" ? "no_enviar" : conPromesa ? "promesa" : destino.problema && destino.tipo !== "grupo" && !destino.telefono ? "sin_telefono" : destino.tipo === "grupo" && destino.problema ? "sin_telefono" : "listo";
      return {
        cliente_id: cid,
        cliente: nombre,
        servicio,
        facturas: fs,
        total: Math.round(fs.reduce((a, f) => a + f.saldo, 0)),
        promesa_fecha: prom,
        destino,
        opciones_destino: opciones,
        estado,
        mensaje: armarMensaje(plantilla[tipo], { destino, cliente: nombre, facturas: fs, cfg }),
      };
    };

    const porVencer = facturas.filter((f) => !f.vencida);
    const vencidas = facturas.filter((f) => f.vencida);
    // Vista previa: "si saliera hoy" (todas las cuotas por vencer). Corrida real de un día:
    // emisión = cuotas del mes; recordatorio = las que vencen después de hoy; vencimiento = las que vencen hoy.
    const paraEmision = corrida ? porVencer.filter((f) => f.vencimiento.slice(0, 7) === hoy.slice(0, 7)) : porVencer;
    const paraRecordatorio = corrida ? porVencer.filter((f) => f.vencimiento > hoy) : porVencer;
    // Vencimiento: las que vencen hoy, más las que vencieron en el domingo o feriado inmediatamente anterior
    // (ese día no se pudo avisar). Van sin la marca de "venció el…".
    const desdeVenc = diasSinEnvioAntes(hoy).at(-1) ?? hoy;
    const paraVencimiento = corrida ? facturas.filter((f) => f.vencimiento >= desdeVenc && f.vencimiento <= hoy).map((f) => ({ ...f, vencida: false })) : porVencer;
    if (paraEmision.length > 0) out.emision.push(armar("emision", paraEmision, false));
    if (paraRecordatorio.length > 0) out.recordatorio.push(armar("recordatorio", paraRecordatorio, false));
    if (paraVencimiento.length > 0) out.vencimiento.push(armar("vencimiento", paraVencimiento, false));
    if (vencidas.length > 0) out.mora.push(armar("mora", vencidas, true));
  }

  const orden = (a: AvisoPrevio, b: AvisoPrevio) => b.total - a.total || a.cliente.localeCompare(b.cliente, "es");
  out.emision.sort(orden);
  out.recordatorio.sort(orden);
  out.vencimiento.sort(orden);
  out.mora.sort(orden);
  return out;
}

/** Próxima fecha (YYYY-MM-DD, desde hoy inclusive) en que cae el día `dia` del mes. */
export function proximoDia(hoy: string, dia: number): string {
  const [y, m, d] = hoy.split("-").map((x) => parseInt(x, 10));
  const pad = (n: number) => String(n).padStart(2, "0");
  if (d <= dia) return `${y}-${pad(m)}-${pad(dia)}`;
  const sig = new Date(Date.UTC(y, m, 1));
  return `${sig.getUTCFullYear()}-${pad(sig.getUTCMonth() + 1)}-${pad(dia)}`;
}

/* ───────────────────────── Mensaje de prueba ───────────────────────── */

/**
 * Arma el aviso `tipo` tal como le llegaría a un cliente, para ENVIARLO DE PRUEBA a un número
 * elegido a mano (nunca al cliente). Usa la configuración guardada y la última cuota de
 * suscripción del cliente, esté paga o no. `buscar` es parte del nombre; vacío = el cliente
 * SaaS/Web con la cuota más reciente.
 */
export async function armarMensajePrueba(
  schemaRaw: string,
  empresaId: string,
  cfg: ConfigRecordatorios,
  tipo: TipoAviso,
  buscar: string
): Promise<{ cliente: string; mensaje: string }> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const T = (n: string) => quoteSchemaTable(schema, n);
  const q = buscar.trim();
  const { rows } = await pool().query(
    `SELECT c.id::text AS id, c.tipo_cliente, c.empresa, c.nombre_contacto, c.nombre, c.razon_social,
            f.numero_factura, f.fecha_vencimiento::text AS fecha_vencimiento, f.monto
       FROM ${T("facturas")} f
       JOIN ${T("clientes")} c ON c.id = f.cliente_id
       JOIN ${T("suscripciones")} s ON s.id = f.suscripcion_id
       LEFT JOIN ${T("planes")} pl ON pl.id = s.plan_id
      WHERE f.empresa_id = $1::uuid AND c.deleted_at IS NULL AND f.fecha_vencimiento IS NOT NULL
        AND lower(trim(coalesce(f.estado, ''))) NOT IN ('anulado', 'corregida nc')
        AND lower(coalesce(nullif(trim(pl.tipo_servicio), ''), c.tipo_servicio_cliente, '')) = ANY($2::text[])
        AND ($3 = '' OR c.empresa ILIKE '%' || $3 || '%' OR c.nombre ILIKE '%' || $3 || '%' OR c.razon_social ILIKE '%' || $3 || '%')
      ORDER BY f.fecha_vencimiento DESC, f.numero_factura DESC
      LIMIT 1`,
    [empresaId, TIPOS_CON_AVISO, q]
  );
  const r = rows[0] as Record<string, unknown> | undefined;
  if (!r) throw new RecordatorioError(q ? `No encontré un cliente SaaS o Web con cuotas que se llame "${q}".` : "No hay cuotas de suscripción para armar la prueba.");
  const nombre = nombreClienteDisplay(r, String(r.id).slice(0, 8));
  const destino: DestinoAviso = {
    tipo: "principal",
    valor: "principal",
    nombre: nombrePropio(String(r.nombre_contacto ?? "") || String(r.nombre ?? "")),
    telefono: null,
    telefono_cargado: "",
    problema: null,
  };
  const venc = String(r.fecha_vencimiento).slice(0, 10);
  const facturas: FacturaAviso[] = [{ numero: String(r.numero_factura ?? "s/n"), vencimiento: venc, saldo: Number(r.monto) || 0, vencida: tipo === "mora" }];
  const plantilla = { emision: cfg.texto_emision, recordatorio: cfg.texto_recordatorio, vencimiento: cfg.texto_vencimiento, mora: cfg.texto_mora }[tipo];
  return { cliente: nombre, mensaje: armarMensaje(plantilla, { destino, cliente: nombre, facturas, cfg }) };
}

/** URL del puente del canal de WhatsApp por QR de la empresa (prefiere "Gestion comercial"). */
export async function puenteWhatsappCobranzas(schemaRaw: string, empresaId: string): Promise<string> {
  const t = quoteSchemaTable(assertAllowedChatDataSchema(schemaRaw), "chat_channels");
  const { rows } = await pool().query(
    `SELECT config->>'baileys_bridge_url' AS url FROM ${t}
      WHERE empresa_id = $1::uuid AND lower(coalesce(provider, '')) = 'baileys' AND activo IS NOT FALSE
        AND coalesce(config->>'baileys_bridge_url', '') <> ''
      ORDER BY (lower(coalesce(nombre, '')) = 'gestion comercial') DESC, created_at
      LIMIT 1`,
    [empresaId]
  );
  const url = String((rows[0] as { url?: string } | undefined)?.url ?? "").trim().replace(/\/+$/, "");
  if (!url) throw new RecordatorioError("No hay un canal de WhatsApp por QR activo para enviar la prueba.");
  return url;
}

/* ───────────────────────── Corrida diaria ───────────────────────── */

/**
 * Corrida diaria de recordatorios. La llama el cron cada 15 minutos.
 *
 *  · MODO DE PRUEBA (envío apagado, o antes de `activo_desde`): solo anota a quién le tocaría
 *    cada aviso, con estado "simulado". No se llama a WhatsApp.
 *  · ENVÍO ACTIVO: anota cada aviso como "pendiente" y los envía de a uno, en segundo plano,
 *    con la pausa configurada entre uno y otro.
 *
 * Garantías del envío:
 *  · un aviso por (día, tipo, cliente): la clave única impide anotarlo dos veces;
 *  · antes de enviar se vuelve a calcular la deuda: si el cliente pagó entre que se anotó y
 *    que le tocaba el turno, no se le envía;
 *  · cada fila se "toma" (pendiente → enviando) antes de enviar; si algo falla a mitad, queda
 *    en "enviando" o "error" y NO se reintenta sola, para no duplicar mensajes;
 *  · solo se envía dentro del horario (lunes a viernes hasta las 18:00, sábados hasta las 12:00; domingos y feriados no).
 */

export type EstadoEnvio = "simulado" | "omitido" | "pendiente" | "enviando" | "enviado" | "error";

export type FilaCorrida = {
  fecha: string;
  tipo: TipoAviso;
  cliente_id: string;
  cliente: string;
  destino: string;
  telefono: string | null;
  /** A dónde se manda: número@s.whatsapp.net o el id del grupo. */
  jid: string | null;
  total: number;
  cuotas: number;
  estado: EstadoEnvio;
  motivo: string | null;
  mensaje: string;
};

const MOTIVO: Record<EstadoAviso, string | null> = {
  listo: null,
  sin_telefono: "Falta un teléfono válido",
  promesa: "Tiene promesa de pago vigente",
  no_enviar: "Está excluido de los recordatorios",
};

/**
 * Horario para contactar por cobranza (guía de SEDECO): lunes a viernes hasta las 18:00,
 * sábados hasta las 12:00; domingos y feriados no se envía.
 */
const HORA_FIN_SEMANA = "18:00";
const HORA_FIN_SABADO = "12:00";

const pad2 = (n: number) => String(n).padStart(2, "0");
const utc = (fecha: string) => new Date(`${fecha}T12:00:00Z`);
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
const sumarDias = (fecha: string, n: number) => ymd(new Date(utc(fecha).getTime() + n * 86400000));

/** Domingo de Pascua (algoritmo de Gauss/Butcher). */
function pascua(anio: number): string {
  const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${anio}-${pad2(mes)}-${pad2(dia)}`;
}

/** Feriados nacionales de Paraguay en su fecha de calendario (los traslados por decreto no están). */
const FERIADOS_FIJOS = ["01-01", "03-01", "05-01", "05-14", "05-15", "06-12", "08-15", "09-29", "12-08", "12-25"];

export function esFeriado(fecha: string): boolean {
  if (FERIADOS_FIJOS.includes(fecha.slice(5))) return true;
  const p = pascua(Number(fecha.slice(0, 4)));
  return fecha === sumarDias(p, -3) || fecha === sumarDias(p, -2); // Jueves y Viernes Santo
}

/** ¿Ese día se puede enviar? (lunes a sábado, no feriado) */
export function esDiaDeEnvio(fecha: string): boolean {
  return utc(fecha).getUTCDay() !== 0 && !esFeriado(fecha);
}

function horaFinDe(fecha: string): string {
  return utc(fecha).getUTCDay() === 6 ? HORA_FIN_SABADO : HORA_FIN_SEMANA;
}

/** Los domingos/feriados seguidos justo antes de `fecha` (del más cercano al más lejano). */
function diasSinEnvioAntes(fecha: string): string[] {
  const out: string[] = [];
  for (let d = sumarDias(fecha, -1); !esDiaDeEnvio(d) && out.length < 10; d = sumarDias(d, -1)) out.push(d);
  return out;
}

/** Los domingos/feriados seguidos justo después de `fecha`. */
function diasSinEnvioDespues(fecha: string): string[] {
  const out: string[] = [];
  for (let d = sumarDias(fecha, 1); !esDiaDeEnvio(d) && out.length < 10; d = sumarDias(d, 1)) out.push(d);
  return out;
}

/**
 * Día en que sale realmente un aviso programado para `fecha`: si cae domingo o feriado pasa al
 * siguiente día de envío; el aviso de corte se adelanta al anterior (tiene que llegar antes del corte).
 */
export function diaEfectivo(fecha: string, tipo: TipoAviso): string {
  let d = fecha;
  for (let i = 0; i < 10 && !esDiaDeEnvio(d); i++) d = sumarDias(d, tipo === "mora" ? -1 : 1);
  return d;
}
/** Cuánto dura como máximo una tanda de envío; el cron vuelve a llamar cada 15 minutos y sigue. */
const DURACION_TANDA_MS = 13.5 * 60 * 1000;
/** Evita dos tandas a la vez en este proceso. */
let tandaEnCurso = false;

function horaPy(now: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "America/Asuncion", hour: "2-digit", minute: "2-digit", hour12: false }).format(now).replace(/^24/, "00");
}

/** ¿Ese día se envía de verdad? */
export function envioActivoEn(cfg: Pick<ConfigRecordatorios, "envio_activo" | "activo_desde">, fecha: string): boolean {
  return cfg.envio_activo && !!cfg.activo_desde && fecha >= cfg.activo_desde;
}

/**
 * Qué avisos tocan en `fecha` según los días configurados. En domingo o feriado no toca ninguno:
 * los de esos días salen el siguiente día de envío (el aviso de corte, el anterior).
 */
export function tiposDeFecha(cfg: ConfigRecordatorios, fecha: string): TipoAviso[] {
  if (!esDiaDeEnvio(fecha)) return [];
  const dia = (f: string) => Number(f.slice(8, 10));
  const hoyYAntes = [fecha, ...diasSinEnvioAntes(fecha)].map(dia);
  const hoyYDespues = [fecha, ...diasSinEnvioDespues(fecha)].map(dia);
  const tipos: TipoAviso[] = [];
  if (hoyYAntes.includes(cfg.dia_emision)) tipos.push("emision");
  if (hoyYAntes.includes(cfg.dia_recordatorio)) tipos.push("recordatorio");
  if (cfg.avisar_vencimiento) tipos.push("vencimiento");
  if (hoyYDespues.includes(cfg.dia_aviso_corte)) tipos.push("mora");
  return tipos;
}
/** Lo que correspondería avisar en `fecha`. Solo lee. */
export async function calcularCorrida(schemaRaw: string, empresaId: string, cfg: ConfigRecordatorios, fecha: string): Promise<FilaCorrida[]> {
  const tipos = tiposDeFecha(cfg, fecha);
  if (tipos.length === 0) return [];
  const vista = await armarVistaPrevia(schemaRaw, empresaId, fecha, cfg, true);
  return tipos.flatMap((tipo) =>
    vista[tipo].map((a): FilaCorrida => ({
      fecha,
      tipo,
      cliente_id: a.cliente_id,
      cliente: a.cliente,
      destino: a.destino.tipo === "grupo" ? `Grupo · ${a.destino.nombre}` : a.destino.nombre,
      telefono: a.destino.telefono,
      jid: a.destino.tipo === "grupo" ? (a.destino.jid ?? null) : a.destino.telefono ? `${a.destino.telefono}@s.whatsapp.net` : null,
      total: a.total,
      cuotas: a.facturas.length,
      estado: a.estado === "listo" ? "simulado" : "omitido",
      motivo: MOTIVO[a.estado],
      mensaje: a.mensaje,
    }))
  );
}

export type ResultadoCorrida = { fecha: string; modo: "simulacion" | "envio"; estado: string; nuevos: number; enviados: number; errores: number; pendientes: number };

export async function registrarCorridaDelDia(
  schemaRaw: string,
  empresaId: string,
  ahora: Date,
  enviar: (puente: string, digitos: string, texto: string, jid: string) => Promise<{ ok: boolean; waMessageId?: string | null; error?: string }>
): Promise<ResultadoCorrida> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const fecha = hoyAsuncionYmd(ahora);
  const cfg = await leerConfig(schema, empresaId);
  const activo = envioActivoEn(cfg, fecha);
  const base: ResultadoCorrida = { fecha, modo: activo ? "envio" : "simulacion", estado: "ok", nuevos: 0, enviados: 0, errores: 0, pendientes: 0 };
  const hora = horaPy(ahora);
  if (hora < cfg.hora_envio) return { ...base, estado: "antes_de_hora" };

  const filas = await calcularCorrida(schema, empresaId, cfg, fecha);
  const t = quoteSchemaTable(schema, "cobranza_recordatorio_envios");

  // 1) Anotar lo del día (una sola vez por aviso y cliente).
  for (const f of filas) {
    const estado: EstadoEnvio = f.estado === "omitido" ? "omitido" : activo && f.jid ? "pendiente" : activo ? "omitido" : "simulado";
    const motivo = estado === "omitido" && !f.motivo ? "Sin destino válido" : f.motivo;
    const r = await pool().query(
      `INSERT INTO ${t} (empresa_id, fecha, tipo, cliente_id, cliente, destino, telefono, jid, total, cuotas, estado, motivo, mensaje)
       VALUES ($1::uuid, $2::date, $3, $4::uuid, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (empresa_id, fecha, tipo, cliente_id) DO NOTHING`,
      [empresaId, f.fecha, f.tipo, f.cliente_id, f.cliente, f.destino, f.telefono, f.jid, f.total, f.cuotas, estado, motivo, f.mensaje]
    );
    base.nuevos += r.rowCount ?? 0;
  }
  if (!activo) return base;

  // 2) Enviar los pendientes de hoy. Se hace en segundo plano (la pausa entre mensajes puede
  //    ser de minutos): el cron no espera, y la próxima llamada continúa donde quedó.
  const pendientes = Number(
    (await pool().query(`SELECT count(*)::int AS n FROM ${t} WHERE empresa_id = $1::uuid AND fecha = $2::date AND estado = 'pendiente'`, [empresaId, fecha])).rows[0]?.n ?? 0
  );
  if (hora >= horaFinDe(fecha)) return { ...base, estado: "fuera_de_horario", pendientes };
  if (pendientes === 0) return base;
  if (tandaEnCurso) return { ...base, estado: "enviando", pendientes };

  tandaEnCurso = true;
  void enviarTanda(schema, empresaId, fecha, enviar)
    .catch((e) => console.error("[recordatorios] tanda", e instanceof Error ? e.message : e))
    .finally(() => {
      tandaEnCurso = false;
    });
  return { ...base, estado: "enviando", pendientes };
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Envía los avisos pendientes del día de a uno, respetando la pausa configurada desde el último
 * envío (aunque lo haya hecho una tanda anterior). Corta al llegar la hora de fin, si se pausan
 * los envíos desde la pantalla o cuando se acaba el tiempo de la tanda.
 */
async function enviarTanda(
  schema: string,
  empresaId: string,
  fecha: string,
  enviar: (puente: string, digitos: string, texto: string, jid: string) => Promise<{ ok: boolean; waMessageId?: string | null; error?: string }>
): Promise<void> {
  const t = quoteSchemaTable(schema, "cobranza_recordatorio_envios");
  const fin = Date.now() + DURACION_TANDA_MS;
  const puente = await puenteWhatsappCobranzas(schema, empresaId);
  let ultimoIntento = 0;

  while (Date.now() < fin) {
    // Config fresca en cada vuelta: respeta "Pausar envíos" y cambios de pausa al instante.
    const cfg = await leerConfig(schema, empresaId);
    if (!envioActivoEn(cfg, fecha) || hoyAsuncionYmd(new Date()) !== fecha || horaPy(new Date()) >= horaFinDe(fecha)) return;

    const { rows: u } = await pool().query(`SELECT max(enviado_at) AS ultimo FROM ${t} WHERE empresa_id = $1::uuid AND fecha = $2::date`, [empresaId, fecha]);
    const ultimo = Math.max(ultimoIntento, u[0]?.ultimo ? new Date(u[0].ultimo as string).getTime() : 0);
    const espera = ultimo + cfg.pausa_segundos * 1000 - Date.now();
    if (espera > 0) {
      if (Date.now() + espera >= fin) return; // lo toma la próxima llamada del cron
      await dormir(espera);
      continue; // volver a validar todo después de esperar
    }

    // Tomar un pendiente: si otra tanda ya lo tomó, no devuelve nada.
    const { rows: tomadas } = await pool().query(
      `UPDATE ${t} SET estado = 'enviando'
        WHERE id = (SELECT id FROM ${t} WHERE empresa_id = $1::uuid AND fecha = $2::date AND estado = 'pendiente' ORDER BY created_at, cliente LIMIT 1)
          AND estado = 'pendiente'
        RETURNING id::text AS id, tipo, cliente_id::text AS cliente_id`,
      [empresaId, fecha]
    );
    const p = tomadas[0] as { id: string; tipo: string; cliente_id: string } | undefined;
    if (!p) return;

    // Volver a calcular: si pagó, cargó una promesa o quedó sin destino, no se le envía.
    const f = (await calcularCorrida(schema, empresaId, cfg, fecha)).find((x) => x.tipo === p.tipo && x.cliente_id === p.cliente_id);
    if (!f || f.estado === "omitido" || !f.jid) {
      await pool().query(`UPDATE ${t} SET estado = 'omitido', motivo = $2 WHERE id = $1::uuid`, [p.id, f?.motivo ?? "Ya no tenía la cuota pendiente al momento de enviar"]);
      continue;
    }

    ultimoIntento = Date.now();
    let res: { ok: boolean; waMessageId?: string | null; error?: string };
    try {
      res = await enviar(puente, f.jid.split("@")[0]!, f.mensaje, f.jid);
    } catch (e) {
      res = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    if (res.ok) {
      await pool().query(
        `UPDATE ${t} SET estado = 'enviado', enviado_at = now(), wa_message_id = $2, mensaje = $3, destino = $4, telefono = $5, jid = $6, total = $7, cuotas = $8, motivo = NULL WHERE id = $1::uuid`,
        [p.id, res.waMessageId ?? null, f.mensaje, f.destino, f.telefono, f.jid, f.total, f.cuotas]
      );
    } else {
      await pool().query(`UPDATE ${t} SET estado = 'error', motivo = $2 WHERE id = $1::uuid`, [p.id, (res.error ?? "WhatsApp no aceptó el mensaje").slice(0, 300)]);
    }
  }
}
/** Activa o pausa el envío real. Al activar, `desde` es el primer día en que se envía. */
export async function cambiarEnvio(schemaRaw: string, empresaId: string, activo: boolean, desde: string | null, usuarioId: string): Promise<void> {
  const t = quoteSchemaTable(assertAllowedChatDataSchema(schemaRaw), "cobranza_recordatorios_config");
  const r = await pool().query(
    `UPDATE ${t} SET envio_activo = $2, activo_desde = CASE WHEN $2 THEN $3::date ELSE activo_desde END, updated_at = now(), updated_by = $4::uuid WHERE empresa_id = $1::uuid`,
    [empresaId, activo, desde, usuarioId]
  );
  if ((r.rowCount ?? 0) === 0) throw new RecordatorioError("Primero guardá la configuración.");
}

/** Lo registrado en los últimos `dias` días, lo más nuevo primero. */
export async function leerHistorial(schemaRaw: string, empresaId: string, dias = 45): Promise<FilaCorrida[]> {
  const t = quoteSchemaTable(assertAllowedChatDataSchema(schemaRaw), "cobranza_recordatorio_envios");
  const { rows } = await pool().query(
    `SELECT fecha::text AS fecha, tipo, cliente_id::text AS cliente_id, cliente, destino, telefono, jid, total, cuotas, estado, motivo, mensaje
       FROM ${t}
      WHERE empresa_id = $1::uuid AND fecha >= (now() AT TIME ZONE 'America/Asuncion')::date - $2::int
      ORDER BY fecha DESC, tipo, total DESC
      LIMIT 800`,
    [empresaId, dias]
  );
  return (rows as Record<string, unknown>[]).map((r) => ({
    fecha: String(r.fecha).slice(0, 10),
    tipo: r.tipo as TipoAviso,
    cliente_id: String(r.cliente_id),
    cliente: String(r.cliente ?? ""),
    destino: String(r.destino ?? ""),
    telefono: (r.telefono as string | null) ?? null,
    jid: (r.jid as string | null) ?? null,
    total: Number(r.total) || 0,
    cuotas: Number(r.cuotas) || 0,
    estado: String(r.estado) as EstadoEnvio,
    motivo: (r.motivo as string | null) ?? null,
    mensaje: String(r.mensaje ?? ""),
  }));
}
