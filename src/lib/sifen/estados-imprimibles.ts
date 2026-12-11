/** Estados en los que el KuDE ya se puede imprimir: documento firmado, con CDC y QR. A SIFEN se manda al final del día. */
export const ESTADOS_IMPRIMIBLES = new Set(["firmado", "enviado", "error_envio", "aprobado"]);
