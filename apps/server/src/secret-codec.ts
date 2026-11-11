import type { ParentPort } from "./desktop-bridge.js";

/*
 * Cómo se guarda la clave de Anthropic en `settings.json`.
 *
 * - Con `node` (`pnpm start`, la cajita): en claro, como siempre (`plainCodec`).
 * - En la aplicación de escritorio: cifrada con la protección de datos de
 *   Windows (DPAPI, `safeStorage` de Electron). Eso solo lo puede hacer el
 *   proceso principal, así que el servidor se lo pide por su canal
 *   (`brokerCodec`). Un archivo copiado a otro equipo no se puede descifrar.
 *
 * Los errores nunca llevan la clave, ni en claro ni cifrada.
 */

export class SecretCodecError extends Error {
  constructor() {
    super("The API key could not be encrypted or decrypted.");
  }
}

export interface SecretCodec {
  /** Si la clave se guarda cifrada. */
  readonly encrypts: boolean;
  encrypt(plain: string): Promise<string>;
  decrypt(cipher: string): Promise<string>;
}

/** Sin cifrar. Lo cifrado por la aplicación de escritorio no lo sabe leer. */
export const plainCodec: SecretCodec = {
  encrypts: false,
  encrypt: () => Promise.reject(new SecretCodecError()),
  decrypt: () => Promise.reject(new SecretCodecError()),
};

/** Lo más que se espera al proceso principal: cifrar una clave es instantáneo. */
const BROKER_TIMEOUT_MS = 10_000;

type Result = { type: "secret-result"; id: number; ok: boolean; value?: unknown };

const isResult = (data: unknown): data is Result =>
  typeof data === "object" && data !== null && (data as { type?: unknown }).type === "secret-result" && typeof (data as { id?: unknown }).id === "number";

/** Pide cifrar y descifrar al proceso principal de la aplicación de escritorio. */
export const brokerCodec = (port: ParentPort, timeoutMs = BROKER_TIMEOUT_MS): SecretCodec => {
  let nextId = 1;
  const pending = new Map<number, { resolve: (value: string) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();

  port.on("message", (event) => {
    const data = event.data;
    if (!isResult(data)) return;
    const waiting = pending.get(data.id);
    if (waiting === undefined) return;
    pending.delete(data.id);
    clearTimeout(waiting.timer);
    if (data.ok === true && typeof data.value === "string") waiting.resolve(data.value);
    else waiting.reject(new SecretCodecError());
  });

  const call = (op: "encrypt" | "decrypt", value: string): Promise<string> =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new SecretCodecError());
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      port.postMessage({ type: "secret", id, op, value });
    });

  return { encrypts: true, encrypt: (plain) => call("encrypt", plain), decrypt: (cipher) => call("decrypt", cipher) };
};
