/*
 * El canal con la aplicación de escritorio (`apps/desktop`). Allí el servidor
 * corre en un proceso aparte de Electron (`utilityProcess`), que tiene
 * `process.parentPort` para hablar con el proceso principal. Fuera de Electron
 * no existe y nada de esto hace nada.
 *
 * Los mensajes son pocos y sin datos de nadie: si arrancó (y en qué
 * dirección), por qué no pudo arrancar y la orden de parar. La aplicación los
 * comprueba por su lado (`apps/desktop/src/server-messages.ts`). Además, por
 * el mismo canal se pide cifrar y descifrar la clave (`secret-codec.ts`).
 */
import { brokerCodec, type SecretCodec } from "./secret-codec.js";

export type ServerEvent =
  | { type: "ready"; url: string; tlsFingerprint: string | null }
  | { type: "failed"; reason: "port_in_use"; port: number }
  | { type: "failed"; reason: "start_failed" };

/** Lo que se usa de `process.parentPort` de Electron. */
export interface ParentPort {
  postMessage(message: unknown): void;
  on(event: "message", listener: (event: { data: unknown }) => void): unknown;
}

export interface DesktopBridge {
  /** Si el servidor corre dentro de la aplicación de escritorio. */
  readonly active: boolean;
  notify(event: ServerEvent): void;
  /** Lo que hay que hacer cuando la aplicación pide parar (al salir). */
  onStop(stop: () => void): void;
  /** Con quién cifrar la clave: el proceso principal. Fuera de la aplicación, nadie (`null`). */
  secretCodec(): SecretCodec | null;
}

const isStop = (data: unknown): boolean =>
  typeof data === "object" && data !== null && (data as { type?: unknown }).type === "stop";

export const createDesktopBridge = (port: ParentPort | undefined): DesktopBridge => {
  let codec: SecretCodec | undefined;
  return {
    active: port !== undefined,
    notify: (event) => port?.postMessage(event),
    onStop: (stop) => {
      port?.on("message", (event) => {
        if (isStop(event.data)) stop();
      });
    },
    secretCodec: () => {
      if (port === undefined) return null;
      codec ??= brokerCodec(port);
      return codec;
    },
  };
};

/** El de este proceso: con canal dentro de Electron, sin él con `node`. */
export const processDesktopBridge = (): DesktopBridge =>
  createDesktopBridge((process as unknown as { parentPort?: ParentPort }).parentPort);
