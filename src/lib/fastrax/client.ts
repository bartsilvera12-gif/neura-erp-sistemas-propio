// Cliente de la API Fastrax DropShipping (manual v1.1.8).
// Endpoint POST form-urlencoded, respuesta JSON.
// El cert SSL del endpoint no valida (el propio manual aclara "SSL sin
// certificado autenticado"), así que usamos un dispatcher undici que lo acepta.
// Scope: solo este cliente, NO el fetch global del proceso.
import { Agent } from "undici";

const EMPTY = Symbol("empty");

type FastraxHeader = {
  data_sol: string;
  data_ret: string;
  estatus: string | number;
  cestatus: string;
  element: number;
  ambiente?: "H" | "P";
  [k: string]: unknown;
};

export type FastraxResponse<T = Record<string, unknown>> = Array<FastraxHeader | T>;

export interface FastraxClient {
  call<T = Record<string, unknown>>(
    ope: number,
    params?: Record<string, string | number | undefined>,
  ): Promise<FastraxResponse<T>>;
  version(): Promise<FastraxResponse>;
  listProducts(opts?: { sku?: string; blo?: "B" | "N" | "T"; mar?: string; cat?: string; gru?: string }): Promise<FastraxResponse>;
  productDetails(sku: string): Promise<FastraxResponse>;
  productsPaged(opts: { tam: number; pag?: number; blo?: "B" | "N" | "T"; mar?: string; cat?: string; gru?: string }): Promise<FastraxResponse>;
  stockPrice(opts?: { sku?: string; mar?: string; cat?: string; gru?: string }): Promise<FastraxResponse>;
  categories(): Promise<FastraxResponse>;
  brands(): Promise<FastraxResponse>;
  imagesBase64(sku: string): Promise<FastraxResponse>;
  imageBinary(sku: string | number, img: number): Promise<Uint8Array | null>;
  header(resp: FastraxResponse): FastraxHeader;
  ok(resp: FastraxResponse): boolean;
}

export interface FastraxConfig {
  url: string;
  cod: string;
  pas: string;
}

const insecureAgent = new Agent({ connect: { rejectUnauthorized: false } });

function required(env: Record<string, string | undefined>, name: string): string {
  const v = env[name];
  if (!v) throw new Error(`Falta variable de entorno ${name}`);
  return v;
}

export function makeFastraxClient(cfg?: Partial<FastraxConfig>): FastraxClient {
  const env = process.env;
  const url = cfg?.url ?? required(env, "FASTRAX_URL");
  const cod = cfg?.cod ?? required(env, "FASTRAX_COD");
  const pas = cfg?.pas ?? required(env, "FASTRAX_PAS");

  async function call<T = Record<string, unknown>>(
    ope: number,
    params: Record<string, string | number | undefined> = {},
  ): Promise<FastraxResponse<T>> {
    const body = new URLSearchParams({ cod, pas, ope: String(ope) });
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === EMPTY) continue;
      body.set(k, String(v));
    }
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      // @ts-expect-error — undici dispatcher es aceptado por el fetch de Node
      dispatcher: insecureAgent,
    });
    const text = await res.text();
    try {
      return JSON.parse(text) as FastraxResponse<T>;
    } catch {
      throw new Error(`Fastrax: respuesta no-JSON (HTTP ${res.status}): ${text.slice(0, 200)}`);
    }
  }

  /** Op 3: imagen binaria del producto (JPG/PNG/WebP). Devuelve null si no existe o es vacía. */
  async function imageBinary(sku: string | number, img: number): Promise<Uint8Array | null> {
    const body = new URLSearchParams({ cod, pas, ope: "3", sku: String(sku), img: String(img) });
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      // @ts-expect-error — undici dispatcher
      dispatcher: insecureAgent,
    });
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100) return null;
    // Magic bytes básicos
    const head = buf.subarray(0, 4).toString("hex");
    const okMagic = head.startsWith("ffd8") /* JPEG */ || head === "89504e47" /* PNG */ || head === "52494646" /* RIFF (WebP) */;
    if (!okMagic) return null;
    return new Uint8Array(buf);
  }

  const header = (resp: FastraxResponse): FastraxHeader => (resp?.[0] as FastraxHeader) ?? ({} as FastraxHeader);
  const ok = (resp: FastraxResponse) => Number(header(resp)?.estatus) === 0;

  return {
    call,
    version: () => call(10),
    listProducts: (opts = {}) => call(1, opts),
    productDetails: (sku) => call(2, { sku }),
    productsPaged: ({ tam, pag, blo = "N", mar, cat, gru }) => call(4, { tam, pag, blo, mar, cat, gru }),
    stockPrice: (opts = {}) => call(11, opts),
    categories: () => call(91),
    brands: () => call(92),
    imagesBase64: (sku) => call(94, { sku }),
    imageBinary,
    header,
    ok,
  };
}
