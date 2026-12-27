"use client";

/**
 * Chat interno del equipo.
 *
 * Dos paneles: la bandeja de salas a la izquierda y la conversación a la
 * derecha. Los mensajes nuevos llegan por Realtime sobre `chat_interno_mensajes`,
 * el mismo mecanismo que ya usan Conversaciones y la tarjeta de proyecto.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Copy,
  Info,
  Pin,
  PinOff,
  Star,
  StarOff,
  Download,
  ExternalLink,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileSpreadsheet,
  FileType,
  FileVideo,
  Pause,
  Play,
  Crown,
  UserMinus,
  UserPlus,
  MessagesSquare,
  ChevronLeft,
  FileText,
  ImageIcon,
  Link2,
  PanelRight,
  Loader2,
  Mic,
  Paperclip,
  Headphones,
  Pencil,
  Plus,
  Eye,
  Reply,
  Search,
  Send,
  Balloon,
  Smile,
  Square,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import {
  CANAL_AVISOS,
  EVENTO_CHAT_LEIDO,
  EVENTO_CHAT_NOVEDAD,
} from "@/components/layout/ChatPestanaBadge";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { BotonFondoChat, useFondoChat } from "./fondo-chat";
import PerfilModal from "./PerfilModal";
import CamaraModal from "./CamaraModal";
import { autenticarRealtime } from "@/lib/realtime/autenticar";
import { inicialesNombre, nombreCapitular, nombreCorto } from "@/lib/format/nombres";

type Sala = {
  id: string;
  tipo: string;
  nombre: string;
  miembros: number;
  miembros_nombres: string[];
  ultimo_mensaje_at: string | null;
  no_leidos: number;
  vista_previa: string;
  vista_previa_autor: string;
  /** El último mensaje es mío: la bandeja muestra sus tildes de enviado / leído. */
  vista_previa_propia?: boolean;
  vista_previa_destinatarios?: number;
  vista_previa_leido_por?: number;
  /** La cara de la otra persona en un directo, o la foto del grupo. */
  avatar_url: string | null;
  descripcion: string | null;
  /** Cargo de la otra persona, o cuántos son: se muestra si no hay mensajes. */
  subtitulo: string;
  /** Mi rol EN ESTA sala: sólo un `admin` edita el grupo. */
  mi_rol: string;
  /** En un directo: la otra persona cumple años hoy. */
  cumple_hoy?: boolean;
  /** En un directo: la otra persona (para abrir su perfil). */
  otro_usuario_id?: string | null;
  /** En un directo: lo último que hizo la otra persona (usar el ERP o leer). */
  otro_activo_at?: string | null;
};

/** "En línea" si estuvo activa en los últimos 2 minutos; si no, hace cuánto. */
function estadoActividad(iso: string | null | undefined): { enLinea: boolean; texto: string } | null {
  if (!iso) return null;
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (min < 2) return { enLinea: true, texto: "En línea" };
  if (min < 60) return { enLinea: false, texto: `activo hace ${min} min` };
  const h = Math.floor(min / 60);
  if (h < 24) return { enLinea: false, texto: `activo hace ${h} h` };
  const d = new Date(iso);
  const ayer = new Date();
  ayer.setDate(ayer.getDate() - 1);
  const hora = d.toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === ayer.toDateString()) return { enLinea: false, texto: `activo ayer a las ${hora}` };
  return { enLinea: false, texto: `activo el ${d.toLocaleDateString("es-PY", { day: "numeric", month: "short" })}` };
}

type Adjunto = {
  path: string;
  nombre: string;
  mime_type: string;
  size_bytes: number;
  clase: "audio" | "imagen" | "video" | "archivo";
  url?: string | null;
};

type TipoAdjunto = "imagen" | "video" | "audio" | "pdf" | "archivo";

/**
 * Qué es un adjunto, mirando su mime y no la `clase` guardada.
 *
 * Los mensajes viejos se guardaron cuando "video" todavía no existía como
 * categoría: deducirlo en cada render hace que también ellos se vean bien, sin
 * tener que reescribir nada en la base.
 */
function tipoDe(a: { mime_type?: string | null; nombre?: string | null }): TipoAdjunto {
  const mime = (a.mime_type ?? "").toLowerCase();
  if (mime.startsWith("image/")) return "imagen";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime === "application/pdf" || (a.nombre ?? "").toLowerCase().endsWith(".pdf")) return "pdf";
  return "archivo";
}

/** Se abre dentro del chat, sin descargar nada. */
function seVeEnGrande(a: { mime_type?: string | null; nombre?: string | null }): boolean {
  const t = tipoDe(a);
  return t === "imagen" || t === "video" || t === "pdf";
}

/**
 * El ícono y el color de un archivo, por su tipo.
 *
 * Un PDF rojo y una planilla verde se reconocen antes de leer el nombre, que
 * además suele venir cortado.
 */
function pintaDeArchivo(a: { mime_type?: string | null; nombre?: string | null }): {
  Icono: LucideIcon;
  color: string;
  fondo: string;
} {
  const nombre = (a.nombre ?? "").toLowerCase();
  const mime = (a.mime_type ?? "").toLowerCase();
  const term = (...ext: string[]) => ext.some((e) => nombre.endsWith(e));

  if (tipoDe(a) === "pdf") return { Icono: FileText, color: "#DC2626", fondo: "#FEE2E2" };
  if (term(".xlsx", ".xls", ".csv") || mime.includes("spreadsheet"))
    return { Icono: FileSpreadsheet, color: "#15803D", fondo: "#DCFCE7" };
  if (term(".doc", ".docx") || mime.includes("wordprocessing"))
    return { Icono: FileType, color: "#1D4ED8", fondo: "#DBEAFE" };
  if (term(".zip", ".rar", ".7z", ".tar", ".gz"))
    return { Icono: FileArchive, color: "#B45309", fondo: "#FEF3C7" };
  if (tipoDe(a) === "video") return { Icono: FileVideo, color: "#7C3AED", fondo: "#EDE9FE" };
  if (tipoDe(a) === "audio") return { Icono: FileAudio, color: "#0E7490", fondo: "#CFFAFE" };
  return { Icono: FileIcon, color: "#475569", fondo: "#E2E8F0" };
}

type Cita = { autor: string; texto: string | null };

/** Un adjunto ya compartido, visto desde el panel de archivos. */
type ItemArchivo = {
  path: string;
  nombre: string;
  mime_type: string;
  size_bytes: number;
  url: string | null;
  autor: string;
  created_at: string;
};

type ItemEnlace = {
  url: string;
  dominio: string;
  autor: string;
  created_at: string;
};

type Biblioteca = {
  imagenes: ItemArchivo[];
  audios: ItemArchivo[];
  archivos: ItemArchivo[];
  enlaces: ItemEnlace[];
  truncado: boolean;
};

type Mensaje = {
  id: string;
  usuario_id: string | null;
  autor: string;
  autor_avatar: string | null;
  texto: string | null;
  adjuntos: Adjunto[];
  created_at: string;
  editado_at: string | null;
  eliminado: boolean;
  propio: boolean;
  responde_a: string | null;
  cita: Cita | null;
  reacciones: Record<string, string[]>;
  /** Los mismos emojis, pero con nombres: una reaccion anonima no dice nada. */
  reacciones_nombres: Record<string, string[]>;
  /** Y con cara: en la pastilla se ve quién reaccionó sin abrir nada. */
  reacciones_avatares: Record<string, (string | null)[]>;
  /** El visto, sólo en lo propio: cuántos de cuántos ya lo leyeron. */
  leido_por: number;
  destinatarios: number;
  leido_por_nombres: string[];
  menciones: string[];
  /** Fijado arriba de la conversación (lo ven todos). */
  fijado?: boolean;
  /** Lo destaqué yo (es personal). */
  destacado?: boolean;
  /** Pintado al instante, todavia sin respuesta del servidor. */
  pendiente?: boolean;
};

/** Lista corta a propósito: se lee de un vistazo, un selector completo no. */
const EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

/** Todas las reacciones posibles (el "+" del menú). La misma lista valida el servidor. */
const EMOJIS_REACCION = [
  "👍", "❤️", "😂", "😮", "😢", "🙏", "🎉", "👀", "🔥", "👏", "💯", "✅",
  "🙌", "😍", "🤔", "😅", "🥳", "💪", "👌", "😎", "🤝", "⭐", "🙈", "😡",
];

/** Lo fijado que se muestra arriba de la conversación. */
type Fijado = { id: string; autor: string; texto: string; created_at: string };

/** Valor de `busca` que significa "mis destacados" en vez de un texto a buscar. */
const VISTA_DESTACADOS = "__destacados__";

/** Un enlace web dentro de un mensaje: http(s)://… o www.… */
const RE_ENLACE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

/**
 * El texto de un mensaje con los enlaces que se pueden tocar. Se abren en otra pestaña para no
 * perder la conversación. Los signos de puntuación del final ("mirá esto: https://x.com.") no
 * entran en el enlace.
 */
function TextoConEnlaces({
  texto,
  propio,
  menciones = [],
  onMencion,
}: {
  texto: string;
  propio: boolean;
  /** Quienes están en la sala, con el nombre tal como se escribe después del @. */
  menciones?: { nombre: string; id: string }[];
  /** Tocar una mención abre el perfil de esa persona. */
  onMencion?: (usuarioId: string) => void;
}) {
  // Las menciones (@Nombre Apellido) se pintan aparte para que se vea a quién se le habla.
  const idDe = new Map(menciones.filter((x) => x.nombre && x.nombre !== "—").map((x) => [x.nombre, x.id]));
  const nombres = [...idDe.keys()].sort((a, b) => b.length - a.length);
  if (nombres.length === 0 || !texto.includes("@")) return <>{conEnlaces(texto, propio, "t")}</>;
  const re = new RegExp(`@(?:${nombres.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  const partes: React.ReactNode[] = [];
  let desde = 0;
  for (const m of texto.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > desde) partes.push(...conEnlaces(texto.slice(desde, i), propio, `t${desde}`));
    const id = idDe.get(m[0].slice(1));
    partes.push(
      <span
        key={`m${i}`}
        role={id && onMencion ? "button" : undefined}
        title={id && onMencion ? "Ver perfil" : undefined}
        onClick={(e) => {
          if (!id || !onMencion) return;
          e.stopPropagation();
          onMencion(id);
        }}
        className={`rounded bg-blue-100 px-1 font-semibold text-blue-700 ${id && onMencion ? "cursor-pointer hover:bg-blue-200" : ""}`}
      >
        {m[0]}
      </span>
    );
    desde = i + m[0].length;
  }
  if (desde < texto.length) partes.push(...conEnlaces(texto.slice(desde), propio, `t${desde}`));
  return <>{partes}</>;
}

function conEnlaces(texto: string, propio: boolean, clave: string): React.ReactNode[] {
  const partes: React.ReactNode[] = [];
  let desde = 0;
  for (const m of texto.matchAll(RE_ENLACE)) {
    let url = m[0];
    const sobra = url.match(/[.,;:!?)\]]+$/)?.[0] ?? "";
    if (sobra) url = url.slice(0, -sobra.length);
    const i = m.index ?? 0;
    if (i > desde) partes.push(texto.slice(desde, i));
    partes.push(
      <a
        key={`${clave}-a${i}`}
        href={url.startsWith("www.") ? `https://${url}` : url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={`break-all underline underline-offset-2 ${propio ? "text-[#2F6E71]" : "text-sky-700"} hover:opacity-80`}
      >
        {url}
      </a>
    );
    desde = i + url.length;
  }
  if (desde < texto.length) partes.push(texto.slice(desde));
  return partes;
}

/** Tope de alto del cuadro de escribir: unas ocho líneas. */
const ALTO_MAX_CUADRO = 204;

/** Los emojis del cuadro de escribir, por grupo. */
const EMOJIS_CUADRO: { titulo: string; lista: string[] }[] = [
  {
    titulo: "Caras",
    lista: "😀 😃 😄 😁 😆 😅 😂 🤣 🙂 😉 😊 😇 🥰 😍 😘 😋 😜 🤪 🤗 🤭 🤔 🤨 😐 😶 🙄 😏 😬 😴 🤤 😷 🤒 🤯 🥳 😎 🤓 😕 😟 😮 😳 🥺 😢 😭 😱 😤 😡 🤬 💀 🤡".split(" "),
  },
  {
    titulo: "Gestos",
    lista: "👍 👎 👌 ✌️ 🤞 🤟 🤙 👊 ✊ 👏 🙌 🤝 🙏 💪 👋 🫶 👀 🫡 🤷 🤦 🙋 💁".split(" "),
  },
  {
    titulo: "Cosas",
    lista: "❤️ 🧡 💛 💚 💙 💜 🖤 💔 🔥 ✨ ⭐ 🎉 🎁 🎂 🏆 💯 ✅ ❌ ⚠️ ❓ ❗ 💡 📌 📎 📅 ⏰ 💰 💸 📈 📉 🚀 ☕ 🍕 🍺 🧉".split(" "),
  },
];

/**
 * Fondo de la conversación.
 *
 * Un gris plano deja los globos flotando sin apoyo y cansa la vista en una
 * pantalla que se mira todo el día. Un patrón muy tenue da profundidad y hace
 * que el blanco de los globos se lea como blanco. Va en un `data:` URI para no
 * sumar un pedido de red por una textura.
 */
/**
 * El globo de lo propio: el color del sistema que eligió cada uno, muy aclarado (ver
 * `.chat-globo-propio` en globals.css). Sin elegir nada es un turquesa muy claro.
 */
const GLOBO_PROPIO = "chat-globo-propio";

type UsuarioOpcion = { id: string; nombre: string; area: string; avatar_url: string | null };

type Perfil = {
  usuario_id: string;
  nombre: string;
  nombre_catalogo: string;
  avatar_url: string | null;
  /** Mi cumpleaños: día y mes, sin año. */
  cumple_mes?: number | null;
  cumple_dia?: number | null;
  /** Falso mientras la base no tenga dónde guardarlo. */
  cumple_disponible?: boolean;
  /** Quiénes de la empresa cumplen hoy (puedo ser yo). */
  cumplen_hoy?: { id: string; nombre: string }[];
};

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS_DEL_MES = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

type MiembroSala = {
  usuario_id: string;
  nombre: string;
  avatar_url: string | null;
  rol: string;
  propio: boolean;
};

/**
 * La cara de una persona: la foto si la cargó, y si no las iniciales de color.
 *
 * Las iniciales no son un placeholder a la espera de la foto — son la identidad
 * por defecto, siempre presentes y siempre legibles.
 */
function Avatar({
  nombre,
  url,
  size = 36,
  icono,
}: {
  nombre: string;
  url?: string | null;
  size?: number;
  icono?: React.ReactNode;
}) {
  const c = colorDe(nombre);
  const px = `${size}px`;
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={nombre}
        style={{ width: px, height: px }}
        className="shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span
      // Color pleno y no una base translúcida: sobre el patrón del fondo, un
      // avatar semitransparente se lava y deja de leerse como una persona.
      style={{ width: px, height: px, background: c, fontSize: size * 0.36 }}
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-white"
    >
      {icono ?? inicialesNombre(nombre)}
    </span>
  );
}

const COLORES = ["#4FAEB2", "#8b5cf6", "#f59e0b", "#ec4899", "#22c55e", "#0ea5e9"];
function colorDe(texto: string): string {
  let h = 0;
  for (let i = 0; i < texto.length; i++) h = (h * 31 + texto.charCodeAt(i)) >>> 0;
  return COLORES[h % COLORES.length];
}

function hora(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime())
    ? d.toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit" })
    : "";
}

/** Para la bandeja: "14:32" si es de hoy, "Ayer", o "23 ago". */
function fechaCorta(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const hoy = new Date();
  const ayer = new Date(hoy.getTime() - 86400000);
  const mismo = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (mismo(d, hoy)) return hora(iso);
  if (mismo(d, ayer)) return "Ayer";
  return d.toLocaleDateString("es-PY", { day: "2-digit", month: "short" });
}

function diaLabel(iso: string): string {
  const d = new Date(iso);
  const hoy = new Date();
  const ayer = new Date(hoy.getTime() - 86400000);
  const mismo = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (mismo(d, hoy)) return "Hoy";
  if (mismo(d, ayer)) return "Ayer";
  return d.toLocaleDateString("es-PY", { day: "2-digit", month: "long" });
}

/**
 * Resumen barato de la lista, para saber si cambió algo.
 *
 * Incluye lo que se ve: el id, si se editó o borró, las reacciones y el visto.
 * Comparar los objetos enteros sería más caro que volver a renderizar.
 */
type Yo = { id: string; nombre: string; foto: string | null };

/**
 * El mensaje con mi reacción `emoji` puesta (`quiero`) o sacada. Si ya está como se pide,
 * devuelve el mismo mensaje. Lo usan el clic (para pintar al instante) y cada refresco (para
 * que una respuesta vieja del servidor no borre lo que acabo de tocar).
 */
function conMiReaccion(m: Mensaje, emoji: string, yo: Yo, quiero: boolean): Mensaje {
  const quienes = m.reacciones[emoji] ?? [];
  const lugar = quienes.indexOf(yo.id);
  if ((lugar !== -1) === quiero) return m;

  const reacciones = { ...m.reacciones };
  const nombres = { ...m.reacciones_nombres };
  const caras = { ...m.reacciones_avatares };
  if (quiero) {
    reacciones[emoji] = [...quienes, yo.id];
    nombres[emoji] = [...(nombres[emoji] ?? []), yo.nombre];
    caras[emoji] = [...(caras[emoji] ?? []), yo.foto];
  } else if (quienes.length === 1) {
    delete reacciones[emoji];
    delete nombres[emoji];
    delete caras[emoji];
  } else {
    const sin = <T,>(lista: T[] | undefined) => (lista ?? []).filter((_, k) => k !== lugar);
    reacciones[emoji] = sin(quienes);
    nombres[emoji] = sin(nombres[emoji]);
    caras[emoji] = sin(caras[emoji]);
  }
  return { ...m, reacciones, reacciones_nombres: nombres, reacciones_avatares: caras };
}

function firmaDeMensajes(ms: Mensaje[]): string {
  // `destinatarios` va en la firma: el mensaje propio nace con 0 (optimista) y
  // el servidor trae el número real. Sin esto el refresco se descartaba por
  // "igual" y las tildes no aparecían hasta que el otro lo leía.
  return ms
    .map(
      (m) =>
        `${m.id}|${m.editado_at ?? ""}|${m.eliminado ? 1 : 0}|${m.fijado ? 1 : 0}|${m.destacado ? 1 : 0}|${m.leido_por}|${m.destinatarios}|${JSON.stringify(
          m.reacciones
        )}`
    )
    .join(",");
}

