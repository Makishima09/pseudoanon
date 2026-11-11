import { randomUUID } from "node:crypto";
import { appendFile, mkdir, open, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ClientRecord } from "@pseudoanon/guard";
import type { StoredAccessCode } from "./auth.js";
import { plainCodec, type SecretCodec } from "./secret-codec.js";

/*
 * Todo lo que la aplicación guarda, en una carpeta local (`data/`, fuera de
 * git): los ajustes con la clave de Anthropic, el registro de clientes y el
 * registro de envíos. El registro de envíos solo lleva lo que salió, ya
 * tapado: nunca el original ni la respuesta restaurada.
 *
 * En la aplicación de escritorio la clave va cifrada (`apiKeyEncrypted`, ver
 * `secret-codec.ts`): nunca se escribe en claro, una antigua en claro se cifra
 * al cargarla y una que no se puede descifrar (archivo de otro equipo) cuenta
 * como «sin clave» hasta que se escriba otra.
 */

/** El modelo por defecto: el primero del desplegable de Ajustes (`MODEL_OPTIONS` en apps/web). */
export const DEFAULT_MODEL = "claude-opus-5-5";

export type NetworkMode = "local" | "lan";

export interface Settings {
  apiKey: string | null;
  model: string;
  networkMode: NetworkMode;
  accessCode: StoredAccessCode | null;
}

export interface StoredClient extends ClientRecord {
  id: string;
  name: string;
  taxId: string;
  email: string;
  phone: string;
  aliases: string[];
}

/**
 * Una línea del registro de envíos. Cada envío se apunta antes de salir
 * (`pending`, con lo que sale ya tapado) y después se añade otra línea con su
 * resultado (`update`). Al leer, se juntan. Si el resultado no llegó a
 * apuntarse, se queda como «pendiente»: salió, pero no consta cómo acabó.
 */
export type BlockedEntry = { status: "blocked"; reason: string };
export type Outcome = { status: "sent" } | { status: "error"; reason: string; httpStatus?: number };

type StoredLine =
  | ({ id: string; at: string } & BlockedEntry)
  | { id: string; at: string; status: "pending"; model: string; prompt: string; counts: Record<string, number> }
  | ({ id: string; at: string; update: true } & Outcome);

export type StoredLogEntry = {
  id: string;
  at: string;
  status: "pending" | "sent" | "error" | "blocked";
  model?: string;
  prompt?: string;
  counts?: Record<string, number>;
  reason?: string;
  httpStatus?: number;
  /** Cuándo se apuntó el resultado. */
  finishedAt?: string;
};

/** Cómo está la clave: si se guarda cifrada y si la guardada no se ha podido descifrar. */
export interface ApiKeyState {
  protected: boolean;
  unreadable: boolean;
}

export interface StoreOptions {
  /** Cómo se guarda la clave. Por defecto, en claro (con `node`). */
  codec?: SecretCodec;
}

export interface Store {
  settings(): Settings;
  apiKeyState(): ApiKeyState;
  /** Si hay que cifrar la clave y no se puede, falla (`SecretCodecError`) sin escribir nada. */
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  /** Los clientes. Devuelve el mismo array mientras no cambie el registro. */
  clients(): readonly StoredClient[];
  clientList(): StoredClient[];
  addClients(clients: readonly ClientRecord[]): Promise<{ added: number; duplicated: number }>;
  removeClient(id: string): Promise<boolean>;
  clearClients(): Promise<void>;
  /** Un envío bloqueado (no salió nada): sin texto. */
  appendLog(entry: BlockedEntry): Promise<void>;
  /** Apunta lo que va a salir, antes de enviarlo. Devuelve su identificador. */
  startLog(outgoing: { model: string; prompt: string; counts: Record<string, number> }): Promise<string>;
  /** Completa un envío apuntado con su resultado. */
  finishLog(id: string, outcome: Outcome): Promise<void>;
  readLog(limit?: number): Promise<StoredLogEntry[]>;
}

const DEFAULT_SETTINGS: Settings = { apiKey: null, model: DEFAULT_MODEL, networkMode: "local", accessCode: null };

