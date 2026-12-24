/**
 * App completa: quién ve, DENTRO de la APK, el Chat interno y el menú "Más" con todos sus
 * módulos. Para el resto la app queda igual.
 *
 * No da permisos: cada módulo sigue exigiendo el suyo en el servidor. Tampoco es
 * `acceso-movil-especial`, que además suscribe a los avisos de Soporte.
 */
const EMAILS_APP_COMPLETA = new Set([
  "milagrosgomezlujan26@gmail.com", // Milagros Lujan Gomez Flores
]);

export function tieneAppCompleta(email: string | null | undefined): boolean {
  return EMAILS_APP_COMPLETA.has((email ?? "").trim().toLowerCase());
}
