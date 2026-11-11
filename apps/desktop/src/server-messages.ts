/*
 * Los mensajes del servidor (`apps/server/src/desktop-bridge.ts`) y lo que se
 * le dice a la persona cuando no arranca. Lo que llega se comprueba entero: la
 * ventana solo abre una dirección de este mismo equipo.
 */

export type ServerMessage =
  | { type: "ready"; url: string; origin: string; tlsFingerprint: string | null }
  | { type: "failed"; reason: "port_in_use"; port: number }
  | { type: "failed"; reason: "start_failed" };

const LOOPBACK = "127.0.0.1";

const readyMessage = (url: unknown, fingerprint: unknown): ServerMessage | null => {
  if (typeof url !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.hostname !== LOOPBACK || parsed.pathname !== "/") return null;
  const tlsFingerprint = typeof fingerprint === "string" && fingerprint !== "" ? fingerprint : null;
  if (fingerprint !== null && tlsFingerprint === null) return null;
  // En modo red el servidor va cifrado con su propio certificado: sin su huella no se puede comprobar.
  if (parsed.protocol === "https:" ? tlsFingerprint === null : parsed.protocol !== "http:") return null;
  return { type: "ready", url: parsed.href, origin: parsed.origin, tlsFingerprint };
};

export const parseServerMessage = (data: unknown): ServerMessage | null => {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m["type"] === "ready") return readyMessage(m["url"], m["tlsFingerprint"]);
  if (m["type"] !== "failed") return null;
  if (m["reason"] === "start_failed") return { type: "failed", reason: "start_failed" };
  const port = m["port"];
  if (m["reason"] === "port_in_use" && typeof port === "number" && Number.isInteger(port)) return { type: "failed", reason: "port_in_use", port };
  return null;
};

/** Por qué no hay servidor: lo que dijo él, que no contestó a tiempo o que se paró después de arrancar. */
export type StartFailure = { reason: "port_in_use"; port: number } | { reason: "start_failed" } | { reason: "timeout" } | { reason: "stopped" };

const TITLE = "pseudoanon no puede seguir";
const LOG_HINT = "Si vuelve a pasar, el archivo pseudoanon.log de la carpeta de datos de la aplicación dice qué ha ocurrido.";

export const failureText = (failure: StartFailure): { title: string; message: string } => {
  switch (failure.reason) {
    case "port_in_use":
      return {
        title: "pseudoanon no puede arrancar",
        message:
          `El puerto ${failure.port} ya está en uso. Puede que pseudoanon ya esté abierto en otra ventana ` +
          "o arrancado con «pnpm start». Ciérralo y vuelve a abrir pseudoanon.",
      };
    case "start_failed":
      return { title: "pseudoanon no puede arrancar", message: `No se ha podido poner en marcha el servidor local. Vuelve a abrir pseudoanon. ${LOG_HINT}` };
    case "timeout":
      return { title: "pseudoanon no puede arrancar", message: `El servidor local tarda demasiado en arrancar. Vuelve a abrir pseudoanon. ${LOG_HINT}` };
    case "stopped":
      return { title: TITLE, message: `El servidor local se ha parado y pseudoanon se va a cerrar. Vuelve a abrirlo. ${LOG_HINT}` };
  }
};