const readJson = async (path: string): Promise<unknown> => {
  try {
    return JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
};

/** Escribe entero o nada: primero a un temporal y luego se renombra. Solo lo lee el usuario. */
const writeJson = async (path: string, value: unknown): Promise<void> => {
  const temp = `${path}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  await rename(temp, path);
};

const str = (value: unknown): string => (typeof value === "string" ? value : "");

const parseSettings = (raw: unknown): Settings => {
  if (typeof raw !== "object" || raw === null) return { ...DEFAULT_SETTINGS };
  const r = raw as Record<string, unknown>;
  const code = r["accessCode"] as Record<string, unknown> | null | undefined;
  return {
    apiKey: typeof r["apiKey"] === "string" && r["apiKey"] !== "" ? r["apiKey"] : null,
    model: typeof r["model"] === "string" && r["model"] !== "" ? r["model"] : DEFAULT_MODEL,
    networkMode: r["networkMode"] === "lan" ? "lan" : "local",
    accessCode:
      code !== null && typeof code === "object" && typeof code["salt"] === "string" && typeof code["hash"] === "string"
        ? { salt: code["salt"], hash: code["hash"] }
        : null,
  };
};

const parseClients = (raw: unknown): StoredClient[] =>
  (Array.isArray(raw) ? raw : []).flatMap((c: unknown) => {
    if (typeof c !== "object" || c === null) return [];
    const r = c as Record<string, unknown>;
    return [
      {
        id: str(r["id"]) || randomUUID(),
        name: str(r["name"]),
        taxId: str(r["taxId"]),
        email: str(r["email"]),
        phone: str(r["phone"]),
        aliases: Array.isArray(r["aliases"]) ? r["aliases"].filter((a): a is string => typeof a === "string") : [],
        ...(r["kind"] === "person" || r["kind"] === "organization" ? { kind: r["kind"] } : {}),
      },
    ];
  });

/** La clave cifrada del archivo, si la hay. */
const encryptedKeyOf = (raw: unknown): string | null => {
  if (typeof raw !== "object" || raw === null) return null;
  const value = (raw as Record<string, unknown>)["apiKeyEncrypted"];
  return typeof value === "string" && value !== "" ? value : null;
};

/** Lo que va al archivo: con la clave cifrada, nunca la clave en claro. */
const settingsFile = (s: Settings, cipher: string | null): Record<string, unknown> => {
  const { apiKey, ...rest } = s;
  return cipher === null ? { ...rest, apiKey } : { ...rest, apiKeyEncrypted: cipher };
};

const identity = (c: ClientRecord): string => `${c.name.trim().toLowerCase()}\u0000${(c.taxId ?? "").replace(/[\s.-]/g, "").toUpperCase()}`;

/** Lo más que se lee del final del registro de envíos para enseñarlo. */
const MAX_TAIL_BYTES = 8 * 1024 * 1024;

/**
 * Las últimas `maxLines` líneas de un fichero, leyéndolo de atrás hacia
 * delante a trozos: el registro de envíos solo crece y enseñar los últimos no
 * debe obligar a leerlo entero. Se para al tener las líneas, al llegar al
 * principio o al leer `maxBytes`. La primera línea del trozo, si no empieza
 * en el principio del fichero, puede estar a medias: se descarta.
 */
export const readTailLines = async (
  path: string,
  maxLines: number,
  options: { chunkSize?: number; maxBytes?: number } = {},
): Promise<{ lines: string[]; bytesRead: number }> => {
  const chunkSize = options.chunkSize ?? 64 * 1024;
  const maxBytes = options.maxBytes ?? MAX_TAIL_BYTES;
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(path, "r");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { lines: [], bytesRead: 0 };
    throw error;
  }
  try {
    const size = (await handle.stat()).size;
    const chunks: Buffer[] = [];
    let position = size;
    let newlines = 0;
    while (position > 0 && newlines <= maxLines && size - position < maxBytes) {
      const length = Math.min(chunkSize, position);
      position -= length;
      const chunk = Buffer.alloc(length);
      await handle.read(chunk, 0, length, position);
      chunks.unshift(chunk);
      for (const byte of chunk) if (byte === 0x0a) newlines++;
    }
    let lines = Buffer.concat(chunks).toString("utf8").split("\n");
    // Si no se llegó al principio, la primera puede estar cortada.
    if (position > 0) lines = lines.slice(1);
    lines = lines.filter((l) => l.trim() !== "");
    return { lines: lines.slice(-maxLines), bytesRead: size - position };
  } finally {
    await handle.close();
  }
};

export const createStore = async (dir: string, options: StoreOptions = {}): Promise<Store> => {
  await mkdir(dir, { recursive: true });
  const codec = options.codec ?? plainCodec;
  const settingsPath = join(dir, "settings.json");
  const clientsPath = join(dir, "clients.json");
  const logPath = join(dir, "send-log.jsonl");

  const rawSettings = await readJson(settingsPath);
  let settings = parseSettings(rawSettings);
  // La clave tal como está en el archivo, cifrada: así no se vuelve a cifrar en cada cambio de ajustes.
  let storedCipher = encryptedKeyOf(rawSettings);
  let unreadable = false;
  if (storedCipher !== null) {
    try {
      const key = await codec.decrypt(storedCipher);
      settings = { ...settings, apiKey: key === "" ? null : key };
    } catch {
      // De otro equipo, o sin cifrado disponible: sin clave. Lo cifrado se queda hasta que se escriba otra.
      settings = { ...settings, apiKey: null };
      unreadable = true;
    }
  } else if (settings.apiKey !== null && codec.encrypts) {
    // Una clave de antes, en claro: se cifra y se reescribe el archivo.
    try {
      const cipher = await codec.encrypt(settings.apiKey);
      await writeJson(settingsPath, settingsFile(settings, cipher));
      storedCipher = cipher;
    } catch {
      console.warn("No se ha podido cifrar la clave de Anthropic guardada: se volverá a intentar al arrancar.");
    }
  }
  let clients: readonly StoredClient[] = Object.freeze(parseClients(await readJson(clientsPath)));

  // Las escrituras van de una en una, en orden: dos importaciones a la vez no se pisan.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  const saveClients = async (next: StoredClient[]): Promise<void> => {
    await writeJson(clientsPath, next);
    clients = Object.freeze(next);
  };

  /** El registro de envíos solo crece: cada línea se añade al final, en orden. */
  const appendLine = (line: StoredLine): Promise<void> =>
    serial(() => appendFile(logPath, `${JSON.stringify(line)}\n`, { encoding: "utf8", mode: 0o600 }));

  return {
    settings: () => ({ ...settings }),

    apiKeyState: () => ({ protected: codec.encrypts, unreadable }),

    updateSettings: (patch) =>
      serial(async () => {
        const next = { ...settings, ...patch };
        let cipher = storedCipher;
        if (patch.apiKey !== undefined) {
          // Una clave nueva (o ninguna): lo que hubiera cifrado ya no vale.
          cipher = next.apiKey !== null && codec.encrypts ? await codec.encrypt(next.apiKey) : null;
        } else if (next.apiKey !== null && codec.encrypts && cipher === null) {
          // Nunca en claro: si quedó sin cifrar (falló al cargar), se cifra ahora o no se guarda.
          cipher = await codec.encrypt(next.apiKey);
        }
        await writeJson(settingsPath, settingsFile(next, cipher));
        settings = next;
        storedCipher = cipher;
        if (patch.apiKey !== undefined) unreadable = false;
        return { ...settings };
      }),

    clients: () => clients,

    clientList: () => [...clients].sort((a, b) => a.name.localeCompare(b.name, "es")),

    addClients: (incoming) =>
      serial(async () => {
        const seen = new Set(clients.map(identity));
        const next = [...clients];
        let duplicated = 0;
        for (const c of incoming) {
          const key = identity(c);
          if (seen.has(key)) {
            duplicated++;
            continue;
          }
          seen.add(key);
          next.push({
            id: randomUUID(),
            name: c.name.trim(),
            taxId: c.taxId?.trim() ?? "",
            email: c.email?.trim() ?? "",
            phone: c.phone?.trim() ?? "",
            aliases: [...(c.aliases ?? [])],
            ...(c.kind === undefined ? {} : { kind: c.kind }),
          });
        }
        const added = next.length - clients.length;
        if (added > 0) await saveClients(next);
        return { added, duplicated };
      }),

    removeClient: (id) =>
      serial(async () => {
        const next = clients.filter((c) => c.id !== id);
        if (next.length === clients.length) return false;
        await saveClients(next);
        return true;
      }),

    clearClients: () => serial(() => saveClients([])),

    appendLog: (entry) => appendLine({ id: randomUUID(), at: new Date().toISOString(), ...entry }),

    startLog: async (outgoing) => {
      const id = randomUUID();
      await appendLine({ id, at: new Date().toISOString(), status: "pending", ...outgoing });
      return id;
    },

    finishLog: (id, outcome) => appendLine({ id, at: new Date().toISOString(), update: true, ...outcome }),

    readLog: async (limit = 200) => {
      // Solo el final: cada envío ocupa como mucho dos líneas (lo que salió y su resultado).
      const { lines } = await readTailLines(logPath, limit * 2);
      const byId = new Map<string, StoredLogEntry>();
      for (const raw of lines) {
        if (raw.trim() === "") continue;
        let line: StoredLine;
        try {
          line = JSON.parse(raw) as StoredLine;
        } catch {
          // Una línea a medias (un corte de luz al escribir) no tumba el registro entero.
          continue;
        }
        if ("update" in line) {
          const entry = byId.get(line.id);
          if (entry === undefined) continue;
          entry.status = line.status;
          entry.finishedAt = line.at;
          if (line.status === "error") {
            entry.reason = line.reason;
            if (line.httpStatus !== undefined) entry.httpStatus = line.httpStatus;
          }
          continue;
        }
        byId.set(line.id, { ...line });
      }
      return [...byId.values()].reverse().slice(0, limit);
    },
  };
};
