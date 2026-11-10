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
  /** Cierra todas las sesiones: al cambiar el código, nadie sigue dentro con el viejo. */
  clear(): void;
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
    clear() {
      tokens.clear();
    },
  };
};

/*
 * Los intentos del código de acceso. Dos límites a la vez: uno por dirección
 * y otro para toda la oficina, porque en una red local es fácil cambiar de
 * dirección (50 direcciones a 10 intentos por minuto serían 500 por minuto).
 * Al pasar el global, nadie puede probar durante un tiempo que se duplica en
 * cada bloqueo seguido, con tope. Un acierto vuelve a empezar la cuenta.
 *
 * El precio: quien falle a propósito muchas veces bloquea también a los
 * demás (no desde la propia cajita, que no pide código).
 *
 * Comprobar el código tarda (scrypt): un intento se reserva antes de
 * comprobarlo y cuenta ya para los dos límites mientras está en curso. Si no,
 * muchos intentos a la vez pasarían todos antes de que fallara el primero.
 */

export interface CodeLimiter {
  /** 0 si esa dirección puede intentarlo; si no, cuántos milisegundos faltan. Cuenta los intentos en curso. */
  check(address: string): number;
  /** Como `check`, y si puede, reserva el intento: cuenta hasta que acabe con `fail`, `succeed` o `release`. */
  reserve(address: string): number;
  /** Un intento fallido: acaba la reserva, si la hay, y cuenta el fallo. */
  fail(address: string): void;
  /** Un acierto: acaba la reserva, si la hay, y vuelve a empezar la cuenta. */
  succeed(address: string): void;
  /** Acaba una reserva sin contar fallo (el intento no llegó a comprobarse). */
  release(address: string): void;
  /** Si lo único que frena a esa dirección son intentos todavía en curso (no fallos): se puede volver en segundos. */
  inFlightOnly(address: string): boolean;
  /** Cuántas direcciones se recuerdan (acotado). */
  size(): number;
}

export interface CodeLimiterOptions {
  perIp?: { max: number; windowMs: number };
  global?: { max: number; windowMs: number };
  baseLockMs?: number;
  maxLockMs?: number;
  maxEntries?: number;
  now?: () => number;
}

export const createCodeLimiter = (options: CodeLimiterOptions = {}): CodeLimiter => {
  const perIp = options.perIp ?? { max: 5, windowMs: 60_000 };
  const global = options.global ?? { max: 20, windowMs: 10 * 60_000 };
  const baseLockMs = options.baseLockMs ?? 60_000;
  const maxLockMs = options.maxLockMs ?? 60 * 60_000;
  const maxEntries = options.maxEntries ?? 1000;
  const now = options.now ?? Date.now;

  const byAddress = new Map<string, { count: number; resetAt: number }>();
  let failures: number[] = [];
  let lockedUntil = 0;
  let lockouts = 0;
  /** Intentos en curso, por dirección y en total. Nunca más que `global.max`: el mapa está acotado. */
  const pendingByAddress = new Map<string, number>();
  let pending = 0;

  const prune = (t: number) => {
    for (const [address, entry] of byAddress) if (entry.resetAt <= t) byAddress.delete(address);
    // Si sigue lleno, salen los más viejos: el mapa nunca crece sin fin.
    while (byAddress.size >= maxEntries) byAddress.delete(byAddress.keys().next().value as string);
  };

  const waitFor = (address: string, countPending: boolean): number => {
    const t = now();
    if (lockedUntil > t) return lockedUntil - t;
    const entry = byAddress.get(address);
    const live = entry !== undefined && entry.resetAt > t;
    const mine = countPending ? (pendingByAddress.get(address) ?? 0) : 0;
    const count = (live ? entry.count : 0) + mine;
    if (count >= perIp.max) return live ? entry.resetAt - t : perIp.windowMs;
    const recent = failures.filter((at) => at > t - global.windowMs).length;
    if (recent + (countPending ? pending : 0) >= global.max) return Math.min(baseLockMs * 2 ** lockouts, maxLockMs);
    return 0;
  };
  const check = (address: string): number => waitFor(address, true);

  const release = (address: string) => {
    const mine = pendingByAddress.get(address) ?? 0;
    if (mine === 0) return;
    if (mine === 1) pendingByAddress.delete(address);
    else pendingByAddress.set(address, mine - 1);
    pending--;
  };

  return {
    check,
    reserve(address) {
      const wait = check(address);
      if (wait > 0) return wait;
      pendingByAddress.set(address, (pendingByAddress.get(address) ?? 0) + 1);
      pending++;
      return 0;
    },
    release,
    fail(address) {
      release(address);
      const t = now();
      let entry = byAddress.get(address);
      if (entry === undefined || entry.resetAt <= t) {
        if (entry === undefined && byAddress.size >= maxEntries) prune(t);
        entry = { count: 0, resetAt: t + perIp.windowMs };
        byAddress.set(address, entry);
      }
      entry.count++;
      failures = failures.filter((at) => at > t - global.windowMs);
      failures.push(t);
      if (failures.length >= global.max) {
        lockedUntil = t + Math.min(baseLockMs * 2 ** lockouts, maxLockMs);
        lockouts++;
        failures = [];
      }
    },
    succeed(address) {
      release(address);
      byAddress.delete(address);
      failures = [];
      lockouts = 0;
    },
    inFlightOnly: (address) => waitFor(address, true) > 0 && waitFor(address, false) === 0,
    size: () => byAddress.size,
  };
};

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Un código de 16 caracteres sin los que se confunden (0/O, 1/I): unos 80 bits. */
export const generateAccessCode = (): string => {
  const bytes = randomBytes(16);
  const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  return chars.match(/.{4}/g)?.join("-") ?? chars;
};

type Headers = Readonly<Record<string, string | undefined>>;

/**
 * El host tiene que ser uno de los nuestros: así una página de fuera que
 * consiga que su dominio apunte a 127.0.0.1 (DNS rebinding) no llega. Si hay
 * origen, tiene que ser el nuestro, en http (la aplicación no usa https en
 * local). Y nunca una petición que el navegador marca como de otro sitio.
 */
export const isAllowedRequest = (headers: Headers, allowedHosts: ReadonlySet<string>, secure = false): boolean => {
  const host = headers["host"]?.toLowerCase();
  if (host === undefined || !allowedHosts.has(host)) return false;
  const origin = headers["origin"];
  if (origin !== undefined && origin.toLowerCase() !== originOf(host, secure)) return false;
  const site = headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin" && site !== "none") return false;
  return true;
};

/** Si la conexión viene del propio equipo. */
export const isLoopback = (address: string): boolean =>
  address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