function pesoLegible(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * `mobile`: en pantalla chica los dos paneles no entran uno al lado del otro,
 * así que se muestra uno por vez — la bandeja, o la conversación con un botón
 * para volver. Misma lógica, otro esqueleto: duplicar el componente sería
 * duplicar también cada arreglo futuro.
 */
/**
 * El visto de un mensaje propio.
 *
 * Como en WhatsApp: mientras sale, "enviando…" (lo pone el globo, acá no se
 * llega). Ya guardado, dos tildes grises: el mensaje está entregado aunque el
 * otro todavía no haya abierto el ERP. Dos en azul = lo leyeron todos. En un
 * grupo, quién lo leyó y cuántos faltan va en el título del tilde.
 */
function Visto({
  leidoPor,
  destinatarios,
  nombres,
  sobreColor = false,
}: {
  leidoPor: number;
  destinatarios: number;
  nombres: string[];
  /** Sobre el fondo de color de la fila elegida en la bandeja: tonos claros para que se lean. */
  sobreColor?: boolean;
}) {
  if (destinatarios === 0) return null;
  const todos = leidoPor >= destinatarios;
  const titulo =
    leidoPor === 0
      ? "Enviado · todavía no lo leyó nadie"
      : `Leído por ${nombres.map((n) => nombreCorto(n)).join(", ")}${
          todos ? "" : ` · faltan ${destinatarios - leidoPor}`
        }`;
  return (
    <span title={titulo} className="inline-flex translate-y-[2px] align-baseline">
      <CheckCheck
        className={`h-3.5 w-3.5 ${
          sobreColor
            ? todos ? "text-[#A8E4FF]" : "text-white/60"
            : todos ? "text-[#2F9BD8]" : "text-slate-400"
        }`}
        strokeWidth={2.5}
      />
    </span>
  );
}

const mmss = (seg: number) => {
  const s = Math.max(0, Math.floor(seg));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const VELOCIDADES = [1, 1.5, 2];

/** 36 alturas (0–1) sacadas del texto: siempre las mismas para el mismo audio. */
function alturasDeBarras(semilla: string): number[] {
  let h = 2166136261;
  for (let i = 0; i < semilla.length; i++) h = Math.imul(h ^ semilla.charCodeAt(i), 16777619);
  const alturas: number[] = [];
  for (let i = 0; i < 36; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177) + i;
    const r = ((h >>> 0) % 1000) / 1000;
    alturas.push(0.28 + 0.72 * Math.abs(Math.sin(i * 0.55 + r * 2.4)) * (0.55 + 0.45 * r));
  }
  return alturas;
}

/**
 * Un audio dentro del globo: botón de reproducir, barritas que se van pintando con el avance
 * (se puede tocar en cualquier punto para saltar ahí), el tiempo y la velocidad. Reemplaza al
 * reproductor del navegador, que es gris, ancho y distinto en cada uno.
 */
function AudioMensaje({ src, onDescargar }: { src: string; onDescargar: () => void }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [sonando, setSonando] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [vel, setVel] = useState(0);

  // Alturas de las barritas: salen de la dirección del audio, así cada uno tiene su dibujo y
  // es siempre el mismo (no es la onda real: no se descarga ni se analiza el archivo).
  const barras = useMemo(() => alturasDeBarras(src), [src]);

  const avance = dur > 0 ? Math.min(1, t / dur) : 0;

  const alternar = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => setSonando(false));
    else a.pause();
  };

  const saltar = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = ref.current;
    if (!a || !(dur > 0)) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.min(dur, Math.max(0, ((e.clientX - r.left) / r.width) * dur));
    setT(a.currentTime);
  };

  const cambiarVelocidad = () => {
    const sig = (vel + 1) % VELOCIDADES.length;
    setVel(sig);
    if (ref.current) ref.current.playbackRate = VELOCIDADES[sig];
  };

  // Los audios grabados en el navegador a veces no traen su duración hasta sonar un rato.
  const tomarDuracion = () => {
    const d = ref.current?.duration ?? 0;
    if (Number.isFinite(d) && d > 0) setDur(d);
  };

  return (
    <div className="flex w-[300px] max-w-full items-center gap-2 py-0.5">
      <audio
        ref={ref}
        src={src}
        preload="metadata"
        onLoadedMetadata={tomarDuracion}
        onDurationChange={tomarDuracion}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
        onPlay={() => setSonando(true)}
        onPause={() => setSonando(false)}
        onEnded={() => { setSonando(false); setT(0); }}
        className="hidden"
      />
      <button
        type="button"
        onClick={alternar}
        aria-label={sonando ? "Pausar audio" : "Reproducir audio"}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#4FAEB2] text-white shadow-sm transition hover:bg-[#3F8E91] active:scale-95"
      >
        {sonando ? <Pause className="h-[18px] w-[18px] fill-white" /> : <Play className="ml-0.5 h-[18px] w-[18px] fill-white" />}
      </button>
      <div className="min-w-0 flex-1">
        <div
          onClick={saltar}
          role="slider"
          aria-label="Avance del audio"
          aria-valuemin={0}
          aria-valuemax={Math.round(dur)}
          aria-valuenow={Math.round(t)}
          tabIndex={-1}
          className={`flex h-7 items-center gap-[2px] ${dur > 0 ? "cursor-pointer" : ""}`}
        >
          {barras.map((alto, i) => (
            <span
              key={i}
              className={`w-[3px] flex-1 rounded-full transition-colors ${(i + 0.5) / barras.length <= avance ? "bg-[#3F8E91]" : "bg-slate-400/45"}`}
              style={{ height: `${Math.round(alto * 100)}%` }}
            />
          ))}
        </div>
        <div className="mt-0.5 flex items-center justify-between text-[10.5px] tabular-nums text-slate-500">
          <span>{sonando || t > 0 ? mmss(t) : dur > 0 ? mmss(dur) : "Audio"}</span>
          {dur > 0 && (sonando || t > 0) ? <span>{mmss(dur)}</span> : null}
        </div>
      </div>
      <button
        type="button"
        onClick={cambiarVelocidad}
        title="Velocidad"
        aria-label={`Velocidad ${VELOCIDADES[vel]}x`}
        className="shrink-0 rounded-full bg-black/[0.06] px-2 py-1 text-[10.5px] font-bold tabular-nums text-slate-600 transition hover:bg-black/10"
      >
        {VELOCIDADES[vel]}x
      </button>
      <button
        type="button"
        onClick={onDescargar}
        title="Descargar audio"
        aria-label="Descargar audio"
        className="shrink-0 rounded-full p-1.5 text-slate-500 transition hover:bg-black/[0.06] hover:text-slate-700"
      >
        <Download className="h-4 w-4" />
      </button>
    </div>
  );
}

/**
 * Un adjunto dentro del globo.
 *
 * Cada tipo se muestra como corresponde: la imagen y el video se ven ahí
 * mismo, el audio se escucha, y lo demás es una tarjeta con el ícono de su
 * clase. Mostrar todo como un enlace gris obliga a descargar para saber qué es.
 */
