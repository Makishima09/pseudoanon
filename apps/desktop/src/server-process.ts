import { createWriteStream } from "node:fs";
import { utilityProcess } from "electron";
import { parseServerMessage, type StartFailure } from "./server-messages.js";

/*
 * El servidor de pseudoanon en un proceso aparte de Electron
 * (`utilityProcess`): el mismo `server.mjs` que arranca con `node`, con su
 * propio Node. Es el único fichero que lanza procesos en la aplicación de
 * escritorio (lo comprueba el test de punto único).
 *
 * Se espera a que diga que está en marcha. Si dice que no puede (puerto
 * ocupado), no contesta a tiempo o se para, quien lo arranca se entera y lo
 * dice: nunca se queda en silencio.
 */

export interface ServerInfo {
  /** La dirección que abre la ventana. */
  url: string;
  origin: string;
  /** En modo red (HTTPS con certificado propio), su huella SHA-256. */
  tlsFingerprint: string | null;
}

export interface RunningServer {
  readonly info: ServerInfo;
  /** Se llama si se para sin que se le haya pedido. */
  onUnexpectedExit(listener: () => void): void;
  /** Le pide parar y espera; si no para a tiempo, se corta. */
  stop(): Promise<void>;
}

export class ServerStartError extends Error {
  constructor(readonly failure: StartFailure) {
    super(`server start failed: ${failure.reason}`);
  }
}

/** Arrancar es leer los ajustes y abrir el puerto: con un minuto sobra. */
const START_TIMEOUT_MS = 60_000;
/** Al salir, lo que tiene para terminar lo que esté escribiendo. */
const STOP_GRACE_MS = 3_000;

export interface StartOptions {
  entry: string;
  env: Record<string, string>;
  /** Lo que escribe el servidor en la consola (sin textos de nadie): para saber por qué no arrancó. */
  logPath: string;
  /** Las peticiones del servidor al proceso principal (cifrar la clave): la respuesta, o `null` si no es una petición. */
  onRequest?: (data: unknown) => object | null;
}

export const startServer = (options: StartOptions): Promise<RunningServer> =>
  new Promise((resolve, reject) => {
    const log = createWriteStream(options.logPath, { flags: "w" });
    log.on("error", () => undefined);
    const child = utilityProcess.fork(options.entry, [], { env: options.env, stdio: "pipe", serviceName: "pseudoanon-servidor" });
    child.stdout?.pipe(log, { end: false });
    child.stderr?.pipe(log, { end: false });

    let state: "starting" | "running" | "stopping" | "gone" = "starting";
    let unexpectedExit = (): void => undefined;

    const fail = (failure: StartFailure): void => {
      if (state !== "starting") return;
      state = "gone";
      clearTimeout(timer);
      child.kill();
      reject(new ServerStartError(failure));
    };
    const timer = setTimeout(() => fail({ reason: "timeout" }), START_TIMEOUT_MS);

    const stop = (): Promise<void> =>
      new Promise((done) => {
        if (state === "gone") {
          done();
          return;
        }
        state = "stopping";
        const force = setTimeout(() => child.kill(), STOP_GRACE_MS);
        child.once("exit", () => {
          clearTimeout(force);
          done();
        });
        child.postMessage({ type: "stop" });
      });

    child.on("message", (data: unknown) => {
      const reply = options.onRequest?.(data) ?? null;
      if (reply !== null) {
        child.postMessage(reply);
        return;
      }
      const message = parseServerMessage(data);
      if (message === null) return;
      if (message.type === "failed") {
        fail(message.reason === "port_in_use" ? { reason: "port_in_use", port: message.port } : { reason: "start_failed" });
        return;
      }
      if (state !== "starting") return;
      state = "running";
      clearTimeout(timer);
      resolve({
        info: { url: message.url, origin: message.origin, tlsFingerprint: message.tlsFingerprint },
        onUnexpectedExit: (listener) => {
          unexpectedExit = listener;
        },
        stop,
      });
    });

    child.on("exit", () => {
      log.end();
      if (state === "starting") {
        fail({ reason: "start_failed" });
        return;
      }
      const wasRunning = state === "running";
      state = "gone";
      if (wasRunning) unexpectedExit();
    });
  });
