/**
 * Consulta de un DE por CDC ante SIFEN (WS Consulta DE, `siConsDE`).
 *
 * Petición `rEnviConsDeRequest` (dId + dCDC), respuesta `rEnviConsDeResponse`
 * (dFecProc, dCodRes, dMsgRes y, si el documento existe, `xContenDE` con el DE aprobado).
 *
 * Se usa cuando la consulta de lote ya no sirve: pasadas 48 h del envío la SET responde
 * 0364 y pide consultar cada CDC por este servicio.
 */
import type { AmbienteSifen } from "./types";
import { extractKeyAndCertFromP12 } from "./sign-xml";
import { urlConsultaDe } from "./sifen-ws-urls";
import { extraerTextoElemento, postHttpsMtls } from "./consulta-lote-sifen-test";

const SIFEN_NS = "http://ekuatia.set.gov.py/sifen/xsd";
const SOAP_ENV = "http://www.w3.org/2003/05/soap-envelope";

/** Código SET: el CDC no existe en SIFEN o el documento fue rechazado. */
export const SIFEN_CONS_DE_NO_EXISTE = "0420";

export interface ConsultaDeRespuestaParsed {
  dFecProc: string | null;
  dCodRes: string | null;
  dMsgRes: string | null;
  /** La respuesta trae el documento (`xContenDE`) con el mismo CDC consultado. */
  documentoEncontrado: boolean;
  dProtAut: string | null;
  httpStatus: number;
  soapFault: boolean;
  faultString: string | null;
  cuerpoSoapCrudo: string;
}

function generarDId(): number {
  const n = Number(BigInt(Date.now()) % BigInt("999999999999999"));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

export function parsearRespuestaConsultaDe(
  xml: string,
  cdc: string
): Omit<ConsultaDeRespuestaParsed, "httpStatus"> {
  if (/<(?:[^\s/>:]+:)?fault\b/i.test(xml) || /<faultstring>/i.test(xml)) {
    return {
      dFecProc: null,
      dCodRes: null,
      dMsgRes: null,
      documentoEncontrado: false,
      dProtAut: null,
      soapFault: true,
      faultString:
        extraerTextoElemento(xml, "faultstring") ?? extraerTextoElemento(xml, "Text") ?? "Fault SOAP",
      cuerpoSoapCrudo: xml,
    };
  }
  const m = xml.match(/<(?:[^\s/>:]+:)?xContenDE\b[^>]*>([\s\S]*?)<\/(?:[^\s/>:]+:)?xContenDE\s*>/i);
  const contenido = m?.[1] ?? "";
  // El DE puede venir escapado (&lt;DE Id=...) o como XML anidado: alcanza con que traiga el CDC.
  const documentoEncontrado = contenido.trim().length > 0 && contenido.includes(cdc);
  return {
    dFecProc: extraerTextoElemento(xml, "dFecProc"),
    dCodRes: extraerTextoElemento(xml, "dCodRes"),
    dMsgRes: extraerTextoElemento(xml, "dMsgRes"),
    documentoEncontrado,
    dProtAut: (contenido.match(/(?:<|&lt;)(?:[^\s/>:&]+:)?dProtAut(?:>|&gt;)\s*([0-9]+)/i)?.[1] ?? null),
    soapFault: false,
    faultString: null,
    cuerpoSoapCrudo: xml,
  };
}

export async function consultarDePorCdcSifen(params: {
  cdc: string;
  ambiente: AmbienteSifen;
  certificadoP12: Buffer;
  certificadoPassword: string;
}): Promise<ConsultaDeRespuestaParsed> {
  const cdc = params.cdc.trim();
  if (!/^[0-9]{44}$/.test(cdc)) {
    throw new Error("CDC inválido: debe tener 44 dígitos.");
  }
  const soap =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<soap12:Envelope xmlns:soap12="${SOAP_ENV}" xmlns:xsd="${SIFEN_NS}">` +
    `<soap12:Header/>` +
    `<soap12:Body>` +
    `<xsd:rEnviConsDeRequest>` +
    `<xsd:dId>${generarDId()}</xsd:dId>` +
    `<xsd:dCDC>${cdc}</xsd:dCDC>` +
    `</xsd:rEnviConsDeRequest>` +
    `</soap12:Body>` +
    `</soap12:Envelope>`;

  const { privateKeyPem, certificatePem } = extractKeyAndCertFromP12(
    params.certificadoP12,
    params.certificadoPassword
  );

  let res: { status: number; body: string };
  try {
    res = await postHttpsMtls(
      urlConsultaDe(params.ambiente),
      soap,
      certificatePem,
      privateKeyPem,
      "application/soap+xml; charset=utf-8"
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`Fallo HTTPS/mTLS consulta DE por CDC: ${msg}`);
  }
  return { ...parsearRespuestaConsultaDe(res.body, cdc), httpStatus: res.status };
}
