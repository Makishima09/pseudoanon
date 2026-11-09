import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ClientRecord } from "@pseudoanon/guard";
import type { StoredAccessCode } from "./auth.js";

/*
 * Todo lo que la aplicación guarda, en una carpeta local (`data/`, fuera de
 * git): los ajustes con la clave de Anthropic, el registro de clientes y el
 * registro de envíos. El registro de envíos solo lleva lo que salió, ya
 * tapado: nunca el original ni la respuesta restaurada.
 */

/** El modelo por defecto: el mismo que usa email-legaltech para sus resúmenes (`DEFAULT_SUMMARY_MODEL`). */
export const DEFAULT_MODEL = "claude-opus-5";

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

export type LogEntry =
  | { status: "sent"; model: string; prompt: string; counts: Record<string, number> }
  | { status: "error"; model: string; prompt: string; counts: Record<string, number>; reason: string; httpStatus?: number }
  | { status: "blocked"; reason: string };

export type StoredLogEntry = LogEntry & { id: string; at: string };

export interface Store {
  settings(): Settings;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  /** Los clientes. Devuelve el mismo array mientras no cambie el registro. */
  clients(): readonly StoredClient[];
  clientList(): StoredClient[];
  addClients(clients: readonly ClientRecord[]): Promise<{ added: number; duplicated: number }>;
  removeClient(id: string): Promise<boolean>;
  clearClients(): Promise<void>;
  appendLog(entry: LogEntry): Promise<void>;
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
      },
    ];
  });

const identity = (c: ClientRecord): string => `${c.name.trim().toLowerCase()}\u0000${(c.taxId ?? "").replace(/[\s.-]/g, "").toUpperCase()}`;

export const createStore = async (dir: string): Promise<Store> => {
  await mkdir(dir, { recursive: true });
  const settingsPath = join(dir, "settings.json");
  const clientsPath = join(dir, "clients.json");
  const logPath = join(dir, "send-log.jsonl");

  let settings = parseSettings(await readJson(settingsPath));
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

  return {
    settings: () => ({ ...settings }),

    updateSettings: (patch) =>
      serial(async () => {
        const next = { ...settings, ...patch };
        await writeJson(settingsPath, next);
        settings = next;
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

    appendLog: (entry) =>
      serial(async () => {
        const line: StoredLogEntry = { id: randomUUID(), at: new Date().toISOString(), ...entry };
        await appendFile(logPath, `${JSON.stringify(line)}\n`, { encoding: "utf8", mode: 0o600 });
      }),

    readLog: async (limit = 200) => {
      let text: string;
      try {
        text = await readFile(logPath, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      }
      const entries: StoredLogEntry[] = [];
      for (const line of text.split("\n")) {
        if (line.trim() === "") continue;
        try {
          entries.push(JSON.parse(line) as StoredLogEntry);
        } catch {
          // Una línea a medias (un corte de luz al escribir) no tumba el registro entero.
        }
      }
      return entries.reverse().slice(0, limit);
    },
  };
};
