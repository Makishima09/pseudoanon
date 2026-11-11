/*
 * Qué puede hacer la ventana. Es la misma interfaz que en el navegador, pero
 * aquí se le cierra todo lo que no sea su propio servidor: ni navegar a otra
 * web, ni pedir nada fuera, ni permisos salvo copiar al portapapeles. Sin
 * Electron, para probarlo con vitest; `main.ts` lo aplica.
 */

const parse = (url: string): URL | null => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

/** Si `url` es una página del propio servidor (`appOrigin`, como «esquema://127.0.0.1:puerto»). */
export const isAppPage = (url: string, appOrigin: string): boolean => parse(url)?.origin === appOrigin;

/**
 * Un enlace a otra web (http o https) que se puede abrir en el navegador del
 * sistema. Cualquier otro esquema (archivos, programas, `javascript:`) no se
 * abre: devuelve `null`.
 */
export const externalLink = (url: string, appOrigin: string): string | null => {
  const parsed = parse(url);
  if (parsed === null || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) return null;
  if (parsed.origin === appOrigin) return null;
  return parsed.href;
};

/**
 * Si la ventana puede hacer esta petición: solo a su propio servidor, y los
 * `data:` y `blob:` que crea la propia página. Ninguna sale fuera del equipo.
 */
export const allowsRequest = (url: string, appOrigin: string): boolean => {
  const parsed = parse(url);
  if (parsed === null) return false;
  if (parsed.protocol === "data:") return true;
  // Un blob lleva dentro el origen de quien lo creó.
  if (parsed.protocol === "blob:") return parse(parsed.pathname)?.origin === appOrigin;
  return parsed.origin === appOrigin;
};

/** «Copiar respuesta» escribe en el portapapeles (`navigator.clipboard.write`); nada más se concede. */
const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(["clipboard-sanitized-write"]);

export const allowsPermission = (permission: string, requestingOrigin: string, appOrigin: string): boolean =>
  ALLOWED_PERMISSIONS.has(permission) && parse(requestingOrigin)?.origin === appOrigin;

/**
 * Si un mensaje al proceso principal (los ajustes de la aplicación de
 * escritorio) viene de la página principal de la propia aplicación. Sin
 * servidor todavía, de nadie.
 */
export const isTrustedSender = (frame: { url: string; isMainFrame: boolean } | null, appOrigin: string | null): boolean =>
  frame !== null && frame.isMainFrame && appOrigin !== null && isAppPage(frame.url, appOrigin);