function Adjuntito({
  a,
  onVer,
  onDescargar,
}: {
  a: Adjunto;
  onVer: () => void;
  onDescargar: () => void;
}) {
  const tipo = tipoDe(a);

  if (tipo === "audio" && a.url) {
    return <AudioMensaje src={a.url} onDescargar={onDescargar} />;
  }

  if ((tipo === "imagen" || tipo === "video") && a.url) {
    return (
      // Las acciones aparecen encima al pasar el mouse, para no tapar la
      // imagen mientras se la mira.
      <div className="group/img relative inline-block overflow-hidden rounded-xl align-top">
        <button type="button" onClick={onVer} title="Ver más grande" className="block">
          {tipo === "imagen" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={a.url}
              alt={a.nombre}
              // Fondo blanco: una imagen con transparencia (un logo, un recorte) no deja ver el
              // color del globo por detrás.
              className="block max-h-72 w-auto max-w-full cursor-zoom-in rounded-xl bg-white object-contain sm:max-w-[320px]"
            />
          ) : (
            <span className="relative block">
              <video
                // `#t=1`: la miniatura es el cuadro del primer segundo. Muchos videos
                // arrancan en blanco o en negro y el primer cuadro no dice nada.
                src={`${a.url}#t=1`}
                muted
                playsInline
                // Sin `preload` el recuadro sale negro: hace falta un
                // fotograma para que se entienda qué video es.
                preload="metadata"
                className="block max-h-72 max-w-full rounded-xl bg-black sm:max-w-[320px]"
              />
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-900/55 text-white backdrop-blur-sm">
                  <Play className="ml-0.5 h-5 w-5 fill-white" />
                </span>
              </span>
            </span>
          )}
        </button>
        <span className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 transition-opacity group-hover/img:opacity-100">
          <a
            href={a.url}
            target="_blank"
            rel="noreferrer"
            title="Abrir en otra pestaña"
            className="rounded-lg bg-slate-900/60 p-1.5 text-white backdrop-blur-sm hover:bg-slate-900/80"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={onDescargar}
            title="Descargar"
            className="rounded-lg bg-slate-900/60 p-1.5 text-white backdrop-blur-sm hover:bg-slate-900/80"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>
    );
  }

  const { Icono, color, fondo } = pintaDeArchivo(a);
  const abrible = seVeEnGrande(a) && !!a.url;
  return (
    <div className="flex min-w-[240px] items-center gap-2.5 rounded-xl border border-black/[0.06] bg-white px-2.5 py-2 text-[12px] shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
      <button
        type="button"
        onClick={abrible ? onVer : onDescargar}
        title={abrible ? "Ver" : "Descargar"}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
        style={{ background: fondo, color }}
      >
        <Icono className="h-[18px] w-[18px]" />
      </button>
      <button
        type="button"
        onClick={abrible ? onVer : onDescargar}
        className="min-w-0 flex-1 text-left"
      >
        <span className="block truncate font-medium text-slate-700">{a.nombre}</span>
        <span className="block text-[10.5px] uppercase text-slate-400">
          {(a.nombre.split(".").pop() ?? "").slice(0, 5)} · {pesoLegible(a.size_bytes)}
        </span>
      </button>
      <a
        href={a.url ?? "#"}
        target="_blank"
        rel="noreferrer"
        title="Abrir en otra pestaña"
        className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-[#2F6E71]"
      >
        <ExternalLink className="h-4 w-4" />
      </a>
      <button
        type="button"
        onClick={onDescargar}
        title="Descargar"
        className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-[#2F6E71]"
      >
        <Download className="h-4 w-4" />
      </button>
    </div>
  );
}

const SIN_CONEXION = "No se pudo conectar. Revisá tu conexión y probá de nuevo.";

/**
 * Como `fetchWithSupabaseSession`, pero un corte de red vuelve como una
 * respuesta fallida con mensaje en vez de una excepción. Así cada acción cae en
 * su propio "no se pudo…" y el aviso se ve: antes la excepción se perdía y el
 * botón parecía no hacer nada.
 */
async function pedir(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetchWithSupabaseSession(url, init);
  } catch {
    return new Response(JSON.stringify({ success: false, error: SIN_CONEXION }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
}

export default function ChatInternoClient({ mobile = false }: { mobile?: boolean } = {}) {
  const [salas, setSalas] = useState<Sala[]>([]);
  // Con el permiso de supervisión aparece además la vista "Todos los chats" (solo lectura).
  const [esAdminChat, setEsAdminChat] = useState(false);
  useEffect(() => {
    let vivo = true;
    fetchWithSupabaseSession("/api/chat-interno/supervision?check=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (vivo && j?.data?.admin) setEsAdminChat(true);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  const [salaId, setSalaId] = useState<string | null>(null);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [cargandoSalas, setCargandoSalas] = useState(true);
  const [cargandoMsgs, setCargandoMsgs] = useState(false);
  /** Error al traer los mensajes de la sala abierta (con botón de reintentar). */
  const [errorMsgs, setErrorMsgs] = useState<string | null>(null);
  /** Hay mensajes más viejos que los que se ven. */
  const [hayMas, setHayMas] = useState(false);
  const [cargandoAnteriores, setCargandoAnteriores] = useState(false);
  /** Sala a la que pertenecen los mensajes en pantalla (null en la vista de búsqueda). */
  const salaDeMensajesRef = useRef<string | null>(null);
  /** Ya se pidieron páginas anteriores: el refresco no debe pisar `hayMas`. */
  const anterioresCargadosRef = useRef(false);
  /** Distancia al fondo antes de sumar mensajes viejos arriba, para no mover la vista. */
  const anclaScrollRef = useRef<number | null>(null);
  const listaRef = useRef<HTMLDivElement>(null);
  /** El scroll dispara muchos eventos seguidos: un solo pedido de anteriores a la vez. */
  const pidiendoAnterioresRef = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  const [acceso, setAcceso] = useState<"cargando" | "ok" | "denegado">("cargando");

  const [texto, setTexto] = useState("");
  const [emojisAbierto, setEmojisAbierto] = useState(false);
  /** Hay un archivo arrastrándose sobre la conversación. El contador evita el parpadeo al pasar por los hijos. */
  const [arrastrando, setArrastrando] = useState(false);
  const arrastreRef = useRef(0);
  /** Fondo de la conversación elegido por esta persona (liso, color o imagen propia). */
  const { estilo: estiloFondo } = useFondoChat();
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  /** Miniaturas locales de las imágenes por enviar (path → dirección del archivo en la máquina). */
  const [previas, setPrevias] = useState<Record<string, string>>({});
  /** Mensaje que se está respondiendo, o `null`. */
  const [citando, setCitando] = useState<Mensaje | null>(null);
  /** Mensaje en edición: su id y el texto en curso. */
  const [editando, setEditando] = useState<{ id: string; texto: string } | null>(null);
  /** Lo que estaba escrito en el cuadro antes de empezar a editar (vuelve al terminar). */
  const borradorAntesDeEditarRef = useRef<string | null>(null);
  const [busca, setBusca] = useState("");
  const [enBusqueda, setEnBusqueda] = useState(false);
  /** Menú del mensaje (la flechita): dónde se abre y si muestra todas las reacciones. */
  const [menuMsg, setMenuMsg] = useState<{ m: Mensaje; x: number; y: number; todos: boolean } | null>(null);
  /** "Info. del mensaje": quién lo leyó y cuándo se mandó. */
  const [infoMsg, setInfoMsg] = useState<Mensaje | null>(null);
  /** Mensajes fijados de la sala abierta (el más reciente primero). */
  const [fijados, setFijados] = useState<Fijado[]>([]);
  /** Cuál de los fijados se muestra en la barra (se van rotando al tocarla). */
  const [fijadoVer, setFijadoVer] = useState(0);
  /** Mensaje recién saltado, para resaltarlo un momento. */
  const [resaltado, setResaltado] = useState<string | null>(null);
  /** Mensaje al que se quiere saltar y que todavía no está cargado. */
  const saltarARef = useRef<{ id: string; intentos: number } | null>(null);
  /** Aviso corto abajo ("Copiado"). */
  const [aviso, setAviso] = useState<string | null>(null);
  /** El buscador se despliega: en reposo es un icono, no una caja siempre visible. */
  const [verBuscador, setVerBuscador] = useState(false);
  /** Panel lateral "Acerca del chat": `null` cerrado. */
  const [panel, setPanel] = useState<"archivos" | null>(null);
  const [biblioteca, setBiblioteca] = useState<Biblioteca | null>(null);
  const [cargandoBiblio, setCargandoBiblio] = useState(false);
  /** Qué tipo de archivos se ve en el panel de info; `null` = todo. */
  const [filtroBiblio, setFiltroBiblio] = useState<"archivos" | "imagenes" | "audios" | "enlaces" | null>(null);
  useEffect(() => setFiltroBiblio(null), [salaId]);
  const buscaRef = useRef<HTMLInputElement>(null);
  /** Temporizador del buscador: se espera a que deje de tipear. */
  const buscaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Contador de pedidos de mensajes, para descartar respuestas atrasadas. */
  const pedidoRef = useRef(0);
  /**
   * La vista abierta además de la conversación: una búsqueda o los destacados
   * (`VISTA_DESTACADOS`). Los refrescos de fondo vuelven a pedir ESA vista: antes
   * traían la conversación entera y la pisaban ("50 mensajes destacados").
   */
  const vistaRef = useRef<string | null>(null);
  /**
   * Mis reacciones recién tocadas (mensaje + emoji → puesta o sacada). Un refresco que salió
   * ANTES de que el servidor guardara el cambio vuelve con la versión vieja; sin esto el emoji
   * aparecía, se iba con ese refresco y volvía con el siguiente. Cada una se suelta cuando el
   * servidor ya dice lo mismo, o a los pocos segundos de confirmada.
   */
  const reaccionesMiasRef = useRef(new Map<string, { msgId: string; emoji: string; quiero: boolean; hasta: number }>());
  const yoRef = useRef<Yo | null>(null);
  /** Al abrir una conversación hay que ir al final, no quedarse en el principio. */
  const saltarAlFinalRef = useRef(true);
  /** Mi perfil: el nombre y la foto que ven los demás. */
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  useEffect(() => {
    yoRef.current = perfil?.usuario_id ? { id: perfil.usuario_id, nombre: perfil.nombre ?? "Yo", foto: perfil.avatar_url ?? null } : null;
  }, [perfil]);
  const fotoRef = useRef<HTMLInputElement>(null);
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  /** Filtro de la bandeja: busca en mis conversaciones Y entre las personas. */
  const [filtroBandeja, setFiltroBandeja] = useState("");
  const [directorio, setDirectorio] = useState<UsuarioOpcion[]>([]);
  /** Edición del grupo: `null` mientras no se esté editando. */
  const [editandoGrupo, setEditandoGrupo] = useState<{
    nombre: string;
    descripcion: string;
  } | null>(null);
  const [guardandoGrupo, setGuardandoGrupo] = useState(false);
  const fotoGrupoRef = useRef<HTMLInputElement>(null);
  const [subiendoFotoGrupo, setSubiendoFotoGrupo] = useState(false);
  /** Alta de integrantes: `null` cerrado. */
  const [sumando, setSumando] = useState<string | null>(null);
  const [tocandoMiembros, setTocandoMiembros] = useState(false);
  /** Edición de mi nombre en el chat: `null` mientras no se edita. */
  const [editandoNombre, setEditandoNombre] = useState<string | null>(null);
  /** El cumpleaños mientras se edita; `null` = cerrado. */
  const [editandoCumple, setEditandoCumple] = useState<{ mes: number; dia: number } | null>(null);
  /** Índice dentro de la galería de la conversación. `null` = visor cerrado. */
  const [viendoIdx, setViendoIdx] = useState<number | null>(null);
  /** Quién está escribiendo ahora mismo: nombre por usuario. */
  const [escribiendo, setEscribiendo] = useState<Record<string, string>>({});
  /** El canal de la sala abierta, para poder avisar por él. */
  const canalRef = useRef<RealtimeChannel | null>(null);
  /** Último aviso de "estoy escribiendo": se manda cada tanto, no por tecla. */
  const ultimoAvisoRef = useRef(0);
  /** Canal común, para avisar a quien NO tiene esta conversación abierta. */
  const avisosRef = useRef<RealtimeChannel | null>(null);
  const [abriendoDirecto, setAbriendoDirecto] = useState<string | null>(null);
  /** Perfil abierto en el modal (el mío o el de alguien), por id de usuario. */
  const [perfilVer, setPerfilVer] = useState<string | null>(null);
  /** Alto real disponible: se mide, no se adivina con un `calc` fijo. */
  const contRef = useRef<HTMLDivElement>(null);
  const [alto, setAlto] = useState<number | null>(null);
  /** Miembros de la sala abierta: alimentan el menú de menciones. */
  const [miembrosSala, setMiembrosSala] = useState<MiembroSala[]>([]);

  const [mencionados, setMencionados] = useState<{ id: string; nombre: string }[]>([]);
  const [consultaMencion, setConsultaMencion] = useState<string | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  /** Input aparte para la cámara del celular (`capture`). */
  const camaraInputRef = useRef<HTMLInputElement>(null);
  /** Menú del clip, como el de WhatsApp: documento, fotos y videos, cámara, audio. */
  const [adjMenu, setAdjMenu] = useState(false);
  /** Cámara de la computadora abierta. */
  const [camaraAbierta, setCamaraAbierta] = useState(false);
  const finRef = useRef<HTMLDivElement>(null);

  // --- Nuevo grupo / conversación -------------------------------------------
  const [modal, setModal] = useState(false);
  const [usuarios, setUsuarios] = useState<UsuarioOpcion[]>([]);
  const [nombreGrupo, setNombreGrupo] = useState("");
  const [descGrupo, setDescGrupo] = useState("");
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [buscaUsuario, setBuscaUsuario] = useState("");

  // --- Grabación de audio ----------------------------------------------------
  const [grabando, setGrabando] = useState(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  /** Segundos que lleva la grabación, para el cartel. */
  const [segGrabando, setSegGrabando] = useState(0);
  /** Si la grabación se descartó: al parar no se sube nada. */
  const descartarAudioRef = useRef(false);
  /** Copia local de lo recién subido (por path): se ve y se escucha sin esperar al servidor. */
  const localesRef = useRef<Record<string, string>>({});
  useEffect(() => {
    if (!grabando) return;
    setSegGrabando(0);
    const t = setInterval(() => setSegGrabando((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [grabando]);

  const salaActual = useMemo(() => salas.find((s) => s.id === salaId) ?? null, [salas, salaId]);

  const cargarSalas = useCallback(async () => {
    try {
      const r = await fetchWithSupabaseSession("/api/chat-interno/salas", { cache: "no-store" });
      if (r.status === 403) {
        setAcceso("denegado");
        return;
      }
      const j = (await r.json().catch(() => ({}))) as { data?: { salas?: Sala[] } };
      setAcceso("ok");
      setSalas(j?.data?.salas ?? []);
    } catch {
      setErr("No se pudieron cargar las conversaciones");
    } finally {
      setCargandoSalas(false);
    }
  }, []);

  /**
   * `silencioso`: refresco de fondo (realtime, o reconciliar despues de enviar).
   * No prende el cartel de "Cargando…" ni espera al POST de lectura, que no
   * cambia nada de lo que se ve.
   */
  const cargarMensajes = useCallback(async (id: string, q?: string, silencioso = false) => {
    if (q && q.trim()) vistaRef.current = q;
    // Cargar la conversación a propósito (cambiar de sala, cerrar la búsqueda) sale de la vista.
    else if (!silencioso) vistaRef.current = null;
    // Un refresco de fondo sigue en la vista que está abierta.
    else if (vistaRef.current) q = vistaRef.current;
    if (!silencioso) setCargandoMsgs(true);
    // Al cambiar rápido de conversación, la respuesta de la anterior puede
    // llegar después que la de la nueva y pisarla. Se descarta la que ya no
    // corresponde a la sala abierta.
    const miPedido = ++pedidoRef.current;
    const vigente = () => miPedido === pedidoRef.current;
    try {
      const qs =
        q === VISTA_DESTACADOS
          ? "?destacados=1"
          : q && q.trim()
            ? `?q=${encodeURIComponent(q.trim())}`
            : "";
      const r = await fetchWithSupabaseSession(`/api/chat-interno/salas/${id}/mensajes${qs}`, {
        cache: "no-store",
      });
      const j = (await r.json().catch(() => ({}))) as {
        data?: { mensajes?: Mensaje[]; escribiendo?: string[]; hay_mas?: boolean; fijados?: Fijado[] };
        error?: string;
      };
      if (!vigente()) return;
      if (r.ok && !q) {
        const llegan = j?.data?.fijados ?? [];
        setFijados((prev) => (JSON.stringify(prev) === JSON.stringify(llegan) ? prev : llegan));
      }
      // Una respuesta fallida NO es "no hay mensajes": antes vaciaba la
      // conversación en pantalla. Se deja lo que había y se avisa.
      if (!r.ok) {
        if (!silencioso) setErrorMsgs(j?.error ?? "No se pudieron cargar los mensajes");
        return;
      }
      setErrorMsgs(null);
      const delServidor = j?.data?.mensajes ?? [];
      const mias = reaccionesMiasRef.current;
      const yo = yoRef.current;
      const llegaron =
        mias.size === 0 || !yo
          ? delServidor
          : delServidor.map((m) => {
              let x = m;
              for (const [clave, r] of mias) {
                if (r.msgId !== m.id) continue;
                const yaEsta = (m.reacciones[r.emoji] ?? []).includes(yo.id);
                if (yaEsta === r.quiero || Date.now() > r.hasta) mias.delete(clave);
                else x = conMiReaccion(x, r.emoji, yo, r.quiero);
              }
              return x;
            });
      // El refresco trae sólo la última página: lo que se cargó con "ver
      // anteriores" se conserva, y `hayMas` lo decide esa carga, no ésta.
      const misma = !q && salaDeMensajesRef.current === id;
      if (!misma) anterioresCargadosRef.current = false;
      if (!q && !anterioresCargadosRef.current) setHayMas(Boolean(j?.data?.hay_mas));
      if (q) setHayMas(false);
      salaDeMensajesRef.current = q ? null : id;
      // Buscar es otra vista: ahí el cartel de "escribiendo" no viene al caso.
      if (!q) {
        // La clave es el nombre: si la misma persona llega por los dos
        // caminos, la segunda pisa a la primera en vez de sumarse.
        const quienes = j?.data?.escribiendo ?? [];
        setEscribiendo(Object.fromEntries(quienes.map((n) => [n, n])));
      }
      // Los pendientes se conservan hasta que el servidor los devuelva: si no,
      // el mensaje recien escrito parpadearia y desapareceria.
      setMensajes((prev) => {
        const confirmados = new Set(llegaron.map((m) => m.id));
        const enVuelo = prev.filter((m) => m.pendiente && !confirmados.has(m.id));
        const masViejo = llegaron[0]?.created_at;
        const anteriores =
          misma && masViejo
            ? prev.filter((m) => !m.pendiente && !confirmados.has(m.id) && m.created_at < masViejo)
            : [];
        const nuevos = [...anteriores, ...llegaron, ...enVuelo];
        // Si es lo mismo que ya está en pantalla, se deja la lista anterior:
        // reemplazarla por una copia idéntica vuelve a renderizar todo y
        // mueve el scroll cada tres segundos.
        return firmaDeMensajes(prev) === firmaDeMensajes(nuevos) ? prev : nuevos;
      });
      // Buscar no es leer la conversación: no marca nada como visto. Tampoco
      // cuenta una pestaña de fondo o una ventana tapada por otra: ahí el
      // mensaje llegó, pero nadie lo vio. Se marca al volver (ver `alVolver`).
      if (!q && document.visibilityState === "visible" && document.hasFocus()) {
        void fetchWithSupabaseSession(`/api/chat-interno/salas/${id}/leido`, {
          method: "POST",
        }).then(() => {
          // Que el contador de la pestaña baje ahora y no en el próximo
          // refresco: leer una sala tiene que verse en el acto.
          window.dispatchEvent(new Event(EVENTO_CHAT_LEIDO));
          // Y que al otro se le ponga el visto en azul sin esperar nada.
          void canalRef.current?.send({ type: "broadcast", event: "leido", payload: {} });
        });
        setSalas((prev) => prev.map((s) => (s.id === id ? { ...s, no_leidos: 0 } : s)));
      }
    } catch {
      if (!silencioso && vigente()) setErrorMsgs(SIN_CONEXION);
    } finally {
      if (!silencioso && vigente()) setCargandoMsgs(false);
    }
  }, []);

  /** Trae la página anterior a la más vieja que se ve y la suma arriba. */
  const cargarAnteriores = useCallback(async () => {
    const id = salaDeMensajesRef.current;
    if (!id || pidiendoAnterioresRef.current) return;
    const primero = mensajes.find((m) => !m.pendiente);
    if (!primero) return;
    pidiendoAnterioresRef.current = true;
    setCargandoAnteriores(true);
    try {
      const r = await pedir(
        `/api/chat-interno/salas/${id}/mensajes?antes_de=${encodeURIComponent(primero.created_at)}`,
        { cache: "no-store" }
      );
      const j = (await r.json().catch(() => ({}))) as {
        data?: { mensajes?: Mensaje[]; hay_mas?: boolean };
        error?: string;
      };
      // Si mientras tanto se cambió de conversación, esto ya no corresponde.
      if (salaDeMensajesRef.current !== id) return;
      if (!r.ok) {
        setErr(j?.error ?? "No se pudieron cargar los mensajes anteriores");
        return;
      }
      const viejos = j?.data?.mensajes ?? [];
      anterioresCargadosRef.current = true;
      setHayMas(Boolean(j?.data?.hay_mas));
      const cont = listaRef.current;
      if (cont) anclaScrollRef.current = cont.scrollHeight - cont.scrollTop;
      setMensajes((prev) => {
        const ya = new Set(prev.map((m) => m.id));
        return [...viejos.filter((m) => !ya.has(m.id)), ...prev];
      });
    } finally {
      pidiendoAnterioresRef.current = false;
      setCargandoAnteriores(false);
    }
  }, [mensajes]);

  // Al sumar mensajes viejos arriba, la vista se queda donde estaba en vez de
  // saltar: se restaura la misma distancia al fondo.
  useLayoutEffect(() => {
    const cont = listaRef.current;
    const ancla = anclaScrollRef.current;
    if (!cont || ancla == null) return;
    anclaScrollRef.current = null;
    cont.scrollTop = cont.scrollHeight - ancla;
  }, [mensajes]);

  // Saltar a un mensaje viejo (un fijado): cada página que llega se revisa hasta encontrarlo.
  useEffect(() => {
    const p = saltarARef.current;
    if (p && !pidiendoAnterioresRef.current) irAMensaje(p.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mensajes]);

  // Al cambiar de conversación, lo fijado y los menús de la anterior no corresponden.
  useEffect(() => {
    setFijados([]);
    setFijadoVer(0);
    setMenuMsg(null);
    setInfoMsg(null);
    saltarARef.current = null;
  }, [salaId]);

  useEffect(() => {
    if (!menuMsg && !infoMsg) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuMsg(null);
        setInfoMsg(null);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [menuMsg, infoMsg]);

  useEffect(() => {
    void cargarSalas();
  }, [cargarSalas]);

  /**
   * El chat ocupa todo lo que sobra hasta el pie de la ventana.
   *
   * Se mide la distancia real desde el borde superior del contenedor en vez de
   * restar una constante: la barra de arriba cambia de alto entre pantallas, y
   * un `calc` fijo deja hueco muerto en unas y corta en otras.
   */
  useEffect(() => {
    const medir = () => {
      const el = contRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      setAlto(Math.max(360, Math.round(window.innerHeight - top - 16)));
    };
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [acceso]);

  const yaElegi = useRef(false);
  useEffect(() => {
    if (yaElegi.current || salaId || salas.length === 0) return;

    // `?sala=` viene de la campanita: se entra a LA conversación del aviso.
    // Vale también en mobile, donde normalmente no se abre ninguna sola:
    // acá la persona pidió explícitamente esa conversación.
    const pedida = new URLSearchParams(window.location.search).get("sala");
    if (pedida && salas.some((s) => s.id === pedida)) {
      yaElegi.current = true;
      setSalaId(pedida);
      // Se limpia la URL: al recargar más tarde, esa sala ya no es "la del
      // aviso" y volver a abrirla sería una sorpresa.
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }

    if (mobile) return;
    yaElegi.current = true;
    setSalaId(salas[0].id);
  }, [salas, salaId, mobile]);

  // Mi perfil y el directorio de la empresa: se cargan una vez.
  useEffect(() => {
    if (acceso !== "ok") return;
    void (async () => {
      const [rp, ru] = await Promise.all([
        fetchWithSupabaseSession("/api/chat-interno/perfil", { cache: "no-store" }),
        fetchWithSupabaseSession("/api/chat-interno/usuarios", { cache: "no-store" }),
      ]);
      const jp = (await rp.json().catch(() => ({}))) as { data?: Perfil };
      const ju = (await ru.json().catch(() => ({}))) as { data?: { usuarios?: UsuarioOpcion[] } };
      setPerfil(jp?.data ?? null);
      setDirectorio(ju?.data?.usuarios ?? []);
    })();
  }, [acceso]);

  useEffect(() => {
    // Se vacía ANTES de pedir. Si no, la cabecera ya muestra a la persona
    // nueva mientras abajo siguen los mensajes de la conversación anterior:
    // durante ese rato la pantalla está diciendo algo que no es cierto.
    setMensajes([]);
    setEscribiendo({});
    setErrorMsgs(null);
    setHayMas(false);
    salaDeMensajesRef.current = null;
    anterioresCargadosRef.current = false;
    saltarAlFinalRef.current = true;
    if (salaId) {
      setCargandoMsgs(true);
      void cargarMensajes(salaId);
    }
    setCitando(null);
    // Si quedó una edición a medias, se suelta y vuelve lo que estaba escrito.
    if (borradorAntesDeEditarRef.current !== null) {
      setTexto(borradorAntesDeEditarRef.current);
      borradorAntesDeEditarRef.current = null;
    }
    setEditando(null);
    setBusca("");
    setEnBusqueda(false);
    setMencionados([]);
  }, [salaId, cargarMensajes]);

  useEffect(() => {
    if (!salaId) {
      setMiembrosSala([]);
      return;
    }
    let cancel = false;
    fetchWithSupabaseSession(`/api/chat-interno/salas/${salaId}/miembros`, { cache: "no-store" })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { data?: { miembros?: MiembroSala[] } };
        if (!cancel) setMiembrosSala(j?.data?.miembros ?? []);
      })
      .catch(() => {
        if (!cancel) setMiembrosSala([]);
      });
    return () => {
      cancel = true;
    };
  }, [salaId]);

  /**
   * El canal de la sala abierta.
   *
   * Va por DOS caminos a la vez, y no por gusto:
   *
   *  · `postgres_changes` lee la replicación de Postgres. Es el camino correcto
   *    —lo que se guardó es lo que se avisa— pero depende de que la tabla esté
   *    publicada, de RLS, y de que el socket esté autenticado.
   *  · `broadcast` es un mensaje directo entre navegadores. No toca la base, así
   *    que llega siempre y llega antes.
   *
   * Los dos disparan lo mismo —volver a pedir— y pedir de más es inofensivo.
   * Con uno solo, cualquier problema de infraestructura deja el chat mudo, que
   * es de donde venimos.
   */
  useEffect(() => {
    if (!salaId) return;
    let vivo = true;
    let canal: RealtimeChannel | null = null;

    const refrescar = () => {
      void cargarMensajes(salaId, undefined, true);
      void cargarSalas();
    };

    void (async () => {
      // Sin esto el canal se une con el token anónimo y RLS no deja pasar nada.
      await autenticarRealtime(supabase);
      if (!vivo) return;

      canal = supabase
        .channel(`chat-interno-${salaId}`, { config: { broadcast: { self: false } } })
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "neura",
            table: "chat_interno_mensajes",
            filter: `sala_id=eq.${salaId}`,
          },
          refrescar
        )
        // Cuando el otro lee, el visto tiene que ponerse en azul solo. La
        // lectura se guarda en `miembros` y no en el mensaje.
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "neura",
            table: "chat_interno_miembros",
            filter: `sala_id=eq.${salaId}`,
          },
          () => {
            void cargarMensajes(salaId, undefined, true);
            void cargarSalas();
          }
        )
        .on("broadcast", { event: "mensaje" }, refrescar)
        .on("broadcast", { event: "leido" }, () => {
          void cargarMensajes(salaId, undefined, true);
          // Y la bandeja: las tildes del último mensaje se ponen azules en el acto.
          void cargarSalas();
        })
        .on("broadcast", { event: "escribiendo" }, ({ payload }) => {
          const p = payload as { usuario_id?: string; nombre?: string };
          if (!p?.usuario_id || !p.nombre) return;
          setEscribiendo((prev) => ({ ...prev, [p.nombre!]: p.nombre! }));
          // Se apaga sola: quien cierra la pestaña a mitad de una palabra no
          // manda ningún "ya no escribo", y el cartel quedaría para siempre.
          window.setTimeout(() => {
            setEscribiendo((prev) => {
              if (!(p.nombre! in prev)) return prev;
              const resto = { ...prev };
              delete resto[p.nombre!];
              return resto;
            });
          }, 4000);
        })
        .subscribe();

      canalRef.current = canal;
    })();

    return () => {
      vivo = false;
      canalRef.current = null;
      setEscribiendo({});
      if (canal) void supabase.removeChannel(canal);
    };
  }, [salaId, cargarMensajes, cargarSalas]);

  /**
   * Bajar al último mensaje.
   *
   * Dos casos distintos, y se comportan distinto a propósito:
   *
   *  · Al ABRIR una conversación se salta al final de una, sin animación. Una
   *    conversación se abre para ver lo último, no para leerla desde el
   *    principio como un libro.
   *  · Con un mensaje NUEVO se baja sólo si ya se estaba mirando el final: a
   *    quien subió a leer algo viejo, arrastrarlo al pie le hace perder el
   *    lugar justo cuando estaba leyendo.
   */
  const ultimoId = mensajes.length > 0 ? mensajes[mensajes.length - 1].id : "";
  useEffect(() => {
    if (!ultimoId) return;

    if (saltarAlFinalRef.current) {
      saltarAlFinalRef.current = false;
      const alFondo = () => finRef.current?.scrollIntoView({ behavior: "auto" });
      alFondo();
      // Otra vez un instante después: las imágenes y los adjuntos todavía no
      // midieron, y al hacerlo el final se corre más abajo.
      const t = window.setTimeout(alFondo, 120);
      return () => window.clearTimeout(t);
    }

    const cont = finRef.current?.parentElement;
    const cerca = !cont || cont.scrollHeight - cont.scrollTop - cont.clientHeight < 220;
    if (cerca) finRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [ultimoId]);

  /**
   * Todo lo que se puede mirar en grande en esta conversación, en orden.
   *
   * El visor navega sobre esta lista y no sobre un solo archivo: abrir una foto
   * y tener que cerrarla para ver la siguiente es lo que hace que revisar lo
   * que se mandó sea tedioso.
   */
  const galeria = useMemo(
    () => mensajes.flatMap((m) => m.adjuntos.filter((a) => seVeEnGrande(a) && a.url)),
    [mensajes]
  );
  const viendo = viendoIdx !== null ? galeria[viendoIdx] ?? null : null;

  function abrirVisor(a: Adjunto) {
    const i = galeria.findIndex((x) => x.path === a.path);
    setViendoIdx(i >= 0 ? i : null);
    if (i < 0 && a.url) window.open(a.url, "_blank", "noopener");
  }

  const mover = useCallback(
    (paso: number) => {
      setViendoIdx((i) => {
        if (i === null || galeria.length === 0) return i;
        // Da la vuelta: llegar al final y quedarse trabado no ayuda a nadie.
        return (i + paso + galeria.length) % galeria.length;
      });
    },
    [galeria.length]
  );

  // Escape cierra y las flechas recorren: es lo que hace cualquiera sin pensarlo.
  useEffect(() => {
    if (viendoIdx === null) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") setViendoIdx(null);
      if (e.key === "ArrowRight") mover(1);
      if (e.key === "ArrowLeft") mover(-1);
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [viendoIdx, mover]);

  /**
   * Red de seguridad: con el chat abierto y a la vista, se pregunta cada 20 s.
   *
   * Los mensajes llegan por Realtime, que ya funciona. Esto sólo cubre el caso
   * de que el socket se caiga sin avisar —pasa: una red que se corta, una
   * suspensión del equipo—, y ahí veinte segundos de atraso es un mal momento,
   * no una conversación rota. Cuando se preguntaba cada 3 s era porque el
   * Realtime no llegaba: eso ya se arregló en el proxy.
   *
   * Sólo con la pestaña visible: una pestaña de fondo no le muestra nada a
   * nadie, y preguntar ahí es gastar por gusto.
   */
  useEffect(() => {
    if (!salaId || enBusqueda) return;
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void cargarMensajes(salaId, undefined, true);
    }, 20000);
    const alVolver = () => {
      if (document.visibilityState === "visible") {
        void cargarMensajes(salaId, undefined, true);
        void cargarSalas();
      }
    };
    document.addEventListener("visibilitychange", alVolver);
    // Volver a la ventana sin cambiar de pestaña no dispara `visibilitychange`.
    window.addEventListener("focus", alVolver);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", alVolver);
    };
  }, [salaId, enBusqueda, cargarMensajes, cargarSalas]);

  /** La bandeja, más espaciada todavía: cambia menos y pesa más. */
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void cargarSalas();
    }, 30000);
    return () => clearInterval(t);
  }, [cargarSalas]);

  /**
   * El canal común de avisos, y el rebote del contador de la pestaña.
   *
   * Sirve para las dos direcciones: por acá se avisa cuando uno escribe, y por
   * acá llega la novedad de una conversación que no es la que está abierta —
   * que es justo la que antes tardaba hasta media hora en aparecer.
   */
  useEffect(() => {
    if (acceso !== "ok") return;
    let vivo = true;
    let canal: RealtimeChannel | null = null;
    void (async () => {
      await autenticarRealtime(supabase);
      if (!vivo) return;
      canal = supabase
        .channel(CANAL_AVISOS, { config: { broadcast: { self: false } } })
        .subscribe();
      avisosRef.current = canal;
    })();

    const alHaberNovedad = (e: Event) => {
      const sala = (e as CustomEvent<{ sala_id?: string }>).detail?.sala_id;
      void cargarSalas();
      if (sala && sala === salaIdRef.current) {
        void cargarMensajes(sala, undefined, true);
      }
    };
    window.addEventListener(EVENTO_CHAT_NOVEDAD, alHaberNovedad);

    return () => {
      vivo = false;
      avisosRef.current = null;
      window.removeEventListener(EVENTO_CHAT_NOVEDAD, alHaberNovedad);
      if (canal) void supabase.removeChannel(canal);
    };
  }, [acceso, cargarSalas, cargarMensajes]);

  /** La sala abierta, para leerla desde un manejador que no se vuelve a crear. */
  const salaIdRef = useRef<string | null>(null);
  useEffect(() => {
    salaIdRef.current = salaId;
  }, [salaId]);

  // El panel se arma cuando se abre, no antes: recorrer la sala entera es caro
  // y la mayoria de las veces nadie lo mira.
  const cargarBiblioteca = useCallback(async (id: string) => {
    setCargandoBiblio(true);
    try {
      const r = await fetchWithSupabaseSession(`/api/chat-interno/salas/${id}/archivos`, {
        cache: "no-store",
      });
      const j = (await r.json().catch(() => ({}))) as { data?: Biblioteca };
      setBiblioteca(
        j?.data ?? { imagenes: [], audios: [], archivos: [], enlaces: [], truncado: false }
      );
    } finally {
      setCargandoBiblio(false);
    }
  }, []);

  useEffect(() => {
    if (panel === "archivos" && salaId) void cargarBiblioteca(salaId);
  }, [panel, salaId, cargarBiblioteca]);

  // Cambiar de sala cierra lo que era de la anterior.
  useEffect(() => {
    setPanel(null);
    setBiblioteca(null);
    setVerBuscador(false);
    setEditandoGrupo(null);
  }, [salaId]);

  /**
   * Sube archivos y los deja adjuntos para el próximo mensaje. Con `sinAdjuntar` sólo los sube
   * y los devuelve: lo usa el audio, que se manda solo sin pasar por el cuadro.
   */
  async function subirArchivos(files: File[], sinAdjuntar = false): Promise<Adjunto[]> {
    const subidos: Adjunto[] = [];
    if (!salaId || files.length === 0) return subidos;
    setSubiendo(true);
    try {
      for (const f of files) {
        const fd = new FormData();
        fd.append("file", f);
        const r = await fetchWithSupabaseSession(`/api/chat-interno/salas/${salaId}/adjuntos`, {
          method: "POST",
          body: fd,
        });
        const j = (await r.json().catch(() => ({}))) as { success?: boolean; data?: Adjunto; error?: string };
        if (!r.ok || !j.success || !j.data) {
          setErr(j.error ?? `No se pudo subir "${f.name}"`);
          continue;
        }
        const subido = j.data as Adjunto;
        if (/^(image|audio|video)\//.test(f.type)) localesRef.current[subido.path] = URL.createObjectURL(f);
        // Miniatura de lo que se está por enviar: sale del archivo local, sin pedir nada a la red.
        if (f.type.startsWith("image/")) {
          const local = URL.createObjectURL(f);
          setPrevias((prev) => ({ ...prev, [subido.path]: local }));
        }
        subidos.push(subido);
        if (!sinAdjuntar) setAdjuntos((prev) => [...prev, subido]);
      }
    } finally {
      setSubiendo(false);
    }
    return subidos;
  }

  /**
   * Reaccionar, de verdad al instante.
   *
   * El cambio se pinta ANTES de salir a la red y el servidor sólo confirma:
   * esperar el ida y vuelta para ver tu propio 👍 se siente roto. Si falla, se
   * vuelve a lo que decía el servidor.
   */
  async function reaccionar(msgId: string, emoji: string) {
    const yo = yoRef.current;
    const mensaje = mensajes.find((m) => m.id === msgId);
    if (!yo || !mensaje) return;

    // Poner y sacar es la misma operación: se mira cómo está y se pide lo contrario.
    const quiero = !(mensaje.reacciones[emoji] ?? []).includes(yo.id);
    const clave = `${msgId}|${emoji}`;
    const poner = (q: boolean) =>
      setMensajes((prev) => prev.map((m) => (m.id === msgId ? conMiReaccion(m, emoji, yo, q) : m)));

    // Mientras el pedido está en viaje, ningún refresco puede deshacerlo.
    reaccionesMiasRef.current.set(clave, { msgId, emoji, quiero, hasta: Number.POSITIVE_INFINITY });
    poner(quiero);

    const r = await pedir(`/api/chat-interno/mensajes/${msgId}/reaccion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emoji }),
    });
    const mia = reaccionesMiasRef.current.get(clave);
    if (!r.ok) {
      // Si falla, vuelve a como estaba (sin pisar mensajes que hayan llegado mientras tanto).
      if (mia?.quiero === quiero) reaccionesMiasRef.current.delete(clave);
      poner(!quiero);
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      setErr(j.error ?? "No se pudo guardar la reacción");
      return;
    }
    // Guardada: se sostiene unos segundos más, por los refrescos que ya venían en camino.
    if (mia?.quiero === quiero) mia.hasta = Date.now() + 8000;
  }

  /** Abre el menú del mensaje junto a la flechita (o donde se hizo clic derecho). */
  function abrirMenu(m: Mensaje, x: number, y: number) {
    setMenuMsg({ m, x, y, todos: false });
  }

  /** Fijar / destacar, pintado al instante; si el servidor no lo acepta, vuelve atrás. */
  async function marcar(m: Mensaje, tipo: "fijar" | "destacar", valor: boolean) {
    const campo = tipo === "fijar" ? "fijado" : "destacado";
    const poner = (v: boolean) =>
      setMensajes((prev) => prev.map((x) => (x.id === m.id ? { ...x, [campo]: v } : x)));
    poner(valor);
    if (tipo === "fijar") {
      setFijados((prev) => {
        const sin = prev.filter((f) => f.id !== m.id);
        if (!valor) return sin;
        const texto = (m.texto ?? "").trim() || (m.adjuntos.length ? "Archivo adjunto" : "Mensaje");
        return [{ id: m.id, autor: m.autor, texto, created_at: m.created_at }, ...sin].slice(0, 3);
      });
      setFijadoVer(0);
    }
    const r = await pedir(`/api/chat-interno/mensajes/${m.id}/marca`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tipo, valor }),
    });
    if (!r.ok) {
      poner(!valor);
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      setErr(j.error ?? "No se pudo guardar");
    }
    if (tipo === "fijar" && salaId) void cargarMensajes(salaId, undefined, true);
    if (tipo === "destacar" && enBusqueda && busca === VISTA_DESTACADOS && !valor) {
      setMensajes((prev) => prev.filter((x) => x.id !== m.id));
    }
  }

  async function copiarMensaje(m: Mensaje) {
    const texto = (m.texto ?? "").trim() || m.adjuntos.map((a) => a.nombre).join("\n");
    try {
      await navigator.clipboard.writeText(texto);
      mostrarAviso("Mensaje copiado");
    } catch {
      setErr("No se pudo copiar");
    }
  }

  function mostrarAviso(t: string) {
    setAviso(t);
    window.setTimeout(() => setAviso((a) => (a === t ? null : a)), 1800);
  }

  /** Lleva la vista hasta un mensaje; si es viejo, va trayendo páginas anteriores hasta encontrarlo. */
  function irAMensaje(id: string) {
    const el = document.getElementById(`msg-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setResaltado(id);
      window.setTimeout(() => setResaltado((r) => (r === id ? null : r)), 1600);
      saltarARef.current = null;
      return;
    }
    if (hayMas) {
      saltarARef.current = { id, intentos: (saltarARef.current?.id === id ? saltarARef.current.intentos : 0) + 1 };
      if (saltarARef.current.intentos > 30) {
        saltarARef.current = null;
        return;
      }
      void cargarAnteriores();
    } else {
      saltarARef.current = null;
    }
  }

  function abrirDestacados() {
    if (!salaId) return;
    setVerBuscador(false);
    setBusca(VISTA_DESTACADOS);
    setEnBusqueda(true);
    void cargarMensajes(salaId, VISTA_DESTACADOS);
  }

  async function borrarMensaje(msgId: string) {
    if (!window.confirm("¿Eliminar este mensaje? Queda el aviso de que fue eliminado.")) return;
    const r = await pedir(`/api/chat-interno/mensajes/${msgId}`, {
      method: "DELETE",
    });
    const j = (await r.json().catch(() => ({}))) as { success?: boolean; error?: string };
    if (!r.ok || !j.success) {
      setErr(j.error ?? "No se pudo eliminar");
      return;
    }
    // Se marca en la lista que ya está en pantalla; recargar la conversación
    // entera para tachar un renglón es traer todo de nuevo por nada.
    setMensajes((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, eliminado: true, texto: null, adjuntos: [] } : m))
    );
    void cargarSalas();
  }

  /** Editar se hace en el cuadro de abajo (como en WhatsApp): lo escrito se guarda y vuelve al terminar. */
  function empezarEdicion(m: Mensaje) {
    if (!editando) borradorAntesDeEditarRef.current = texto;
    setCitando(null);
    setEditando({ id: m.id, texto: m.texto ?? "" });
    setTexto(m.texto ?? "");
    setConsultaMencion(null);
    requestAnimationFrame(() => {
      const a = areaRef.current;
      if (a) {
        a.focus();
        a.setSelectionRange(a.value.length, a.value.length);
      }
    });
  }

  function cancelarEdicion() {
    setEditando(null);
    setTexto(borradorAntesDeEditarRef.current ?? "");
    borradorAntesDeEditarRef.current = null;
  }

  async function guardarEdicion() {
    if (!editando) return;
    const nuevo = texto;
    if (!nuevo.trim()) {
      setErr("El mensaje no puede quedar vacío. Para sacarlo, usá Eliminar.");
      return;
    }
    if (nuevo === editando.texto) {
      cancelarEdicion();
      return;
    }
    const r = await pedir(`/api/chat-interno/mensajes/${editando.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texto: nuevo }),
    });
    const j = (await r.json().catch(() => ({}))) as { success?: boolean; error?: string };
    if (!r.ok || !j.success) {
      setErr(j.error ?? "No se pudo editar");
      return;
    }
    cancelarEdicion();
    if (salaId) void cargarMensajes(salaId, enBusqueda ? busca : undefined);
  }

  /** El `@` abierto antes del cursor, si hay uno sin cerrar. */
  function detectarArroba(valor: string, cursor: number) {
    const antes = valor.slice(0, cursor);
    const i = antes.lastIndexOf("@");
    if (i < 0) return null;
    if (i > 0 && !/[\s(]/.test(antes[i - 1])) return null;
    const frag = antes.slice(i + 1);
    if (/\s/.test(frag)) return null;
    return { inicio: i, frag };
  }

  /** Cómo se escribe cada integrante después del @, para pintar las menciones en los mensajes. */
  const nombresMencionables = useMemo(
    () => miembrosSala.map((m) => ({ nombre: nombreCorto(m.nombre), id: m.usuario_id })),
    [miembrosSala]
  );

  const sugeridosMencion =
    consultaMencion == null
      ? []
      : miembrosSala
          .filter((m) => !m.propio)
          .filter((m) => !mencionados.some((x) => x.id === m.usuario_id))
          .filter((m) =>
            consultaMencion.trim()
              ? m.nombre.toLowerCase().includes(consultaMencion.trim().toLowerCase())
              : true
          )
          .slice(0, 6);

  /** El cuadro crece con lo que se escribe, hasta un tope; después, barra de scroll. */
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    area.style.height = "auto";
    const alto = Math.min(area.scrollHeight, ALTO_MAX_CUADRO);
    area.style.height = `${alto}px`;
    area.style.overflowY = area.scrollHeight > ALTO_MAX_CUADRO ? "auto" : "hidden";
  }, [texto, salaId]);

  /** Mete un emoji donde está el cursor y deja el cursor justo después. */
  function ponerEmoji(emoji: string) {
    const area = areaRef.current;
    const desde = area?.selectionStart ?? texto.length;
    const hasta = area?.selectionEnd ?? texto.length;
    setTexto(texto.slice(0, desde) + emoji + texto.slice(hasta));
    requestAnimationFrame(() => {
      if (!area) return;
      area.focus();
      const pos = desde + emoji.length;
      area.setSelectionRange(pos, pos);
    });
  }

  function elegirMencion(m: { usuario_id: string; nombre: string }) {
    const area = areaRef.current;
    const cursor = area?.selectionStart ?? texto.length;
    const at = detectarArroba(texto, cursor);
    const corto = nombreCorto(m.nombre);
    setTexto(at ? `${texto.slice(0, at.inicio)}@${corto} ${texto.slice(cursor)}` : `${texto}@${corto} `);
    setMencionados((p) => (p.some((x) => x.id === m.usuario_id) ? p : [...p, { id: m.usuario_id, nombre: m.nombre }]));
    setConsultaMencion(null);
    requestAnimationFrame(() => area?.focus());
  }

  /**
   * Envio optimista: el mensaje aparece y el cuadro se vacia en el mismo
   * momento en que apretas Enter. Escribir no puede quedar esperando a la red
   * — el POST y el refresco corren atras, y si falla se retira el mensaje y se
   * devuelve el texto tal como estaba.
   */
  async function enviar(audio?: Adjunto) {
    if (!salaId) return;
    if (editando && !audio) {
      await guardarEdicion();
      return;
    }
    // Un audio recién grabado sale solo, como mensaje aparte: lo que esté escrito o adjunto en
    // el cuadro se queda donde está.
    const cuerpo = audio ? "" : texto;
    const files = audio ? [audio] : adjuntos;
    const responde = audio ? null : citando;
    if (!cuerpo.trim() && files.length === 0) return;

    const menciones = mencionados
      // Sólo las que siguen escritas: si borró el @Nombre, no se notifica.
      .filter((m) => cuerpo.includes(`@${nombreCorto(m.nombre)}`))
      .map((m) => m.id);

    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const optimista: Mensaje = {
      id: tempId,
      usuario_id: perfil?.usuario_id ?? null,
      autor: perfil?.nombre ?? "Yo",
      texto: cuerpo.trim() || null,
      // Con la copia local: un audio recién grabado se ve como audio desde el primer momento,
      // y no como un archivo .webm hasta que el servidor devuelva su enlace.
      adjuntos: files.map((a) => (a.url ? a : { ...a, url: localesRef.current[a.path] ?? null })),
      created_at: new Date().toISOString(),
      editado_at: null,
      eliminado: false,
      propio: true,
      responde_a: responde?.id ?? null,
      cita: responde
        ? { autor: responde.autor, texto: responde.texto ?? (responde.adjuntos.length > 0 ? "📎 Archivo" : null) }
        : null,
      autor_avatar: perfil?.avatar_url ?? null,
      reacciones: {},
      reacciones_nombres: {},
      reacciones_avatares: {},
      leido_por: 0,
      destinatarios: 0,
      leido_por_nombres: [],
      menciones,
      pendiente: true,
    };

    setMensajes((prev) => [...prev, optimista]);
    if (!audio) {
      setTexto("");
      setAdjuntos([]);
      setCitando(null);
      setMencionados([]);
      setConsultaMencion(null);
    }
    setEnviando(true);

    try {
      const r = await fetchWithSupabaseSession(`/api/chat-interno/salas/${salaId}/mensajes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          texto: cuerpo,
          adjuntos: files,
          responde_a: responde?.id ?? undefined,
          menciones,
        }),
      });
      const j = (await r.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        data?: { id?: string };
      };
      if (!r.ok || !j.success) {
        setMensajes((prev) => prev.filter((m) => m.id !== tempId));
        if (audio) {
          // El audio ya está subido: queda adjunto para reintentar con el botón de enviar.
          setAdjuntos((prev) => [...prev, audio]);
        } else {
          setTexto(cuerpo);
          setAdjuntos(files);
          setCitando(responde);
        }
        setErr(j.error ?? "No se pudo enviar");
        return;
      }
      // Ya tiene id real: deja de ser pendiente y el refresco lo reconoce.
      setMensajes((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, id: j.data?.id ?? m.id, pendiente: false } : m))
      );
      // Aviso directo a quien tenga la sala abierta. Llega antes que la
      // replicación y no depende de ella.
      void canalRef.current?.send({ type: "broadcast", event: "mensaje", payload: {} });
      // Y al resto, que puede tener otra conversación abierta o ninguna.
      void avisosRef.current?.send({
        type: "broadcast",
        event: "mensaje",
        payload: { sala_id: salaId },
      });
      // Al mandar dejo de estar escribiendo; el cartel del otro lado se apaga
      // solo, pero que se apague al ver llegar el mensaje es lo natural.
      ultimoAvisoRef.current = 0;
      void cargarMensajes(salaId, undefined, true);
      void cargarSalas();
    } catch {
      setMensajes((prev) => prev.filter((m) => m.id !== tempId));
      if (audio) {
        setAdjuntos((prev) => [...prev, audio]);
      } else {
        setTexto(cuerpo);
        setAdjuntos(files);
        setCitando(responde);
      }
      setErr("No se pudo enviar");
    } finally {
      setEnviando(false);
    }
  }

  /**
   * Grabación de audio con `MediaRecorder`, que es API del navegador y no
   * necesita ninguna librería. Requiere permiso del micrófono y HTTPS.
   */
  async function alternarGrabacion() {
    if (grabando) {
      recRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      descartarAudioRef.current = false;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setGrabando(false);
        if (descartarAudioRef.current) return;
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        if (blob.size === 0) return;
        const ext = (rec.mimeType || "audio/webm").includes("ogg") ? "ogg" : "webm";
        // Parar es enviar: el audio sale solo, sin tener que apretar otro botón.
        const [audio] = await subirArchivos(
          [new File([blob], `audio-${Date.now()}.${ext}`, { type: blob.type })],
          true
        );
        if (audio) await enviar(audio);
      };
      rec.start();
      recRef.current = rec;
      setGrabando(true);
    } catch {
      setErr("No se pudo acceder al micrófono. Revisá el permiso del navegador.");
    }
  }

  /**
   * Descarga con el nombre real del archivo.
   *
   * Un `<a download>` apuntando a la URL firmada no alcanza: el atributo se
   * ignora cuando el archivo vive en otro origen, y el navegador termina
   * abriéndolo o guardándolo con el nombre codificado del storage. Así que se
   * baja a memoria y se guarda desde acá.
   */
  async function descargar(a: Adjunto) {
    if (!a.url) return;
    try {
      const r = await fetch(a.url);
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = a.nombre || "archivo";
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Se libera después: revocarla en el mismo tick cancela la descarga.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      // Si algo falla, al menos que pueda verlo.
      window.open(a.url, "_blank", "noopener");
    }
  }

  /**
   * Avisa que estoy escribiendo, como mucho una vez cada dos segundos.
   *
   * Mandarlo por tecla sería una ráfaga de avisos por cada palabra, y el cartel
   * del otro lado se ve igual.
   */
  function avisarQueEscribo() {
    const canal = canalRef.current;
    if (!perfil) return;
    const ahora = Date.now();
    if (ahora - ultimoAvisoRef.current < 2000) return;
    ultimoAvisoRef.current = ahora;
    void canal?.send({
      type: "broadcast",
      event: "escribiendo",
      payload: { usuario_id: perfil.usuario_id, nombre: perfil.nombre },
    });
  }

  /**
   * El mismo aviso, por el camino que hoy sí llega.
   *
   * Deja una marca en la sala; quien consulta ve quién escribió hace menos de
   * unos segundos. Cuesta un pedido cada dos segundos mientras se escribe, y
   * sólo mientras se escribe.
   */
  function avisarQueEscriboPorApi() {
    if (!salaId) return;
    void fetchWithSupabaseSession(`/api/chat-interno/salas/${salaId}/escribiendo`, {
      method: "POST",
    });
  }

  async function cambiarFoto(file: File) {
    setSubiendoFoto(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetchWithSupabaseSession("/api/chat-interno/perfil", {
        method: "POST",
        body: fd,
      });
      const j = (await r.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        data?: { avatar_url?: string | null };
      };
      if (!r.ok || !j.success) {
        setErr(j.error ?? "No se pudo guardar la foto");
        return;
      }
      setPerfil((p) => (p ? { ...p, avatar_url: j.data?.avatar_url ?? null } : p));
      // La foto vieja sigue pegada en los mensajes ya cargados hasta releerlos.
      if (salaId) void cargarMensajes(salaId, undefined, true);
      void cargarSalas();
    } finally {
      setSubiendoFoto(false);
    }
  }

  /** Saca mi foto de perfil: vuelvo a verme con las iniciales. */
  async function quitarMiFoto() {
    setSubiendoFoto(true);
    try {
      const r = await fetchWithSupabaseSession("/api/chat-interno/perfil", { method: "DELETE" });
      const j = (await r.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!r.ok || !j.success) {
        setErr(j.error ?? "No se pudo quitar la foto");
        return;
      }
      setPerfil((p) => (p ? { ...p, avatar_url: null } : p));
      if (salaId) void cargarMensajes(salaId, undefined, true);
      void cargarSalas();
    } finally {
      setSubiendoFoto(false);
    }
  }

  async function guardarGrupo() {
    if (!salaId || !editandoGrupo) return;
    if (!editandoGrupo.nombre.trim()) {
      setErr("El grupo necesita un nombre");
      return;
    }
    setGuardandoGrupo(true);
    try {
      const r = await pedir(`/api/chat-interno/salas/${salaId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: editandoGrupo.nombre,
          descripcion: editandoGrupo.descripcion,
        }),
      });
      const j = (await r.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!r.ok || !j.success) {
        setErr(j.error ?? "No se pudo guardar");
        return;
      }
      setEditandoGrupo(null);
      await cargarSalas();
    } finally {
      setGuardandoGrupo(false);
    }
  }

  const recargarMiembros = useCallback(async () => {
    if (!salaId) return;
    const r = await pedir(`/api/chat-interno/salas/${salaId}/miembros`, {
      cache: "no-store",
    });
    const j = (await r.json().catch(() => ({}))) as { data?: { miembros?: MiembroSala[] }; error?: string };
    if (!r.ok) {
      setErr(j?.error ?? "No se pudo actualizar la lista de integrantes");
      return;
    }
    setMiembrosSala(j?.data?.miembros ?? []);
  }, [salaId]);

  async function tocarMiembros(cambio: {
    agregar?: string[];
    quitar?: string[];
    promover?: string[];
    degradar?: string[];
  }) {
    if (!salaId) return;
    setTocandoMiembros(true);
    try {
      const r = await pedir(`/api/chat-interno/salas/${salaId}/miembros`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cambio),
      });
      const j = (await r.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!r.ok || !j.success) {
        setErr(j.error ?? "No se pudo cambiar los integrantes");
        return;
      }
      // Salir del grupo cierra la conversación: ya no es mía.
      const saliYo = cambio.quitar?.includes(perfil?.usuario_id ?? "");
      if (saliYo) {
        setSalaId(null);
        setPanel(null);
      } else {
        await recargarMiembros();
      }
      await cargarSalas();
    } finally {
      setTocandoMiembros(false);
      setSumando(null);
    }
  }

  async function guardarMiNombre() {
    if (editandoNombre === null) return;
    const r = await pedir("/api/chat-interno/perfil", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: editandoNombre }),
    });
    const j = (await r.json().catch(() => ({}))) as {
      success?: boolean;
      error?: string;
      data?: { nombre?: string };
    };
    if (!r.ok || !j.success) {
      setErr(j.error ?? "No se pudo guardar el nombre");
      return;
    }
    setPerfil((p) => (p ? { ...p, nombre: j.data?.nombre ?? p.nombre } : p));
    setEditandoNombre(null);
    // Los mensajes ya cargados siguen con el nombre viejo hasta releerlos.
    if (salaId) void cargarMensajes(salaId, undefined, true);
    void cargarSalas();
  }

  async function cambiarFotoGrupo(file: File) {
    if (!salaId) return;
    setSubiendoFotoGrupo(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await pedir(`/api/chat-interno/salas/${salaId}`, {
        method: "POST",
        body: fd,
      });
      const j = (await r.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!r.ok || !j.success) {
        setErr(j.error ?? "No se pudo guardar la foto");
        return;
      }
      await cargarSalas();
    } finally {
      setSubiendoFotoGrupo(false);
    }
  }

  /** Guarda mi cumpleaños (o lo borra con `null`). */
  async function guardarMiCumple(cumple: { mes: number; dia: number } | null) {
    const r = await pedir("/api/chat-interno/perfil", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cumple }),
    });
    const j = (await r.json().catch(() => ({}))) as {
      success?: boolean;
      error?: string;
      data?: { cumple_mes: number | null; cumple_dia: number | null };
    };
    if (!r.ok || !j.success) {
      setErr(j.error ?? "No se pudo guardar el cumpleaños");
      return;
    }
    setPerfil((p) => (p ? { ...p, cumple_mes: j.data?.cumple_mes ?? null, cumple_dia: j.data?.cumple_dia ?? null } : p));
    setEditandoCumple(null);
  }

  async function quitarFotoGrupo() {
    if (!salaId) return;
    setSubiendoFotoGrupo(true);
    try {
      const r = await pedir(`/api/chat-interno/salas/${salaId}`, {
        method: "DELETE",
      });
      const j = (await r.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!r.ok || !j.success) {
        setErr(j.error ?? "No se pudo quitar la foto");
        return;
      }
      await cargarSalas();
    } finally {
      setSubiendoFotoGrupo(false);
    }
  }

  /**
   * Abre la conversación con alguien. Si ya existe se reusa —el servidor no
   * crea un segundo hilo con la misma persona—, y si no, se crea ahí mismo.
   */
  /** Tras editar mi perfil en el modal: nombre, foto y cumpleaños se ven en todo el chat. */
  async function recargarMiPerfil() {
    const r = await fetchWithSupabaseSession("/api/chat-interno/perfil", { cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as { data?: Perfil };
    if (j?.data) setPerfil(j.data);
    void cargarSalas();
  }

  async function abrirDirecto(u: UsuarioOpcion) {
    setAbriendoDirecto(u.id);
    try {
      const r = await pedir("/api/chat-interno/salas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo: "directo", miembros: [u.id] }),
      });
      const j = (await r.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        data?: { id?: string };
      };
      if (!r.ok || !j.success || !j.data?.id) {
        setErr(j.error ?? "No se pudo abrir la conversación");
        return;
      }
      setFiltroBandeja("");
      await cargarSalas();
      setSalaId(j.data.id);
    } finally {
      setAbriendoDirecto(null);
    }
  }

  /** Salir del buscador es volver a la conversación, no sólo vaciar el campo. */
  function cerrarBusqueda() {
    setVerBuscador(false);
    setBusca("");
    if (enBusqueda && salaId) {
      setEnBusqueda(false);
      saltarAlFinalRef.current = true;
      void cargarMensajes(salaId);
    }
  }

  async function abrirModal() {
    setModal(true);
    setNombreGrupo("");
    setDescGrupo("");
    setElegidos([]);
    setBuscaUsuario("");
    const r = await pedir("/api/chat-interno/usuarios", { cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as { data?: { usuarios?: UsuarioOpcion[] }; error?: string };
    if (!r.ok) setErr(j?.error ?? "No se pudo cargar la lista de personas");
    setUsuarios(j?.data?.usuarios ?? []);
  }

  async function crearSala() {
    // Con una sola persona y sin nombre es una conversación directa; con nombre
    // o con varias, un grupo. Se deduce en vez de pedir que lo elijan.
    const esDirecto = elegidos.length === 1 && !nombreGrupo.trim();
    const r = await pedir("/api/chat-interno/salas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tipo: esDirecto ? "directo" : "grupo",
        nombre: nombreGrupo,
        descripcion: descGrupo,
        miembros: elegidos,
      }),
    });
    const j = (await r.json().catch(() => ({}))) as { success?: boolean; data?: { id?: string }; error?: string };
    if (!r.ok || !j.success || !j.data?.id) {
      setErr(j.error ?? "No se pudo crear");
      return;
    }
    setModal(false);
    await cargarSalas();
    setSalaId(j.data.id);
  }

  if (acceso === "denegado") {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-2 text-center">
        <p className="text-sm font-medium text-slate-700">Este módulo es de acceso restringido</p>
        <p className="text-xs text-slate-400">Pedí que te habiliten el módulo Chat interno.</p>
      </div>
    );
  }

  // Editar el grupo es de sus administradores. Un directo no se edita: se
  // llama con el nombre de la otra persona y se ve con su cara.
  const puedoEditarGrupo = salaActual?.tipo === "grupo" && salaActual.mi_rol === "admin";

  // Quien todavía no está en el grupo. Ofrecer a alguien que ya está sería
  // ofrecer una acción sin efecto.
  const yaEstan = new Set(miembrosSala.map((m) => m.usuario_id));
  const filtroSuma = (sumando ?? "").trim().toLowerCase();
  const candidatosASumar = filtroSuma
    ? directorio
        .filter((u) => !yaEstan.has(u.id) && u.nombre.toLowerCase().includes(filtroSuma))
        .slice(0, 8)
    : [];

  /**
   * "Juliana está escribiendo…", o quiénes si son varios.
   *
   * Se quitan los repetidos: el aviso llega por dos caminos —el directo entre
   * navegadores y la consulta— y cada uno guarda a la persona con una clave
   * distinta, así que la misma aparecía dos veces.
   *
   * En una conversación de a dos no se dice el nombre: ya se sabe quién es, y
   * repetirlo debajo de su propio nombre no agrega nada.
   */
  const quienesEscriben = (() => {
    const nombres = [...new Set(Object.values(escribiendo).map((n) => nombreCorto(n)))];
    if (nombres.length === 0) return "";
    if (salaActual?.tipo !== "grupo") return "Está escribiendo…";
    if (nombres.length === 1) return `${nombres[0]} está escribiendo…`;
    if (nombres.length === 2) return `${nombres[0]} y ${nombres[1]} están escribiendo…`;
    return "Varios están escribiendo…";
  })();

  const q = filtroBandeja.trim().toLowerCase();
  const salasFiltradas = q
    ? salas.filter(
        (s) =>
          s.nombre.toLowerCase().includes(q) ||
          s.miembros_nombres.some((n) => n.toLowerCase().includes(q))
      )
    : salas;
  // Sólo gente con la que NO hay un directo abierto: si ya lo hay, aparece
  // arriba como conversación y ofrecerla dos veces sería confuso.
  const conDirecto = new Set(
    salas.filter((s) => s.tipo === "directo").map((s) => s.nombre.toLowerCase())
  );
  const personasSugeridas = q
    ? directorio
        .filter((u) => u.nombre.toLowerCase().includes(q))
        .filter((u) => !conDirecto.has(u.nombre.toLowerCase()))
        .slice(0, 8)
    : [];

  const usuariosFiltrados = usuarios.filter((u) =>
    buscaUsuario.trim() ? u.nombre.toLowerCase().includes(buscaUsuario.trim().toLowerCase()) : true
  );

  // En mobile sólo se ve un panel: la conversación si hay una abierta.
  const verBandeja = !mobile || !salaId;
  const verConversacion = !mobile || !!salaId;

  return (
    <div
      ref={contRef}
      style={alto ? { height: `${alto}px` } : undefined}
      className={mobile ? "relative flex min-h-[420px]" : "flex min-h-[480px] gap-3"}
    >
      {/* --- Bandeja ---------------------------------------------------------- */}
      <aside
        className={`${verBandeja ? "flex" : "hidden"} ${
          mobile ? "w-full" : "w-[19rem] shrink-0"
        } flex-col overflow-hidden rounded-2xl border border-[#4FAEB2]/20 bg-white shadow-[0_2px_12px_rgba(47,110,113,0.08)]`}
      >
        {/* Mi perfil: tocar la foto o el nombre abre el modal, donde se edita todo
            (foto, nombre del chat, fecha de nacimiento y fondo). */}
        <div className="flex items-center gap-2.5 border-b border-[#4FAEB2]/15 bg-white px-3 py-2.5">
          <button
            type="button"
            onClick={() => perfil && setPerfilVer(perfil.usuario_id)}
            title="Ver mi perfil"
            className="shrink-0 rounded-full"
          >
            <Avatar nombre={perfil?.nombre ?? "?"} url={perfil?.avatar_url} size={38} />
          </button>
          <button
            type="button"
            onClick={() => perfil && setPerfilVer(perfil.usuario_id)}
            className="group/perfil min-w-0 flex-1 text-left"
          >
            <span className="block truncate text-[13.5px] font-semibold text-slate-800 group-hover/perfil:text-[#6A5CC9]">
              {perfil ? nombreCapitular(perfil.nombre) : "…"}
            </span>
            <span className="block text-[11px] text-slate-400 group-hover/perfil:text-[#6A5CC9]">Ver mi perfil</span>
          </button>
          {esAdminChat ? (
            <a
              href="/dashboard/chat-interno/todos"
              title="Todos los chats (solo lectura)"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#4FAEB2]/40 text-[#2F6E71] transition-colors hover:bg-[#4FAEB2]/10"
            >
              <Eye className="h-4 w-4" />
            </a>
          ) : null}
          <button
            type="button"
            onClick={abrirModal}
            title="Nuevo grupo"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#4FAEB2] text-white transition-opacity hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {editandoCumple ? (
          <div className="border-b border-[#4FAEB2]/12 px-3 py-2.5">
            <p className="mb-1.5 text-[11.5px] font-semibold text-slate-600">Mi cumpleaños</p>
            {/* Un calendario del mes, sin año: se elige el día tocándolo. */}
            <div className="rounded-xl border border-slate-200 bg-white p-2">
              <div className="mb-1 flex items-center justify-between">
                <button
                  type="button"
                  aria-label="Mes anterior"
                  onClick={() => {
                    const mes = editandoCumple.mes === 1 ? 12 : editandoCumple.mes - 1;
                    setEditandoCumple({ mes, dia: Math.min(editandoCumple.dia, DIAS_DEL_MES[mes - 1]) });
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-[12.5px] font-semibold capitalize text-slate-700">
                  {MESES[editandoCumple.mes - 1]}
                </span>
                <button
                  type="button"
                  aria-label="Mes siguiente"
                  onClick={() => {
                    const mes = editandoCumple.mes === 12 ? 1 : editandoCumple.mes + 1;
                    setEditandoCumple({ mes, dia: Math.min(editandoCumple.dia, DIAS_DEL_MES[mes - 1]) });
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-7 gap-0.5">
                {Array.from({ length: DIAS_DEL_MES[editandoCumple.mes - 1] }, (_, i) => i + 1).map((d) => {
                  const elegido = d === editandoCumple.dia;
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-label={`${d} de ${MESES[editandoCumple.mes - 1]}`}
                      aria-pressed={elegido}
                      onClick={() => setEditandoCumple({ ...editandoCumple, dia: d })}
                      className={`flex h-8 items-center justify-center rounded-lg text-[12px] tabular-nums transition-colors ${
                        elegido
                          ? "bg-[#4FAEB2] font-bold text-white"
                          : "text-slate-600 hover:bg-[#4FAEB2]/12"
                      }`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-center text-[11.5px] font-semibold text-[#2F6E71]">
                🎂 {editandoCumple.dia} de {MESES[editandoCumple.mes - 1]}
              </p>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void guardarMiCumple(editandoCumple)}
                className="rounded-lg bg-[#4FAEB2] px-2.5 py-1 text-[11.5px] font-semibold text-white hover:opacity-90"
              >
                Guardar
              </button>
              <button
                type="button"
                onClick={() => setEditandoCumple(null)}
                className="text-[11.5px] text-slate-500 hover:text-slate-800"
              >
                Cancelar
              </button>
              {perfil?.cumple_mes ? (
                <button
                  type="button"
                  onClick={() => void guardarMiCumple(null)}
                  className="ml-auto text-[11.5px] text-rose-500 hover:text-rose-700"
                >
                  Quitar
                </button>
              ) : null}
            </div>
            <p className="mt-1.5 text-[10.5px] leading-snug text-slate-400">
              Sólo día y mes. Ese día el equipo ve un regalito al lado de tu nombre.
            </p>
          </div>
        ) : null}
        {(perfil?.cumplen_hoy ?? []).length > 0 ? (
          // Banda de cumpleaños: toma el color del tema del ERP (--brand), con globos de fondo.
          <div className="relative overflow-hidden border-b border-black/5 bg-[var(--brand,#4FAEB2)] px-3.5 py-3 text-white">
            {(
              [
                ["-right-1.5 -top-1", 46, 0.2, 0],
                ["right-7 top-4", 30, 0.16, 0],
                ["right-[52px] -top-1.5", 24, 0.14, -12],
                ["right-1.5 top-10", 22, 0.14, 10],
                ["right-[74px] top-7", 20, 0.12, -8],
                ["right-24 top-0.5", 16, 0.1, 14],
              ] as const
            ).map(([pos, tam, op, giro], i) => (
              <Balloon
                key={i}
                aria-hidden
                className={`pointer-events-none absolute ${pos}`}
                style={{ width: tam, height: tam, opacity: op, transform: `rotate(${giro}deg)` }}
                strokeWidth={1.6}
              />
            ))}
            {(() => {
              const otros = (perfil?.cumplen_hoy ?? []).filter((u) => u.id !== perfil?.usuario_id);
              const yo = (perfil?.cumplen_hoy ?? []).some((u) => u.id === perfil?.usuario_id);
              const nombres = otros.map((u) => nombreCapitular(nombreCorto(u.nombre)).split(" ")[0]);
              const lista =
                nombres.length > 1
                  ? `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`
                  : nombres[0];
              return (
                <div className="relative min-w-0 pr-16">
                  <p className="text-[11px] leading-tight text-white/90">
                    {yo ? "¡Feliz cumpleaños!" : "Hoy es un día especial"}
                  </p>
                  {otros.length > 0 ? (
                    <>
                      <p className="mt-0.5 text-[14px] font-semibold leading-snug">
                        ¡{lista} {otros.length > 1 ? "están" : "está"} de cumple!
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {otros.slice(0, 3).map((u) => (
                          <button
                            key={u.id}
                            type="button"
                            disabled={abriendoDirecto === u.id}
                            onClick={() => void abrirDirecto({ id: u.id, nombre: u.nombre, area: "", avatar_url: null })}
                            className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[var(--brand-700,#2f7f83)] hover:bg-white/90 disabled:opacity-70"
                          >
                            {otros.length > 1
                              ? `Felicitar a ${nombreCapitular(nombreCorto(u.nombre)).split(" ")[0]}`
                              : "Felicitar"}
                            <Send className="h-3 w-3" />
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="mt-0.5 text-[14px] font-semibold leading-snug">Que tengas un lindo día 🎉</p>
                  )}
                </div>
              );
            })()}
          </div>
        ) : null}

        {/* Un solo campo para las dos cosas: encontrar una conversación que ya
            existe, o a la persona con la que todavía no hablé. */}
        <div className="border-b border-[#4FAEB2]/12 px-3 py-2">
          <div className="flex items-center gap-1.5 rounded-xl bg-[#4FAEB2]/8 px-2.5 py-1.5 ring-1 ring-transparent focus-within:bg-white focus-within:ring-[#4FAEB2]/40">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              value={filtroBandeja}
              onChange={(e) => setFiltroBandeja(e.target.value)}
              placeholder="Buscar persona o conversación"
              className="min-w-0 flex-1 bg-transparent text-[12px] focus:outline-none"
            />
            {filtroBandeja ? (
              <button type="button" onClick={() => setFiltroBandeja("")} aria-label="Limpiar">
                <X className="h-3.5 w-3.5 text-slate-400 hover:text-slate-700" />
              </button>
            ) : null}
          </div>
        </div>
        <div className="min-h-0 flex-1 chat-scroll overflow-y-auto">
          {cargandoSalas ? (
            <p className="px-3.5 py-3 text-[12px] text-slate-400">Cargando…</p>
          ) : salas.length === 0 && !filtroBandeja ? (
            <p className="px-3.5 py-3 text-[12px] leading-relaxed text-slate-400">
              Todavía no tenés conversaciones. Buscá a alguien acá arriba para empezar a hablarle.
            </p>
          ) : (
            salasFiltradas.map((s) => {
              const activa = s.id === salaId;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSalaId(s.id)}
                  className={`flex w-full items-center gap-3 border-b border-[#4FAEB2]/10 px-3.5 py-3 text-left transition-colors ${
                    activa
                      ? "bg-[#4FAEB2] text-white"
                      : "hover:bg-[#4FAEB2]/8"
                  }`}
                >
                  {/* En un directo, la foto y el nombre abren el perfil de la persona;
                      el resto de la fila abre la conversación. */}
                  <span
                    role={s.otro_usuario_id ? "button" : undefined}
                    title={s.otro_usuario_id ? "Ver su perfil" : undefined}
                    onClick={(e) => {
                      if (!s.otro_usuario_id) return;
                      e.stopPropagation();
                      setPerfilVer(s.otro_usuario_id);
                    }}
                    className="shrink-0 rounded-full"
                  >
                    <Avatar
                      nombre={s.nombre}
                      url={s.avatar_url}
                      size={46}
                      icono={s.tipo === "grupo" ? <Users className="h-5 w-5" /> : undefined}
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span
                        role={s.otro_usuario_id ? "button" : undefined}
                        title={s.otro_usuario_id ? "Ver su perfil" : undefined}
                        onClick={(e) => {
                          if (!s.otro_usuario_id) return;
                          e.stopPropagation();
                          setPerfilVer(s.otro_usuario_id);
                        }}
                        className={`min-w-0 truncate text-[14px] font-semibold ${
                          activa ? "text-white" : "text-slate-800"
                        } ${s.otro_usuario_id ? "hover:underline" : ""}`}
                      >
                        {nombreCapitular(s.nombre)}
                        {s.cumple_hoy ? <span title="Hoy cumple años"> 🎁</span> : null}
                      </span>
                      <span
                        className={`shrink-0 text-[11px] ${
                          activa ? "text-white/80" : "text-slate-400"
                        }`}
                      >
                        {s.ultimo_mensaje_at ? fechaCorta(s.ultimo_mensaje_at) : ""}
                      </span>
                    </span>
                    <span className="mt-0.5 flex items-start justify-between gap-2">
                      {/* Con mensajes se previsualiza el último; sin mensajes,
                          el cargo — un renglón vacío se ve roto. */}
                      <span
                        className={`min-w-0 line-clamp-2 text-[12.5px] leading-tight ${
                          activa ? "text-white/90" : "text-slate-500"
                        }`}
                      >
                        {s.vista_previa && s.vista_previa_propia ? (
                          <span className="mr-1 inline-flex align-baseline">
                            <Visto
                              leidoPor={s.vista_previa_leido_por ?? 0}
                              destinatarios={s.vista_previa_destinatarios ?? 0}
                              nombres={[]}
                              sobreColor={activa}
                            />
                          </span>
                        ) : null}
                        {s.vista_previa
                          ? `${
                              s.tipo === "grupo" && s.vista_previa_autor && !s.vista_previa_propia
                                ? `${nombreCorto(s.vista_previa_autor)}: `
                                : ""
                            }${s.vista_previa}`
                          : s.subtitulo}
                      </span>
                      {s.no_leidos > 0 ? (
                        <span
                          className={`flex h-[19px] min-w-[24px] shrink-0 items-center justify-center rounded-full px-1.5 text-[10.5px] font-bold ${
                            activa ? "bg-white/25 text-white" : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {s.no_leidos > 99 ? "99+" : s.no_leidos}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              );
            })
          )}

          {/* Personas con las que todavía no hay conversación abierta. */}
          {filtroBandeja.trim() && personasSugeridas.length > 0 ? (
            <>
              <p className="bg-slate-50 px-3.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                Personas
              </p>
              {personasSugeridas.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => void abrirDirecto(u)}
                  disabled={abriendoDirecto === u.id}
                  className="flex w-full items-center gap-3 border-b border-[#4FAEB2]/10 px-3.5 py-3 text-left transition-colors hover:bg-[#4FAEB2]/8 disabled:opacity-50"
                >
                  <Avatar nombre={u.nombre} url={u.avatar_url} size={46} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-slate-800">
                      {nombreCapitular(u.nombre)}
                    </span>
                    <span className="block truncate text-[12.5px] text-slate-500">
                      {u.area || "Usuario"}
                    </span>
                  </span>
                  {abriendoDirecto === u.id ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-400" />
                  ) : null}
                </button>
              ))}
            </>
          ) : null}

          {filtroBandeja.trim() && salasFiltradas.length === 0 && personasSugeridas.length === 0 ? (
            <p className="px-3.5 py-3 text-[12px] leading-relaxed text-slate-400">
              Nadie ni ninguna conversación coincide con “{filtroBandeja}”.
            </p>
          ) : null}
        </div>
      </aside>

      {/* --- Conversación ------------------------------------------------------ */}
      <section
        onDragEnter={(e) => {
          if (!salaActual || !e.dataTransfer?.types?.includes("Files")) return;
          e.preventDefault();
          arrastreRef.current += 1;
          setArrastrando(true);
        }}
        onDragOver={(e) => {
          // Sin esto el navegador abre el archivo en la pestaña y se pierde el chat.
          if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
        }}
        onDragLeave={() => {
          arrastreRef.current = Math.max(0, arrastreRef.current - 1);
          if (arrastreRef.current === 0) setArrastrando(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer?.types?.includes("Files")) return;
          e.preventDefault();
          arrastreRef.current = 0;
          setArrastrando(false);
          const archivos = Array.from(e.dataTransfer.files ?? []).filter((f) => f.size > 0);
          if (salaActual && archivos.length > 0) void subirArchivos(archivos);
        }}
        className={`${verConversacion ? "flex" : "hidden"} relative min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#4FAEB2]/20 bg-white shadow-[0_2px_12px_rgba(47,110,113,0.08)]`}
      >
        {arrastrando ? (
          <div className="pointer-events-none absolute inset-2 z-40 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#4FAEB2] bg-white/90 text-[#2F6E71]">
            <Paperclip className="h-9 w-9" />
            <p className="text-[16px] font-semibold">Soltá acá para adjuntar</p>
            <p className="text-[12.5px] text-slate-500">Fotos, videos o archivos de hasta 100 MB</p>
          </div>
        ) : null}
        {!salaActual ? (
          <div
            className="flex flex-1 flex-col items-center justify-center px-8 text-center"
            style={estiloFondo}
          >
            <MessagesSquare className="h-16 w-16 text-[#4FAEB2]/35" strokeWidth={1.2} />
            <p className="mt-3 text-[15px] text-slate-500">
              {cargandoSalas
                ? "Cargando…"
                : salas.length === 0
                  ? "Buscá a alguien arriba para empezar a hablarle."
                  : "Elegí una conversación."}
            </p>
          </div>
        ) : (
          <>
            <header className="flex items-center gap-3 border-b border-[#4FAEB2]/15 bg-white px-3 py-2.5 sm:px-4">
              {mobile ? (
                <button
                  type="button"
                  onClick={() => {
                    setSalaId(null);
                    setCitando(null);
                    setEditando(null);
                    setBusca("");
                    setEnBusqueda(false);
                  }}
                  aria-label="Volver a las conversaciones"
                  className="-ml-1 shrink-0 rounded-lg p-1 text-slate-500 hover:bg-slate-50"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              ) : null}
              <span className={mobile ? "hidden" : "block"}>
                <button
                  type="button"
                  disabled={!salaActual.otro_usuario_id}
                  onClick={() => salaActual.otro_usuario_id && setPerfilVer(salaActual.otro_usuario_id)}
                  title={salaActual.otro_usuario_id ? "Ver su perfil" : undefined}
                  className="block rounded-full disabled:cursor-default"
                >
                  <Avatar
                    nombre={salaActual.nombre}
                    url={salaActual.avatar_url}
                    size={44}
                    icono={salaActual.tipo === "grupo" ? <Users className="h-5 w-5" /> : undefined}
                  />
                </button>
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="flex items-baseline gap-2 truncate">
                  {salaActual.otro_usuario_id ? (
                    <button
                      type="button"
                      onClick={() => setPerfilVer(salaActual.otro_usuario_id!)}
                      title="Ver su perfil"
                      className="truncate text-[16px] font-semibold text-slate-800 hover:text-[#6A5CC9]"
                    >
                      {nombreCapitular(salaActual.nombre)}
                    </button>
                  ) : (
                    <span className="truncate text-[16px] font-semibold text-slate-800">
                      {nombreCapitular(salaActual.nombre)}
                    </span>
                  )}
                  {salaActual.cumple_hoy ? (
                    <span className="shrink-0 text-[14px]" title="Hoy cumple años">🎁</span>
                  ) : null}
                  {salaActual.tipo !== "grupo"
                    ? (() => {
                        const est = estadoActividad(salaActual.otro_activo_at);
                        if (!est) return null;
                        return est.enLinea ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-emerald-600">
                            <span className="h-2 w-2 rounded-full bg-emerald-500" /> En línea
                          </span>
                        ) : (
                          <span className="shrink-0 text-[12.5px] text-slate-400">{est.texto}</span>
                        );
                      })()
                    : null}
                </h2>
                {/* Quién escribe reemplaza al subtítulo mientras dura: es lo
                    que está pasando ahora, y el cargo no se va a ningún lado. */}
                {quienesEscriben ? (
                  <p className="truncate text-[12.5px] font-medium text-[#2F6E71]">
                    {quienesEscriben}
                  </p>
                ) : (
                  <p className="truncate text-[12.5px] text-slate-400">
                    {salaActual.tipo !== "grupo"
                      ? salaActual.subtitulo
                      : salaActual.descripcion || `${salaActual.miembros} miembros`}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {verBuscador ? (
                  <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 py-1.5 ring-1 ring-transparent focus-within:ring-[#4FAEB2]/40">
                    <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <input
                      ref={buscaRef}
                      value={busca}
                      // Busca mientras se escribe, con una pausa de 250 ms:
                      // tener que apretar Enter para ver si hay algo convierte
                      // cada intento en un viaje de ida y vuelta.
                      onChange={(e) => {
                        const v = e.target.value;
                        setBusca(v);
                        if (buscaTimer.current) clearTimeout(buscaTimer.current);
                        buscaTimer.current = setTimeout(() => {
                          if (v.trim()) {
                            setEnBusqueda(true);
                            void cargarMensajes(salaActual.id, v, true);
                          } else if (enBusqueda) {
                            setEnBusqueda(false);
                            vistaRef.current = null;
                            void cargarMensajes(salaActual.id, undefined, true);
                          }
                        }, 250);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && busca.trim()) {
                          setEnBusqueda(true);
                          void cargarMensajes(salaActual.id, busca, true);
                        }
                        if (e.key === "Escape") cerrarBusqueda();
                      }}
                      placeholder="Buscar en la conversación…"
                      className="w-36 bg-transparent text-[12px] focus:outline-none sm:w-52"
                    />
                    <button type="button" onClick={cerrarBusqueda} aria-label="Cerrar el buscador">
                      <X className="h-3.5 w-3.5 text-slate-400 hover:text-slate-700" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (busca === VISTA_DESTACADOS) setBusca("");
                      setVerBuscador(true);
                      // El foco va al input recien montado, no en el mismo tick.
                      setTimeout(() => buscaRef.current?.focus(), 0);
                    }}
                    title="Buscar mensajes"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#2F6E71]"
                  >
                    <Search className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => (enBusqueda && busca === VISTA_DESTACADOS ? cerrarBusqueda() : abrirDestacados())}
                  title="Mensajes destacados"
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                    enBusqueda && busca === VISTA_DESTACADOS
                      ? "bg-amber-100 text-amber-700"
                      : "text-slate-500 hover:bg-slate-100 hover:text-[#2F6E71]"
                  }`}
                >
                  <Star className="h-4 w-4" />
                </button>
                <BotonFondoChat />
                <button
                  type="button"
                  onClick={() => setPanel((p) => (p ? null : "archivos"))}
                  title="Archivos y enlaces del chat"
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                    panel
                      ? "bg-[#4FAEB2]/15 text-[#2F6E71]"
                      : "text-slate-500 hover:bg-slate-100 hover:text-[#2F6E71]"
                  }`}
                >
                  <PanelRight className="h-4 w-4" />
                </button>
              </div>
            </header>
            {enBusqueda ? (
              <div className="flex items-center justify-between gap-2 border-b border-amber-100 bg-amber-50 px-4 py-1.5 text-[11px] text-amber-800">
                <span>
                  {busca === VISTA_DESTACADOS
                    ? mensajes.length === 0
                      ? "No destacaste mensajes en esta conversación. Usá la flechita de un mensaje → Destacar."
                      : `${mensajes.length} ${mensajes.length === 1 ? "mensaje destacado" : "mensajes destacados"}`
                    : mensajes.length === 0
                    ? `Sin resultados para "${busca}"`
                    : `${mensajes.length} ${mensajes.length === 1 ? "resultado" : "resultados"} para "${busca}"`}
                </span>
                <button
                  type="button"
                  onClick={cerrarBusqueda}
                  className="font-semibold underline underline-offset-2"
                >
                  Volver a la conversación
                </button>
              </div>
            ) : null}

            {!enBusqueda && fijados.length > 0
              ? (() => {
                  const k = Math.min(fijadoVer, fijados.length - 1);
                  const f = fijados[k];
                  return (
                    <div className="flex items-center gap-2 border-b border-slate-200 bg-white/95 px-4 py-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          irAMensaje(f.id);
                          if (fijados.length > 1) setFijadoVer((v) => (v + 1) % fijados.length);
                        }}
                        title="Ir al mensaje fijado"
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        {fijados.length > 1 ? (
                          <span className="flex flex-col gap-0.5 self-stretch py-0.5">
                            {fijados.map((x, i) => (
                              <span
                                key={x.id}
                                className={`w-[3px] flex-1 rounded-full ${i === k ? "bg-[#2F6E71]" : "bg-slate-300"}`}
                              />
                            ))}
                          </span>
                        ) : null}
                        <Pin className="h-4 w-4 shrink-0 text-[#2F6E71]" />
                        <span className="min-w-0">
                          <span className="block text-[11px] font-semibold text-[#2F6E71]">
                            {fijados.length > 1 ? `Mensaje fijado ${k + 1} de ${fijados.length}` : "Mensaje fijado"} ·{" "}
                            {nombreCorto(f.autor)}
                          </span>
                          <span className="block truncate text-[13px] text-slate-600">{f.texto}</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        title="Desfijar"
                        onClick={() => {
                          const m =
                            mensajes.find((x) => x.id === f.id) ??
                            ({ id: f.id, texto: f.texto, adjuntos: [], autor: f.autor, created_at: f.created_at } as unknown as Mensaje);
                          void marcar(m, "fijar", false);
                        }}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <PinOff className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })()
              : null}
            <div
              ref={listaRef}
              onScroll={(e) => {
                if (menuMsg) setMenuMsg(null);
                // Llegar arriba de todo trae lo anterior, como en cualquier chat.
                if (e.currentTarget.scrollTop < 60 && hayMas && !enBusqueda) void cargarAnteriores();
              }}
              className="min-h-0 flex-1 space-y-2 chat-scroll overflow-y-auto px-4 py-4"
              style={estiloFondo}
            >
              {errorMsgs ? (
                <div className="mx-auto flex max-w-md items-center justify-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[12.5px] text-rose-700">
                  <span>{errorMsgs}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!salaId) return;
                      setErrorMsgs(null);
                      setCargandoMsgs(true);
                      void cargarMensajes(salaId, enBusqueda ? busca : undefined);
                    }}
                    className="shrink-0 font-semibold underline underline-offset-2"
                  >
                    Reintentar
                  </button>
                </div>
              ) : null}
              {hayMas && !enBusqueda && mensajes.length > 0 ? (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => void cargarAnteriores()}
                    disabled={cargandoAnteriores}
                    className="rounded-full bg-white px-3.5 py-1 text-[12px] font-medium text-[#2F6E71] shadow-[0_1px_2px_rgba(15,23,42,0.08)] hover:bg-slate-50 disabled:opacity-60"
                  >
                    {cargandoAnteriores ? "Cargando…" : "Ver mensajes anteriores"}
                  </button>
                </div>
              ) : null}
              {cargandoMsgs && mensajes.length === 0 ? (
                // Globos de mentira mientras llega lo de verdad: dice "acá va
                // una conversación, esperá" sin dejar la pantalla en blanco ni
                // mostrar la anterior.
                <div className="space-y-3 py-2">
                  {[
                    { propio: false, ancho: "w-48" },
                    { propio: false, ancho: "w-64" },
                    { propio: true, ancho: "w-40" },
                    { propio: false, ancho: "w-56" },
                    { propio: true, ancho: "w-52" },
                  ].map((f, i) => (
                    <div
                      key={i}
                      className={`flex items-end gap-2 ${f.propio ? "justify-end" : ""}`}
                    >
                      {!f.propio ? (
                        <span className="h-[34px] w-[34px] shrink-0 animate-pulse rounded-full bg-white/70" />
                      ) : null}
                      <span
                        className={`h-9 animate-pulse rounded-xl ${f.ancho} ${
                          f.propio ? "bg-[#D8EBDA]" : "bg-white/80"
                        }`}
                      />
                    </div>
                  ))}
                </div>
              ) : mensajes.length === 0 && errorMsgs ? null : mensajes.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-8 text-center">
                  <MessagesSquare className="h-16 w-16 text-[#4FAEB2]/35" strokeWidth={1.2} />
                  <p className="mt-3 max-w-sm text-[15px] leading-relaxed text-slate-500">
                    {enBusqueda
                      ? "Ningún mensaje coincide con la búsqueda."
                      : "Escribí algo, mandá un archivo o grabá un audio."}
                  </p>
                </div>
              ) : (
                mensajes.map((m, i) => {
                  const previo = mensajes[i - 1];
                  const nuevoDia =
                    !previo || diaLabel(previo.created_at) !== diaLabel(m.created_at);
                  // Mensajes seguidos de la misma persona no repiten el nombre.
                  const seguido = previo && previo.usuario_id === m.usuario_id && !nuevoDia;
                  const c = colorDe(m.autor);
                  return (
                    <div key={m.id}>
                      {nuevoDia ? (
                        <div className="my-4 flex justify-center">
                          <span className="rounded-full bg-white px-3.5 py-1 text-[12px] font-medium text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.08)]">
                            {diaLabel(m.created_at)}
                          </span>
                        </div>
                      ) : null}
                      <div
                        id={`msg-${m.id}`}
                        className={`group relative flex gap-2 rounded-lg transition-colors duration-700 ${
                          m.propio ? "justify-end" : "justify-start"
                        } ${resaltado === m.id ? "bg-[#4FAEB2]/20" : ""}`}
                      >
                        {/* La cara va por fuera del globo y sólo en el último de
                            una tanda: repetirla en cada renglón parte la lectura
                            de una misma intervención. En lo propio no va: ya se
                            sabe de quién es, y ocupa lugar. */}
                        {!m.propio ? (
                          // En un audio la foto va a media altura, al lado del botón de reproducir;
                          // en el resto, abajo, pegada a la última línea del mensaje.
                          <span className={`${!m.texto && !m.eliminado && m.adjuntos.length > 0 && m.adjuntos.every((x) => tipoDe(x) === "audio") ? "self-center" : "self-end"} ${seguido ? "invisible" : ""}`}>
                            <button
                              type="button"
                              onClick={() => m.usuario_id && setPerfilVer(m.usuario_id)}
                              title={`Ver el perfil de ${nombreCapitular(m.autor)}`}
                              className="rounded-full"
                            >
                              <Avatar nombre={m.autor} url={m.autor_avatar} size={34} />
                            </button>
                          </span>
                        ) : null}
                        <div
                          onContextMenu={(e) => {
                            if (m.eliminado || m.pendiente || editando?.id === m.id) return;
                            e.preventDefault();
                            abrirMenu(m, m.propio ? e.clientX + 236 : e.clientX, e.clientY);
                          }}
                          // Un mensaje que es solo una foto o un video: casi sin margen, para que la
                          // imagen llene el globo en vez de flotar adentro de un recuadro.
                          className={`relative max-w-[78%] rounded-xl text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.12)] ${
                            !m.texto && !m.cita && !m.eliminado && m.adjuntos.length > 0 && m.adjuntos.every((x) => { const t = tipoDe(x); return (t === "imagen" || t === "video") && !!x.url; })
                              ? "p-1.5"
                              : m.adjuntos.length > 0 && !m.eliminado && !m.cita
                                ? "px-2 pb-2 pt-2"
                                : "px-3.5 py-2"
                          } ${
                            Object.keys(m.reacciones).length > 0 ? "mb-4" : ""
                          } ${m.propio ? GLOBO_PROPIO : "bg-white"}`}
                        >

                          {/* La flechita del menú, como en WhatsApp: aparece al pasar el mouse
                              (en el celular queda siempre a la vista). */}
                          {!m.eliminado && !m.pendiente && editando?.id !== m.id ? (
                            <button
                              type="button"
                              aria-label="Opciones del mensaje"
                              onClick={(e) => {
                                const r = e.currentTarget.getBoundingClientRect();
                                abrirMenu(m, m.propio ? r.right : r.left, r.bottom);
                              }}
                              className={`absolute right-1 top-1 z-10 flex h-6 w-6 items-center justify-center rounded-full text-slate-500 shadow-[0_0_6px_4px_rgba(255,255,255,0.35)] transition-opacity hover:text-slate-800 focus:opacity-100 [@media(hover:none)]:opacity-80 ${
                                m.propio ? GLOBO_PROPIO : "bg-white"
                              } ${menuMsg?.m.id === m.id ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
                            >
                              <ChevronDown className="h-4 w-4" />
                            </button>
                          ) : null}
                          {/* El nombre va DENTRO del globo: afuera, sobre el
                              fondo, los colores claros de la paleta no llegan a
                              contrastar y el renglón se pierde. */}
                          {!seguido && !m.propio && salaActual.tipo === "grupo" ? (
                            <button
                              type="button"
                              onClick={() => m.usuario_id && setPerfilVer(m.usuario_id)}
                              className="mb-0.5 block text-left text-[13px] font-semibold hover:underline"
                              style={{ color: c }}
                            >
                              {nombreCapitular(m.autor)}
                            </button>
                          ) : null}
                          {m.cita ? (
                            <div className="mb-1.5 border-l-[3px] border-[#4FAEB2] pl-2.5 text-[13px]">
                              <span className="block font-semibold text-[#2F6E71]">
                                {nombreCapitular(m.cita.autor)}
                              </span>
                              <span className="line-clamp-2 text-slate-500">
                                {m.cita.texto ?? "Mensaje eliminado"}
                              </span>
                            </div>
                          ) : null}
                          {m.eliminado ? (
                            <p className="text-[14px] italic opacity-60">Mensaje eliminado</p>
                          ) : (
                            <>
                              {/* Primero lo adjunto y debajo el texto, como un pie de foto. */}
                              {m.adjuntos.map((a, k) => (
                                <div key={a.path} className={k > 0 ? "mt-1.5" : ""}>
                                  <Adjuntito
                                    a={a}
                                    onVer={() => abrirVisor(a)}
                                    onDescargar={() => void descargar(a)}
                                  />
                                </div>
                              ))}
                              {m.texto ? (
                                <p className={`flow-root whitespace-pre-wrap break-words text-[14.5px] leading-relaxed ${m.adjuntos.length > 0 ? "mt-1.5 px-0.5" : ""}`}>
                                  <TextoConEnlaces
                                    texto={m.texto}
                                    propio={m.propio}
                                    menciones={nombresMencionables}
                                    onMencion={setPerfilVer}
                                  />
                                  {/* Hora y visto al final, como en WhatsApp: en la última línea si
                                      entran; si no, en una línea propia abajo a la derecha. */}
                                  <span className="float-right ml-2 mt-[9px] text-[11px] leading-none text-slate-400">
                                    {m.fijado ? <Pin className="mr-0.5 inline h-3 w-3 -translate-y-px" /> : null}
                                    {m.destacado ? <Star className="mr-0.5 inline h-3 w-3 -translate-y-px fill-amber-400 text-amber-500" /> : null}
                                    {m.pendiente
                                      ? "enviando…"
                                      : `${m.editado_at ? "editado · " : ""}${hora(m.created_at)}`}
                                    {" "}
                                    {m.propio && !m.pendiente ? (
                                      <Visto
                                        leidoPor={m.leido_por}
                                        destinatarios={m.destinatarios}
                                        nombres={m.leido_por_nombres}
                                      />
                                    ) : null}
                                  </span>
                                </p>
                              ) : null}
                            </>
                          )}
                          {!m.texto || m.eliminado ? (
                            <div className="mt-1 px-1 text-right text-[11px] text-slate-400">
                              {m.fijado ? <Pin className="mr-0.5 inline h-3 w-3 -translate-y-px" /> : null}
                              {m.destacado ? <Star className="mr-0.5 inline h-3 w-3 -translate-y-px fill-amber-400 text-amber-500" /> : null}
                              {m.pendiente ? "enviando… " : m.editado_at ? "editado · " : ""}
                              {m.pendiente ? "" : hora(m.created_at)}
                              {" "}
                                    {m.propio && !m.pendiente ? (
                                      <Visto
                                        leidoPor={m.leido_por}
                                        destinatarios={m.destinatarios}
                                        nombres={m.leido_por_nombres}
                                      />
                                    ) : null}
                            </div>
                          ) : null}

                          {/* Las reacciones cuelgan del borde del globo, no lo
                              ensanchan: son un comentario sobre el mensaje, no
                              parte de él. */}
                          {Object.keys(m.reacciones).length > 0 ? (
                            <div
                              className={`absolute -bottom-3.5 z-10 flex flex-wrap gap-1 ${
                                m.propio ? "right-2" : "left-2.5"
                              }`}
                            >
                              {Object.entries(m.reacciones).map(([emoji, quienes]) => {
                                const nombres = (m.reacciones_nombres?.[emoji] ?? []).map((n) =>
                                  nombreCorto(n)
                                );
                                const caras = m.reacciones_avatares?.[emoji] ?? [];
                                return (
                                  <span key={emoji} className="group/reac relative">
                                    <button
                                      type="button"
                                      onClick={() => void reaccionar(m.id, emoji)}
                                      // `title` como respaldo: si el hover del
                                      // globito no llega, el navegador lo dice igual.
                                      title={nombres.join(", ")}
                                      className="flex items-center gap-1 rounded-full bg-[#DDEFF0] px-1.5 py-[3px] leading-none shadow-[0_1px_2px_rgba(15,23,42,0.15)] transition-colors hover:bg-[#CBE6E8]"
                                    >
                                      <span className="text-[13px]">{emoji}</span>
                                      {/* Las caras de quienes reaccionaron, en
                                          vez de un número: se ve quién sin abrir
                                          nada. Más de tres serían ilegibles. */}
                                      <span className="flex -space-x-1.5">
                                        {nombres.slice(0, 3).map((n, i) => (
                                          <span
                                            key={`${n}-${i}`}
                                            className="rounded-full ring-[1.5px] ring-white"
                                          >
                                            <Avatar nombre={n} url={caras[i]} size={17} />
                                          </span>
                                        ))}
                                      </span>
                                      {quienes.length > 3 ? (
                                        <span className="text-[10px] font-semibold text-slate-500">
                                          +{quienes.length - 3}
                                        </span>
                                      ) : null}
                                    </button>
                                    {nombres.length > 0 ? (
                                      <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-800 px-2 py-1 text-[11px] font-medium text-white shadow-lg group-hover/reac:block">
                                        {emoji} {nombres.join(", ")}
                                      </span>
                                    ) : null}
                                  </span>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>

                        {/* Acciones: aparecen al pasar el mouse, para no
                            competir con el texto en reposo.

                            En los mensajes propios van ANTES del globo: aunque
                            estén invisibles ocupan su ancho, y puestas después
                            empujaban el globo hacia adentro — nunca llegaba al
                            borde derecho. */}
                        {!m.eliminado && !m.pendiente ? (
                          <div
                            className={`flex shrink-0 items-center self-center opacity-0 transition-opacity group-hover:opacity-100 ${
                              m.propio ? "order-first" : ""
                            }`}
                          >
                            <button
                              type="button"
                              title="Reaccionar"
                              onClick={(e) => {
                                const r = e.currentTarget.getBoundingClientRect();
                                abrirMenu(m, m.propio ? r.right : r.left, r.bottom);
                              }}
                              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/80 text-slate-500 shadow-sm hover:text-[#2F6E71]"
                            >
                              <Smile className="h-4 w-4" />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={finRef} />
            </div>

            {/* --- Redacción ---------------------------------------------------- */}
            <div className="border-t border-[#4FAEB2]/15 bg-white px-3 py-3 sm:px-4">
              {editando ? (
                <div className="mb-2 flex items-start gap-2 rounded-lg border-l-2 border-[#4FAEB2] bg-slate-50 px-2.5 py-1.5">
                  <Pencil className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2F6E71]" />
                  <div className="min-w-0 flex-1">
                    <span className="block text-[10.5px] font-semibold text-[#2F6E71]">Editando mensaje</span>
                    <span className="line-clamp-2 text-[11px] text-slate-500">{editando.texto}</span>
                  </div>
                  <button type="button" onClick={cancelarEdicion} aria-label="Cancelar edición" title="Cancelar (Esc)">
                    <X className="h-3.5 w-3.5 text-slate-400 hover:text-slate-700" />
                  </button>
                </div>
              ) : null}
              {citando ? (
                <div className="mb-2 flex items-start gap-2 rounded-lg border-l-2 border-[#4FAEB2] bg-slate-50 px-2.5 py-1.5">
                  <div className="min-w-0 flex-1">
                    <span className="block text-[10.5px] font-semibold text-[#2F6E71]">
                      Respondiendo a {nombreCorto(citando.autor)}
                    </span>
                    <span className="line-clamp-2 text-[11px] text-slate-500">
                      {citando.texto ?? "📎 Archivo"}
                    </span>
                  </div>
                  <button type="button" onClick={() => setCitando(null)} aria-label="Cancelar respuesta">
                    <X className="h-3.5 w-3.5 text-slate-400 hover:text-slate-700" />
                  </button>
                </div>
              ) : null}
              {adjuntos.length > 0 ? (
                <div className="mb-2 flex flex-wrap gap-2">
                  {adjuntos.map((a) => {
                    const previa = previas[a.path] ?? (tipoDe(a) === "imagen" ? a.url : null);
                    const { Icono, color, fondo } = pintaDeArchivo(a);
                    return (
                      <span
                        key={a.path}
                        className="relative flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white py-1.5 pl-1.5 pr-8 shadow-[0_1px_2px_rgba(15,23,42,0.05)]"
                      >
                        {previa ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={previa} alt="" className="h-12 w-12 shrink-0 rounded-lg bg-slate-100 object-cover" />
                        ) : (
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg" style={{ background: fondo, color }}>
                            <Icono className="h-5 w-5" />
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className="block max-w-[170px] truncate text-[12px] font-semibold text-slate-700">{a.nombre}</span>
                          <span className="block text-[10.5px] uppercase text-slate-400">
                            {(a.nombre.split(".").pop() ?? "").slice(0, 5)} · {pesoLegible(a.size_bytes)}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setAdjuntos((p) => p.filter((x) => x.path !== a.path))}
                          aria-label={`Quitar ${a.nombre}`}
                          title="Quitar"
                          className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              ) : null}
              {/* Una tarjeta grande con el clip a la izquierda y las acciones
                  abajo a la derecha: se lee como una hoja donde escribir, no
                  como una barra de controles. */}
              <div className="rounded-2xl border border-[#4FAEB2]/25 bg-white px-2 py-1.5 shadow-[0_1px_5px_rgba(47,110,113,0.10)] transition-colors focus-within:border-[#4FAEB2] focus-within:shadow-[0_2px_10px_rgba(79,174,178,0.18)]">
                {/* Una sola fila: clip, texto, micrófono y enviar, todos a la misma altura. Al
                    crecer el texto, los botones se quedan abajo, junto a la última línea. */}
                <div className="flex items-end gap-1.5">
                <span className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setAdjMenu((v) => !v)}
                  disabled={subiendo}
                  title="Adjuntar"
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-slate-100 hover:text-[#2F6E71] disabled:opacity-40 ${
                    adjMenu ? "bg-slate-100 text-[#2F6E71]" : "text-slate-400"
                  }`}
                >
                  {subiendo ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Paperclip className="h-[18px] w-[18px]" />}
                </button>
                {adjMenu ? (
                  <>
                    <div className="fixed inset-0 z-40" onMouseDown={() => setAdjMenu(false)} />
                    <div role="menu" className="absolute bottom-full left-0 z-50 mb-2 w-56 rounded-2xl bg-white py-2 shadow-xl ring-1 ring-slate-200">
                      {(
                        [
                          { icono: FileText, color: "text-violet-500", label: "Documento", accept: "" },
                          { icono: ImageIcon, color: "text-sky-500", label: "Fotos y videos", accept: "image/*,video/*" },
                          { icono: Camera, color: "text-pink-500", label: "Cámara", accept: "camara" },
                          { icono: Headphones, color: "text-orange-500", label: "Audio", accept: "audio/*" },
                        ] as const
                      ).map((op) => {
                        const Icono = op.icono;
                        return (
                          <button
                            key={op.label}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setAdjMenu(false);
                              if (op.accept === "camara") {
                                // En el celular, la cámara del teléfono; en la computadora, la webcam.
                                if (window.matchMedia("(pointer: coarse)").matches) camaraInputRef.current?.click();
                                else setCamaraAbierta(true);
                                return;
                              }
                              const inp = fileRef.current;
                              if (!inp) return;
                              if (op.accept) inp.accept = op.accept;
                              else inp.removeAttribute("accept");
                              inp.click();
                            }}
                            className="flex w-full items-center gap-3.5 px-4 py-2.5 text-left text-[14.5px] font-medium text-slate-700 transition-colors hover:bg-slate-50"
                          >
                            <Icono className={`h-5 w-5 shrink-0 ${op.color}`} />
                            {op.label}
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : null}
                </span>
                {grabando ? (
                  <div className="flex min-h-[36px] flex-1 items-center gap-2.5 rounded-xl bg-rose-50 px-3 text-rose-700">
                    <span className="relative flex h-3 w-3 shrink-0">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500 opacity-70" />
                      <span className="relative inline-flex h-3 w-3 rounded-full bg-rose-600" />
                    </span>
                    <span className="text-[14px] font-semibold">Grabando audio</span>
                    <span className="hidden text-[12px] text-rose-500 sm:inline">· al parar se envía</span>
                    <span className="text-[14px] tabular-nums">{mmss(segGrabando)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        descartarAudioRef.current = true;
                        recRef.current?.stop();
                      }}
                      className="ml-auto flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Descartar
                    </button>
                  </div>
                ) : null}
                <div className={`relative flex-1 ${grabando ? "hidden" : ""}`}>
                {sugeridosMencion.length > 0 ? (
                  <ul className="absolute bottom-full left-0 z-30 mb-1 w-60 overflow-hidden rounded-xl border border-[#4FAEB2]/25 bg-white p-1 shadow-xl">
                    {sugeridosMencion.map((m) => (
                      <li key={m.usuario_id}>
                        <button
                          type="button"
                          // `onMouseDown`: con `onClick` el textarea pierde el
                          // foco antes y el cursor se va a otro lado.
                          onMouseDown={(e) => {
                            e.preventDefault();
                            elegirMencion(m);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] text-slate-700 hover:bg-slate-50"
                        >
                          <span
                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[8px] font-bold"
                            style={{ background: `${colorDe(m.nombre)}22`, color: colorDe(m.nombre) }}
                          >
                            {inicialesNombre(m.nombre)}
                          </span>
                          <span className="min-w-0 truncate">{nombreCapitular(m.nombre)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <textarea
                  ref={areaRef}
                  rows={1}
                  value={texto}
                  onChange={(e) => {
                    setTexto(e.target.value);
                    if (e.target.value) {
                      const antes = ultimoAvisoRef.current;
                      avisarQueEscribo();
                      // `avisarQueEscribo` ya trae el freno de los dos
                      // segundos; si avanzó, es que tocaba avisar.
                      if (ultimoAvisoRef.current !== antes) avisarQueEscriboPorApi();
                    }
                    const at = detectarArroba(e.target.value, e.target.selectionStart ?? 0);
                    setConsultaMencion(at ? at.frag : null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && consultaMencion != null) {
                      e.preventDefault();
                      setConsultaMencion(null);
                      return;
                    }
                    if (e.key === "Escape" && editando) {
                      e.preventDefault();
                      cancelarEdicion();
                      return;
                    }
                    // Con el menú abierto, Enter elige la sugerencia.
                    if (e.key === "Enter" && !e.shiftKey && sugeridosMencion.length > 0) {
                      e.preventDefault();
                      elegirMencion(sugeridosMencion[0]);
                      return;
                    }
                    // Enter envía; Shift+Enter hace salto de línea, como en Bitrix.
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void enviar();
                    }
                  }}
                  onPaste={(e) => {
                    const imgs = Array.from(e.clipboardData?.items ?? [])
                      .filter((i) => i.kind === "file")
                      .map((i) => i.getAsFile())
                      .filter((f): f is File => !!f && f.size > 0);
                    if (imgs.length > 0) {
                      e.preventDefault();
                      void subirArchivos(imgs);
                    }
                  }}
                  placeholder="Escribí @ para mencionar a alguien"
                  className="chat-scroll block min-h-[36px] w-full resize-none bg-transparent pr-1 py-[6px] text-[14.5px] leading-[24px] text-slate-800 placeholder:text-slate-400 focus:outline-none"
                />
                </div>

                <div className="relative flex shrink-0 items-center gap-1">
                  {emojisAbierto ? (
                    <>
                      <button
                        type="button"
                        aria-label="Cerrar emojis"
                        className="fixed inset-0 z-30 cursor-default"
                        onClick={() => setEmojisAbierto(false)}
                      />
                      <div className="absolute bottom-full right-0 z-40 mb-2 max-h-72 w-[296px] chat-scroll overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                        {EMOJIS_CUADRO.map((g) => (
                          <div key={g.titulo}>
                            <p className="px-1 pb-1 pt-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                              {g.titulo}
                            </p>
                            <div className="grid grid-cols-8">
                              {g.lista.map((e) => (
                                <button
                                  key={e}
                                  type="button"
                                  // `onMouseDown`: que el cuadro no pierda el cursor.
                                  onMouseDown={(ev) => {
                                    ev.preventDefault();
                                    ponerEmoji(e);
                                  }}
                                  className="flex h-[35px] items-center justify-center rounded-lg text-[20px] leading-none transition-colors hover:bg-slate-100"
                                >
                                  {e}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setEmojisAbierto((v) => !v)}
                    title="Emojis"
                    className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                      emojisAbierto ? "bg-slate-100 text-[#2F6E71]" : "text-slate-400 hover:bg-slate-100 hover:text-[#2F6E71]"
                    }`}
                  >
                    <Smile className="h-[18px] w-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={alternarGrabacion}
                    title={grabando ? "Detener y enviar audio" : "Grabar audio"}
                    className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                      grabando
                        ? "bg-rose-600 text-white hover:bg-rose-700"
                        : "text-slate-400 hover:bg-slate-100 hover:text-[#2F6E71]"
                    }`}
                  >
                    {grabando ? <Square className="h-[18px] w-[18px]" /> : <Mic className="h-[18px] w-[18px]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void enviar()}
                    disabled={enviando || (!texto.trim() && adjuntos.length === 0)}
                    title="Enviar"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-[#4FAEB2] text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    <Send className="h-[18px] w-[18px]" />
                  </button>
                </div>
                </div>
              </div>
              <input
                ref={fileRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  void subirArchivos(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              <input
                ref={camaraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void subirArchivos(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              {camaraAbierta ? (
                <CamaraModal onCerrar={() => setCamaraAbierta(false)} onFoto={(f) => void subirArchivos([f])} />
              ) : null}
            </div>
          </>
        )}
      </section>

      {/* --- Acerca del chat ---------------------------------------------------
          Columna de tarjetas sobre fondo gris: cada bloque se lee solo, y lo
          que no hay simplemente no ocupa lugar. */}
      {panel && salaActual ? (
        <aside
          className={`flex flex-col overflow-hidden rounded-2xl border border-[#4FAEB2]/20 bg-[#F4F8F8] shadow-[0_2px_12px_rgba(47,110,113,0.08)] ${
            mobile ? "absolute inset-0 z-20" : "ml-3 w-80 shrink-0"
          }`}
        >
          <div className="flex items-center gap-2 border-b border-[#4FAEB2]/15 bg-white px-3 py-3">
            <button
              type="button"
              onClick={() => setPanel(null)}
              aria-label="Cerrar el panel"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
            <h3 className="text-[14px] font-semibold text-slate-800">Acerca del chat</h3>
          </div>

          <div className="min-h-0 flex-1 space-y-3 chat-scroll overflow-y-auto p-3">
            {/* Identidad. En un grupo, un administrador la edita acá mismo:
                el nombre, la descripción y la foto son del grupo y cambian
                cuando el grupo cambia. */}
            <div className="rounded-2xl bg-white p-4 text-center shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
              <div className="relative mx-auto w-20">
                <Avatar
                  nombre={salaActual.nombre}
                  url={salaActual.avatar_url}
                  size={80}
                  icono={salaActual.tipo === "grupo" ? <Users className="h-8 w-8" /> : undefined}
                />
                {puedoEditarGrupo ? (
                  <button
                    type="button"
                    onClick={() => fotoGrupoRef.current?.click()}
                    disabled={subiendoFotoGrupo}
                    title="Cambiar la foto del grupo"
                    className="absolute inset-0 flex items-center justify-center rounded-full bg-slate-900/50 opacity-0 transition-opacity hover:opacity-100"
                  >
                    {subiendoFotoGrupo ? (
                      <Loader2 className="h-5 w-5 animate-spin text-white" />
                    ) : (
                      <Camera className="h-5 w-5 text-white" />
                    )}
                  </button>
                ) : null}
              </div>
              {puedoEditarGrupo ? (
                <input
                  ref={fotoGrupoRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void cambiarFotoGrupo(f);
                  }}
                />
              ) : null}

              {editandoGrupo ? (
                <div className="mt-3 space-y-2 text-left">
                  <label className="block">
                    <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                      Nombre
                    </span>
                    <input
                      autoFocus
                      value={editandoGrupo.nombre}
                      maxLength={80}
                      onChange={(e) =>
                        setEditandoGrupo((g) => (g ? { ...g, nombre: e.target.value } : g))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void guardarGrupo();
                        if (e.key === "Escape") setEditandoGrupo(null);
                      }}
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-[13px] text-slate-800 focus:border-[#4FAEB2] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                      Descripción
                    </span>
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={editandoGrupo.descripcion}
                      onChange={(e) =>
                        setEditandoGrupo((g) => (g ? { ...g, descripcion: e.target.value } : g))
                      }
                      placeholder="Para qué es este grupo"
                      className="w-full resize-none rounded-xl border border-slate-200 px-2.5 py-1.5 text-[12.5px] leading-relaxed text-slate-700 placeholder:text-slate-400 focus:border-[#4FAEB2] focus:outline-none"
                    />
                  </label>
                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    {salaActual.avatar_url ? (
                      <button
                        type="button"
                        onClick={() => void quitarFotoGrupo()}
                        className="mr-auto text-[11px] text-slate-400 hover:text-rose-600"
                      >
                        Quitar foto
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setEditandoGrupo(null)}
                      className="rounded-lg px-2.5 py-1 text-[12px] text-slate-500 hover:bg-slate-100"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => void guardarGrupo()}
                      disabled={guardandoGrupo}
                      className="flex items-center gap-1.5 rounded-lg bg-[#4FAEB2] px-3 py-1 text-[12px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {guardandoGrupo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      Guardar
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="mt-2.5 text-[15px] font-semibold text-slate-800">
                    {nombreCapitular(salaActual.nombre)}
                  </p>
                  <p className="text-[12px] text-slate-400">
                    {salaActual.tipo === "grupo"
                      ? `Grupo · ${salaActual.miembros} integrantes`
                      : "Conversación directa"}
                  </p>
                  {salaActual.descripcion ? (
                    <p className="mt-2 whitespace-pre-wrap text-[12px] leading-relaxed text-slate-600">
                      {salaActual.descripcion}
                    </p>
                  ) : null}
                  {salaActual.tipo === "grupo" ? (
                    <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">
                      {salaActual.miembros_nombres.map((n) => nombreCapitular(n)).join(" · ")}
                    </p>
                  ) : null}
                  {puedoEditarGrupo ? (
                    <button
                      type="button"
                      onClick={() =>
                        setEditandoGrupo({
                          nombre: salaActual.nombre,
                          descripcion: salaActual.descripcion ?? "",
                        })
                      }
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#4FAEB2]/12 px-3 py-1.5 text-[12px] font-semibold text-[#2F6E71] transition-colors hover:bg-[#4FAEB2]/20"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Editar grupo
                    </button>
                  ) : salaActual.tipo === "grupo" ? (
                    <p className="mt-3 text-[11px] text-slate-400">
                      Sólo un administrador del grupo puede editarlo.
                    </p>
                  ) : null}
                </>
              )}
            </div>

            {/* Integrantes */}
            {salaActual.tipo === "grupo" ? (
              <div className="rounded-2xl bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-slate-800">
                    Integrantes · {miembrosSala.length}
                  </p>
                  {puedoEditarGrupo ? (
                    <button
                      type="button"
                      onClick={() => setSumando(sumando === null ? "" : null)}
                      className="flex items-center gap-1 rounded-lg bg-[#4FAEB2]/12 px-2 py-1 text-[11.5px] font-semibold text-[#2F6E71] transition-colors hover:bg-[#4FAEB2]/20"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Agregar
                    </button>
                  ) : null}
                </div>

                {sumando !== null ? (
                  <div className="mb-2 rounded-xl border border-slate-200 p-2">
                    <div className="mb-1.5 flex items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-1">
                      <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <input
                        autoFocus
                        value={sumando}
                        onChange={(e) => setSumando(e.target.value)}
                        placeholder="Buscar a alguien"
                        className="min-w-0 flex-1 bg-transparent text-[12px] focus:outline-none"
                      />
                    </div>
                    <ul className="max-h-44 chat-scroll overflow-y-auto">
                      {candidatosASumar.length === 0 ? (
                        <li className="px-1 py-1.5 text-[11.5px] text-slate-400">
                          {sumando.trim()
                            ? "Nadie coincide, o ya está en el grupo."
                            : "Escribí un nombre."}
                        </li>
                      ) : (
                        candidatosASumar.map((u) => (
                          <li key={u.id}>
                            <button
                              type="button"
                              disabled={tocandoMiembros}
                              onClick={() => void tocarMiembros({ agregar: [u.id] })}
                              className="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left transition-colors hover:bg-slate-50 disabled:opacity-50"
                            >
                              <Avatar nombre={u.nombre} url={u.avatar_url} size={26} />
                              <span className="min-w-0 flex-1 truncate text-[12px] text-slate-700">
                                {nombreCapitular(u.nombre)}
                              </span>
                              <UserPlus className="h-3.5 w-3.5 shrink-0 text-[#4FAEB2]" />
                            </button>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                ) : null}

                <ul className="space-y-0.5">
                  {miembrosSala.map((m) => (
                    <li
                      key={m.usuario_id}
                      className="group/mi flex items-center gap-2 rounded-lg px-1 py-1.5"
                    >
                      {/* La corona va sobre el avatar: así se ve quién manda
                          mirando las caras, sin leer una línea por persona. */}
                      <span
                        className="relative shrink-0 cursor-pointer"
                        role="button"
                        title="Ver su perfil"
                        onClick={() => setPerfilVer(m.usuario_id)}
                      >
                        <Avatar nombre={m.nombre} url={m.avatar_url} size={30} />
                        {m.rol === "admin" ? (
                          <Crown
                            className="absolute -right-1 -top-1.5 h-3.5 w-3.5 -rotate-12 fill-[#F5B301] text-[#B57F00]"
                            strokeWidth={1.5}
                          />
                        ) : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1 truncate text-[12.5px] font-medium text-slate-700">
                          {nombreCapitular(m.nombre)}
                          {m.propio ? " (vos)" : ""}
                        </span>
                        {m.rol === "admin" ? (
                          <span className="flex items-center gap-1 text-[10.5px] font-semibold text-[#B57F00]">
                            <Crown className="h-3 w-3 fill-[#F5B301] text-[#B57F00]" strokeWidth={1.5} />
                            Administrador
                          </span>
                        ) : null}
                      </span>
                      {/* Nombrar y sacar es de un admin; salir es de
                          cualquiera. Puede degradarse a sí mismo, que es el
                          paso previo a irse dejando el grupo administrado. */}
                      {puedoEditarGrupo ? (
                        <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/mi:opacity-100">
                          <button
                            type="button"
                            disabled={tocandoMiembros}
                            onClick={() =>
                              void tocarMiembros(
                                m.rol === "admin"
                                  ? { degradar: [m.usuario_id] }
                                  : { promover: [m.usuario_id] }
                              )
                            }
                            title={
                              m.rol === "admin"
                                ? `Quitarle a ${nombreCorto(m.nombre)} el rol de administrador`
                                : `Hacer administrador a ${nombreCorto(m.nombre)}`
                            }
                            className={`rounded-lg p-1 transition-colors disabled:opacity-40 ${
                              m.rol === "admin"
                                ? "text-[#B57F00] hover:text-slate-400"
                                : "text-slate-300 hover:text-[#B57F00]"
                            }`}
                          >
                            <Crown
                              className={`h-4 w-4 ${m.rol === "admin" ? "fill-[#F5B301]" : ""}`}
                              strokeWidth={1.5}
                            />
                          </button>
                          {!m.propio ? (
                            <button
                              type="button"
                              disabled={tocandoMiembros}
                              onClick={() => void tocarMiembros({ quitar: [m.usuario_id] })}
                              title={`Sacar a ${nombreCorto(m.nombre)} del grupo`}
                              className="rounded-lg p-1 text-slate-300 transition-colors hover:text-rose-600 disabled:opacity-40"
                            >
                              <UserMinus className="h-4 w-4" />
                            </button>
                          ) : null}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  disabled={tocandoMiembros}
                  onClick={() => {
                    if (!perfil) return;
                    void tocarMiembros({ quitar: [perfil.usuario_id] });
                  }}
                  className="mt-2 w-full rounded-lg border border-slate-200 py-1.5 text-[12px] font-semibold text-slate-500 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                >
                  Salir del grupo
                </button>
              </div>
            ) : null}

            {/* Resumen de lo compartido */}
            <div className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
              {(
                [
                  { id: "archivos", icono: <FileText className="h-4 w-4" />, txt: "Documentos", n: biblioteca?.archivos.length },
                  { id: "imagenes", icono: <ImageIcon className="h-4 w-4" />, txt: "Fotos y videos", n: biblioteca?.imagenes.length },
                  { id: "audios", icono: <Mic className="h-4 w-4" />, txt: "Audios", n: biblioteca?.audios.length },
                  { id: "enlaces", icono: <Link2 className="h-4 w-4" />, txt: "Enlaces", n: biblioteca?.enlaces.length },
                ] as const
              ).map((f) => {
                const sel = filtroBiblio === f.id;
                return (
                  // Tocar un tipo muestra sólo eso abajo; tocarlo otra vez vuelve a mostrar todo.
                  <button
                    key={f.txt}
                    type="button"
                    onClick={() => setFiltroBiblio(sel ? null : f.id)}
                    aria-pressed={sel}
                    className={`flex w-full items-center gap-2.5 border-b border-slate-50 px-4 py-2.5 text-left transition-colors last:border-0 ${
                      sel ? "bg-[#4FAEB2]/10" : "hover:bg-slate-50"
                    }`}
                  >
                    <span className="text-[#4FAEB2]">{f.icono}</span>
                    <span className={`flex-1 text-[13px] ${sel ? "font-semibold text-[#2F6E71]" : "font-medium text-slate-700"}`}>
                      {f.txt}
                    </span>
                    <span className="min-w-[22px] rounded-full bg-slate-100 px-1.5 py-0.5 text-center text-[11px] font-semibold text-slate-500">
                      {cargandoBiblio ? "…" : f.n ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>
            {filtroBiblio ? (
              <button
                type="button"
                onClick={() => setFiltroBiblio(null)}
                className="px-1 text-left text-[11.5px] font-medium text-[#2F6E71] hover:underline"
              >
                ← Ver todo
              </button>
            ) : null}

            {cargandoBiblio && !biblioteca ? (
              <p className="px-1 text-[12px] text-slate-400">Cargando…</p>
            ) : null}

            {/* Imágenes */}
            {biblioteca && biblioteca.imagenes.length > 0 && (!filtroBiblio || filtroBiblio === "imagenes") ? (
              <div className="rounded-2xl bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
                <p className="mb-2 text-[13px] font-semibold text-slate-800">Fotos y videos</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(filtroBiblio === "imagenes" ? biblioteca.imagenes : biblioteca.imagenes.slice(0, 12)).map((a) =>
                    a.url ? (
                      <a
                        key={a.path}
                        href={a.url}
                        target="_blank"
                        rel="noreferrer"
                        title={`${a.nombre} · ${nombreCorto(a.autor)}`}
                        className="aspect-square overflow-hidden rounded-lg bg-slate-100"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={a.url}
                          alt={a.nombre}
                          className="h-full w-full object-cover transition-transform hover:scale-105"
                        />
                      </a>
                    ) : null
                  )}
                </div>
              </div>
            ) : null}

            {/* Audios: se escuchan ahí mismo */}
            {biblioteca && biblioteca.audios.length > 0 && (!filtroBiblio || filtroBiblio === "audios") ? (
              <div className="rounded-2xl bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
                <p className="mb-2 text-[13px] font-semibold text-slate-800">Audios</p>
                {/* El mismo reproductor de los mensajes (barritas, avance y velocidad), no el del navegador. */}
                <ul className="space-y-2">
                  {biblioteca.audios.map((a) => (
                    <li key={a.path} className="rounded-xl bg-[#4FAEB2]/[0.07] px-2.5 pb-1.5 pt-2">
                      <span className="mb-1 flex items-center gap-1.5">
                        <Avatar nombre={a.autor} size={18} />
                        <span className="min-w-0 truncate text-[11.5px] font-medium text-slate-600">
                          {nombreCorto(a.autor)}
                        </span>
                        <span className="ml-auto shrink-0 text-[10.5px] text-slate-400">{fechaCorta(a.created_at)}</span>
                      </span>
                      {a.url ? (
                        <AudioMensaje src={a.url} onDescargar={() => void descargar({ ...a, clase: "audio" })} />
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Documentos */}
            {biblioteca && biblioteca.archivos.length > 0 && (!filtroBiblio || filtroBiblio === "archivos") ? (
              <div className="rounded-2xl bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
                <p className="mb-2 text-[13px] font-semibold text-slate-800">Documentos</p>
                <ul className="space-y-1">
                  {biblioteca.archivos.map((a) => (
                    <li key={a.path}>
                      <a
                        href={a.url ?? "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-slate-50"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#4FAEB2]/12 text-[#2F6E71]">
                          {a.mime_type.startsWith("audio/") ? (
                            <Mic className="h-4 w-4" />
                          ) : (
                            <FileText className="h-4 w-4" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-medium text-slate-700">
                            {a.nombre}
                          </span>
                          <span className="block truncate text-[10.5px] text-slate-400">
                            {pesoLegible(a.size_bytes)} · {nombreCorto(a.autor)} ·{" "}
                            {fechaCorta(a.created_at)}
                          </span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Enlaces */}
            {biblioteca && biblioteca.enlaces.length > 0 && (!filtroBiblio || filtroBiblio === "enlaces") ? (
              <div className="rounded-2xl bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
                <p className="mb-2 text-[13px] font-semibold text-slate-800">Enlaces</p>
                <ul className="space-y-1">
                  {biblioteca.enlaces.map((e, i) => (
                    <li key={`${e.url}-${i}`}>
                      <a
                        href={e.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="flex items-start gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-slate-50"
                      >
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#4FAEB2]/12 text-[#2F6E71]">
                          <Link2 className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-medium text-[#2F6E71]">
                            {e.dominio}
                          </span>
                          <span className="block truncate text-[10.5px] text-slate-400">
                            {e.url}
                          </span>
                          <span className="block text-[10.5px] text-slate-400">
                            {nombreCorto(e.autor)} · {fechaCorta(e.created_at)}
                          </span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {biblioteca &&
            biblioteca.imagenes.length +
              biblioteca.archivos.length +
              biblioteca.audios.length +
              biblioteca.enlaces.length ===
              0 ? (
              <p className="px-1 text-[12px] leading-relaxed text-slate-400">
                Todavía no se compartió ningún archivo ni enlace en esta conversación.
              </p>
            ) : null}

            {biblioteca?.truncado ? (
              <p className="px-1 text-[11px] leading-relaxed text-slate-400">
                Se muestran los archivos y enlaces de los mensajes más recientes.
              </p>
            ) : null}
          </div>
        </aside>
      ) : null}

      {/* --- Visor de imágenes -------------------------------------------------
          A pantalla completa y sobre fondo oscuro: una imagen compartida casi
          siempre es una captura que hay que leer, y en la miniatura del globo
          no se lee. */}
      {viendo?.url ? (
        <div
          className="fixed inset-0 z-[60] flex flex-col bg-slate-900/92 backdrop-blur-sm"
          onClick={() => setViendoIdx(null)}
        >
          <div
            className="flex items-center gap-3 px-4 py-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{viendo.nombre}</span>
              <span className="block text-[11px] text-white/60">
                {pesoLegible(viendo.size_bytes)}
                {galeria.length > 1 ? ` · ${(viendoIdx ?? 0) + 1} de ${galeria.length}` : ""}
              </span>
            </span>
            <a
              href={viendo.url}
              target="_blank"
              rel="noreferrer"
              title="Abrir en otra pestaña"
              className="rounded-lg p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            >
              <ExternalLink className="h-5 w-5" />
            </a>
            <button
              type="button"
              onClick={() => void descargar(viendo)}
              title="Descargar"
              className="rounded-lg p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Download className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setViendoIdx(null)}
              aria-label="Cerrar"
              className="rounded-lg p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
            {galeria.length > 1 ? (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    mover(-1);
                  }}
                  aria-label="Anterior"
                  className="absolute left-3 z-10 rounded-full bg-white/10 p-2.5 text-white transition-colors hover:bg-white/20"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    mover(1);
                  }}
                  aria-label="Siguiente"
                  className="absolute right-3 z-10 rounded-full bg-white/10 p-2.5 text-white transition-colors hover:bg-white/20"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              </>
            ) : null}

            {tipoDe(viendo) === "video" ? (
              <video
                key={viendo.path}
                src={viendo.url}
                controls
                autoPlay
                onClick={(e) => e.stopPropagation()}
                className="max-h-full max-w-full rounded-lg shadow-2xl"
              />
            ) : tipoDe(viendo) === "pdf" ? (
              // El PDF se lee acá adentro. Si el navegador no lo muestra, los
              // botones de arriba siguen estando.
              <iframe
                key={viendo.path}
                src={viendo.url}
                title={viendo.nombre}
                onClick={(e) => e.stopPropagation()}
                className="h-full w-full max-w-5xl rounded-lg bg-white shadow-2xl"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={viendo.path}
                src={viendo.url}
                alt={viendo.nombre}
                onClick={(e) => e.stopPropagation()}
                className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
              />
            )}
          </div>
        </div>
      ) : null}

      {err ? (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-[12px] text-rose-700 shadow-lg">
          {err}
          <button type="button" onClick={() => setErr(null)} className="ml-3 font-semibold">
            Cerrar
          </button>
        </div>
      ) : null}

      {/* --- Nueva conversación ------------------------------------------------ */}
      {modal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h3 className="text-[14px] font-semibold text-slate-800">Nueva conversación</h3>
              <button type="button" onClick={() => setModal(false)} aria-label="Cerrar">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3 p-4">
              <label className="block">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Nombre del grupo
                </span>
                <input
                  value={nombreGrupo}
                  onChange={(e) => setNombreGrupo(e.target.value)}
                  placeholder="Dejalo vacío para una conversación directa"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-[13px] focus:border-[#4FAEB2] focus:outline-none"
                />
              </label>
              {nombreGrupo.trim() ? (
                <label className="block">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Descripción
                  </span>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={descGrupo}
                    onChange={(e) => setDescGrupo(e.target.value)}
                    placeholder="Para qué es este grupo (se puede cambiar después)"
                    className="mt-1 w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-[12.5px] leading-relaxed focus:border-[#4FAEB2] focus:outline-none"
                  />
                </label>
              ) : null}
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Integrantes
                </span>
                <div className="mt-1 flex items-center gap-1.5 rounded-xl bg-slate-50 px-2.5 py-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={buscaUsuario}
                    onChange={(e) => setBuscaUsuario(e.target.value)}
                    placeholder="Buscar…"
                    className="w-full bg-transparent text-[12.5px] focus:outline-none"
                  />
                </div>
                <ul className="mt-1.5 max-h-56 chat-scroll overflow-y-auto rounded-xl border border-slate-100 p-1">
                  {usuariosFiltrados.map((u) => {
                    const sel = elegidos.includes(u.id);
                    return (
                      <li key={u.id}>
                        <button
                          type="button"
                          onClick={() =>
                            setElegidos((p) => (sel ? p.filter((x) => x !== u.id) : [...p, u.id]))
                          }
                          className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] transition-colors ${
                            sel ? "bg-[#4FAEB2]/10 text-[#2F6E71]" : "text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          <Avatar nombre={u.nombre} url={u.avatar_url} size={26} />
                          <span className="min-w-0 flex-1 truncate">{nombreCapitular(u.nombre)}</span>
                          {sel ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
                        </button>
                      </li>
                    );
                  })}
                  {usuariosFiltrados.length === 0 ? (
                    <li className="px-2 py-3 text-center text-[11px] text-slate-400">Sin resultados</li>
                  ) : null}
                </ul>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() => setModal(false)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-[12px] font-medium text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void crearSala()}
                disabled={elegidos.length === 0 || (elegidos.length > 1 && !nombreGrupo.trim())}
                className="rounded-xl bg-[#4FAEB2] px-3 py-2 text-[12px] font-semibold text-white disabled:opacity-40"
              >
                Crear
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Menú del mensaje (la flechita o el clic derecho), como en WhatsApp. */}
      {menuMsg
        ? (() => {
            const m = mensajes.find((x) => x.id === menuMsg.m.id) ?? menuMsg.m;
            const items: { icono: LucideIcon; label: string; accion: () => void; peligro?: boolean; mantener?: boolean }[] = [];
            if (m.propio) items.push({ icono: Info, label: "Info. del mensaje", accion: () => setInfoMsg(m) });
            items.push({ icono: Reply, label: "Responder", accion: () => setCitando(m) });
            if (m.texto || m.adjuntos.length) items.push({ icono: Copy, label: "Copiar", accion: () => void copiarMensaje(m) });
            items.push({
              icono: Smile,
              label: "Reaccionar",
              mantener: true,
              accion: () => setMenuMsg({ ...menuMsg, todos: true }),
            });
            items.push({
              icono: m.fijado ? PinOff : Pin,
              label: m.fijado ? "Desfijar" : "Fijar",
              accion: () => void marcar(m, "fijar", !m.fijado),
            });
            items.push({
              icono: m.destacado ? StarOff : Star,
              label: m.destacado ? "Quitar destacado" : "Destacar",
              accion: () => void marcar(m, "destacar", !m.destacado),
            });
            if (m.propio) {
              items.push({ icono: Pencil, label: "Editar", accion: () => empezarEdicion(m) });
            }
            if (m.propio || salaActual?.mi_rol === "admin") {
              items.push({ icono: Trash2, label: "Eliminar", peligro: true, accion: () => void borrarMensaje(m.id) });
            }
            const W = 236;
            const alto = 52 + (menuMsg.todos ? 150 : items.length * 40 + 12);
            const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
            const vh = typeof window !== "undefined" ? window.innerHeight : 800;
            const left = Math.min(Math.max(8, m.propio ? menuMsg.x - W : menuMsg.x), vw - W - 8);
            let top = menuMsg.y + 4;
            if (top + alto > vh - 8) top = Math.max(8, menuMsg.y - alto - 30);
            const yoId = yoRef.current?.id;
            const misReacciones = new Set(
              Object.entries(m.reacciones)
                .filter(([, q]) => !!yoId && q.includes(yoId))
                .map(([e]) => e)
            );
            const botonEmoji = (e: string, grande = false) => (
              <button
                key={e}
                type="button"
                onClick={() => {
                  setMenuMsg(null);
                  void reaccionar(m.id, e);
                }}
                title={`Reaccionar ${e}`}
                className={`flex items-center justify-center rounded-full leading-none transition-transform hover:scale-125 ${
                  grande ? "h-9 w-9 text-[22px]" : "h-8 w-8 text-[20px]"
                } ${misReacciones.has(e) ? "bg-slate-200" : ""}`}
              >
                {e}
              </button>
            );
            return (
              <>
                <div
                  className="fixed inset-0 z-[60]"
                  onMouseDown={() => setMenuMsg(null)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenuMsg(null);
                  }}
                />
                <div role="menu" className="fixed z-[61]" style={{ left, top, width: W }}>
                  <div className="mb-1.5 flex items-center justify-between rounded-full bg-white px-1.5 py-1 shadow-lg ring-1 ring-slate-200">
                    {EMOJIS.map((e) => botonEmoji(e))}
                    <button
                      type="button"
                      title="Más reacciones"
                      onClick={() => setMenuMsg({ ...menuMsg, todos: !menuMsg.todos })}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                  {menuMsg.todos ? (
                    <div className="grid grid-cols-6 gap-0.5 rounded-xl bg-white p-2 shadow-xl ring-1 ring-slate-200">
                      {EMOJIS_REACCION.map((e) => botonEmoji(e, true))}
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-xl bg-white py-1.5 shadow-xl ring-1 ring-slate-200">
                      {items.map((it, i) => {
                        const Icono = it.icono;
                        return (
                          <div key={it.label}>
                            {it.peligro && i > 0 ? <div className="my-1 border-t border-slate-100" /> : null}
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                if (!it.mantener) setMenuMsg(null);
                                it.accion();
                              }}
                              className={`flex w-full items-center gap-3 px-4 py-2 text-left text-[14px] transition-colors hover:bg-slate-50 ${
                                it.peligro ? "text-rose-600" : "text-slate-700"
                              }`}
                            >
                              <Icono className="h-[18px] w-[18px] shrink-0 opacity-80" />
                              {it.label}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            );
          })()
        : null}

      {/* Info. del mensaje: cuándo salió y quién ya lo leyó. */}
      {infoMsg
        ? (() => {
            const m = mensajes.find((x) => x.id === infoMsg.id) ?? infoMsg;
            const fecha = (s: string) =>
              new Date(s).toLocaleString("es-PY", { dateStyle: "medium", timeStyle: "short" });
            const faltan = Math.max(0, m.destinatarios - m.leido_por);
            return (
              <div
                className="fixed inset-0 z-[62] flex items-center justify-center bg-slate-900/40 p-4"
                onMouseDown={() => setInfoMsg(null)}
              >
                <div
                  className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl"
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-[16px] font-semibold text-slate-800">Info. del mensaje</h3>
                    <button
                      type="button"
                      onClick={() => setInfoMsg(null)}
                      aria-label="Cerrar"
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className={`mb-4 rounded-xl px-3.5 py-2 text-[14px] text-slate-700 ${GLOBO_PROPIO}`}>
                    <p className="line-clamp-4 whitespace-pre-wrap break-words">
                      {m.texto || m.adjuntos.map((a) => a.nombre).join(", ") || "Mensaje"}
                    </p>
                  </div>
                  <dl className="space-y-2.5 text-[13px]">
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Enviado</dt>
                      <dd className="text-right text-slate-800">{fecha(m.created_at)}</dd>
                    </div>
                    {m.editado_at ? (
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">Editado</dt>
                        <dd className="text-right text-slate-800">{fecha(m.editado_at)}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt className="mb-1 flex items-center gap-1.5 text-slate-500">
                        <CheckCheck className="h-4 w-4 text-sky-500" /> Leído por ({m.leido_por} de {m.destinatarios})
                      </dt>
                      <dd className="text-slate-800">
                        {m.leido_por_nombres.length
                          ? m.leido_por_nombres.map((n) => nombreCapitular(n)).join(", ")
                          : "Todavía nadie"}
                      </dd>
                    </div>
                    {faltan > 0 ? (
                      <div className="flex items-center gap-1.5 text-slate-500">
                        <Check className="h-4 w-4" />
                        {faltan === 1 ? "Falta que lo lea 1 persona" : `Falta que lo lean ${faltan} personas`}
                      </div>
                    ) : null}
                  </dl>
                </div>
              </div>
            );
          })()
        : null}

      {aviso ? (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-[63] -translate-x-1/2 rounded-full bg-slate-800 px-4 py-2 text-[13px] font-medium text-white shadow-lg">
          {aviso}
        </div>
      ) : null}

      {perfilVer ? (
        <PerfilModal
          usuarioId={perfilVer}
          onCerrar={() => setPerfilVer(null)}
          onAbrirPerfil={(id) => setPerfilVer(id)}
          onCambio={() => void recargarMiPerfil()}
          onEnviarMensaje={(id, nombre) => {
            setPerfilVer(null);
            void abrirDirecto({ id, nombre, area: "", avatar_url: null });
          }}
        />
      ) : null}
    </div>
  );
}
