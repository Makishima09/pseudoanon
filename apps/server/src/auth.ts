import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { originOf } from "./local-url.js";

/*
 * Quién puede usar la API. En modo local solo escucha 127.0.0.1, así que basta
 * con el token de sesión (que un sitio de fuera no puede leer) y con comprobar
 * el host y el origen. En modo red, quien llega desde otro equipo necesita
 * además el código de acceso.
 */

export interface StoredAccessCode {
  salt: string;
  hash: string;
}

const KEY_LENGTH = 32;

const derive = (code: string, salt: string): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    scrypt(code.normalize("NFC"), Buffer.from(salt, "hex"), KEY_LENGTH, (error, key) => (error ? reject(error) : resolve(key)));
  });

/** El código se guarda derivado con scrypt y una sal propia; nunca tal cual. */
export const hashAccessCode = async (code: string): Promise<StoredAccessCode> => {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: (await derive(code, salt)).toString("hex") };
};

export const verifyAccessCode = async (code: unknown, stored: StoredAccessCode | null): Promise<boolean> => {
  if (typeof code !== "string" || code === "" || code.length > 200 || stored === null) return false;
  const expected = Buffer.from(stored.hash, "hex");
  const actual = await derive(code, stored.salt);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

export interface Sessions {
  issue(): string;
  valid(token: string | undefined): boolean;
}

const MAX_SESSIONS = 200;

export const createSessions = (options: { ttlMs?: number; now?: () => number } = {}): Sessions => {
  const ttl = options.ttlMs ?? 12 * 60 * 60 * 1000;
  const now = options.now ?? Date.now;
  const tokens = new Map<string, number>();
  return {
    issue() {
      for (const [token, expires] of tokens) if (expires <= now()) tokens.delete(token);
      // Lo más viejo sale primero si hay demasiadas: nadie llena la memoria pidiendo tokens.
      while (tokens.size >= MAX_SESSIONS) tokens.delete(tokens.keys().next().value as string);
      const token = randomBytes(32).toString("hex");
      tokens.set(token, now() + ttl);
      return token;
    },
    valid(token) {
      if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return false;
      const expires = tokens.get(token);
      if (expires === undefined) return false;
      if (expires <= now()) {
        tokens.delete(token);
        return false;
      }
      return true;
    },
  };
};

export interface AttemptLimiter {
  /** Si esa dirección puede intentarlo otra vez. Cuenta el intento. */
  allow(address: string): boolean;
}

export const createAttemptLimiter = (options: { max?: number; windowMs?: number; now?: () => number } = {}): AttemptLimiter => {
  const max = options.max ?? 10;
  const windowMs = options.windowMs ?? 60_000;
  const now = options.now ?? Date.now;
  const attempts = new Map<string, { count: number; resetAt: number }>();
  return {
    allow(address) {
      const t = now();
      const entry = attempts.get(address);
      if (entry === undefined || entry.resetAt <= t) {
        attempts.set(address, { count: 1, resetAt: t + windowMs });
        return true;
      }
      entry.count++;
      return entry.count <= max;
    },
  };
};

type Headers = Readonly<Record<string, string | undefined>>;

/**
 * El host tiene que ser uno de los nuestros: así una página de fuera que
 * consiga que su dominio apunte a 127.0.0.1 (DNS rebinding) no llega. Si hay
 * origen, tiene que ser el nuestro, en http (la aplicación no usa https en
 * local). Y nunca una petición que el navegador marca como de otro sitio.
 */
export const isAllowedRequest = (headers: Headers, allowedHosts: ReadonlySet<string>): boolean => {
  const host = headers["host"]?.toLowerCase();
  if (host === undefined || !allowedHosts.has(host)) return false;
  const origin = headers["origin"];
  if (origin !== undefined && origin.toLowerCase() !== originOf(host)) return false;
  const site = headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin" && site !== "none") return false;
  return true;
};

/** Si la conexión viene del propio equipo. */
export const isLoopback = (address: string): boolean =>
  address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
