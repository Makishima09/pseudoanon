import { GuardError, type Guard, type Outgoing } from "@pseudoanon/guard";
import {
  createCodeLimiter,
  createSessions,
  generateAccessCode,
  hashAccessCode,
  isAllowedRequest,
  isLoopback,
  verifyAccessCode,
  type CodeLimiter,
  type Sessions,
} from "./auth.js";
import { clientsFromCsv, CsvError } from "./csv.js";
import { extractText as defaultExtract, ExtractError, type DocumentKind } from "./extract.js";
import { normalizeText } from "./normalize.js";
import { SecretCodecError } from "./secret-codec.js";
import type { ApiKeyState, NetworkMode, Settings, Store } from "./store.js";

/*
 * La API local. No sabe nada de HTTP: recibe la petición ya leída y devuelve
 * el estado y el JSON. Así se prueba sin abrir puertos.
 *
 * Todas las rutas comprueban host y origen; todas salvo `/api/status` y
 * `/api/session` piden el token de sesión (cabecera `X-Session-Token`). Una
 * cabecera propia obliga además al navegador a preguntar antes (CORS), y aquí
 * nadie de fuera recibe permiso.
 */

export interface ApiRequest {
  method: string;
  /** Ruta sin la consulta (`/api/preview`). */
  path: string;
  headers: Readonly<Record<string, string | undefined>>;
  body: Buffer;
  remoteAddress: string;
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

export interface Api {
  /**
   * Lo que se puede comprobar sin el cuerpo: host, origen y sesión. Si
   * devuelve una respuesta, se contesta con ella sin leer el cuerpo.
   */
  precheck(request: Omit<ApiRequest, "body">): ApiResponse | null;
  handle(request: ApiRequest): Promise<ApiResponse>;
}

export interface ApiOptions {
  store: Store;
  guard: Guard;
  network: {
    mode: NetworkMode;
    allowedHosts: ReadonlySet<string> | (() => ReadonlySet<string>);
    /** Si se sirve por HTTPS (modo red): el origen tiene que ser https. */
    secure?: boolean;
    /** La huella SHA-256 del certificado, para enseñarla en Ajustes. */
    tlsFingerprint?: string;
  };
  extract?: (fileName: string, bytes: Buffer) => Promise<{ kind: DocumentKind; text: string }>;
  sessions?: Sessions;
  limiter?: CodeLimiter;
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,99}$/;
const API_KEY = /^[\x21-\x7e]{1,300}$/;
const MIN_ACCESS_CODE = 10;
const MAX_CONCURRENT_EXTRACTIONS = 2;

const ok = (body: unknown, status = 200): ApiResponse => ({ status, body });
const fail = (status: number, code: string, message: string): ApiResponse => ({ status, body: { error: { code, message } } });

const NOTHING_SENT = "No se ha enviado nada.";

/** Lo que ve la persona cuando algo falla: en español, sin datos y diciendo si salió algo. */
const guardFailure = (error: GuardError): ApiResponse => {
  switch (error.code) {
    case "invalid_request":
      return fail(400, error.code, `${NOTHING_SENT} La petición no es válida (${error.reason}).`);
    case "not_configured":
      return fail(400, error.code, `${NOTHING_SENT} Falta la clave de Anthropic: ponla en Ajustes.`);
    case "preview_mismatch":
      return fail(409, error.code, `${NOTHING_SENT} El texto ha cambiado desde la vista previa: vuelve a pulsar «Ver lo que sale».`);
    case "protection_failed":
      return fail(
        422,
        error.code,
        `${NOTHING_SENT} No se ha podido comprobar que todos los datos queden tapados, y por seguridad no sale nada (${error.reason}).`,
      );
    case "model_failed": {
      const status = error.status;
      const why =
        status === 401 || status === 403
          ? "La clave de Anthropic no es válida o no tiene permiso."
          : status === 404
            ? "El modelo elegido en Ajustes no existe o no está disponible para esta clave."
            : status === 429
              ? "Anthropic pide esperar: demasiadas peticiones seguidas."
              : status === 400
                ? "Anthropic no ha aceptado la petición (puede que el documento sea demasiado largo)."
                : status !== undefined && status >= 500
                  ? "Anthropic no responde ahora mismo. Prueba en unos minutos."
                  : "No se ha podido contactar con Anthropic. Comprueba la conexión a internet.";
      return fail(502, error.code, `${why} Lo que salió iba tapado.`);
    }
    case "log_failed":
      return fail(503, error.code, `${NOTHING_SENT} No se ha podido apuntar el envío en el registro (¿disco lleno o sin permiso en la carpeta «data»?).`);
    case "restore_failed":
      return fail(
        502,
        error.code,
        "Ha llegado la respuesta, pero no se han podido devolver los datos a su sitio. No se enseña para no inducir a error.",
      );
  }
};

class BadRequest extends Error {}

const parseJson = (body: Buffer): Record<string, unknown> => {
  if (body.length === 0) return {};
  let value: unknown;
  try {
    value = JSON.parse(body.toString("utf8")) as unknown;
  } catch {
    throw new BadRequest("El cuerpo de la petición no es JSON válido.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadRequest("Se esperaba un objeto JSON.");
  return value as Record<string, unknown>;
};

/**
 * Los ajustes que se enseñan. El final de la clave, solo en la propia cajita:
 * a otro equipo de la red, solo si hay clave. Y si va cifrada (aplicación de
 * escritorio) o si la guardada no se puede leer en este equipo.
 */
const publicSettings = (s: Settings, key: ApiKeyState, local: boolean) => ({
  model: s.model,
  networkMode: s.networkMode,
  hasApiKey: s.apiKey !== null,
  apiKeyHint: s.apiKey === null || !local ? null : s.apiKey.slice(-4),
  apiKeyProtected: key.protected,
  apiKeyUnreadable: key.unreadable,
  hasAccessCode: s.accessCode !== null,
});

const KEY_UNREADABLE =
  "No se ha enviado nada. La clave de Anthropic guardada no se puede leer en este equipo (¿se copiaron los datos de otro ordenador?): escríbela otra vez en Ajustes.";

const SETTINGS_KEYS: ReadonlySet<string> = new Set(["apiKey", "model", "networkMode", "accessCode", "generateAccessCode"]);

const EXTRACT_MESSAGES: Readonly<Record<ExtractError["code"], [number, string]>> = {
  too_large: [413, "El documento es demasiado grande (máximo 10 MB, y no más de 30 MB descomprimido, 1.000 páginas ni 20.000 objetos en un PDF)."],
  too_long: [413, "El documento tiene más de 200.000 caracteres de texto. Divídelo en partes y envíalas por separado."],
  too_slow: [422, "El documento tarda demasiado en leerse. Copia y pega el texto, o divídelo en partes."],
  unsupported_type: [415, "Solo se pueden subir documentos .txt, .pdf o .docx."],
  unreadable: [422, "No se ha podido leer el documento. ¿Está dañado o protegido con contraseña?"],
  no_text: [422, "El documento no tiene texto que se pueda leer (¿es un escaneo?). Copia y pega el texto."],
};

export const createApi = (options: ApiOptions): Api => {
  const { store, guard } = options;
  const sessions = options.sessions ?? createSessions();
  const limiter = options.limiter ?? createCodeLimiter();
  const extract = options.extract ?? defaultExtract;
  const allowedHosts = (): ReadonlySet<string> =>
    typeof options.network.allowedHosts === "function" ? options.network.allowedHosts() : options.network.allowedHosts;

  const needsCode = (req: ApiRequest) => options.network.mode === "lan" && !isLoopback(req.remoteAddress);

  const session = async (req: ApiRequest): Promise<ApiResponse> => {
    if (!needsCode(req)) return ok({ token: sessions.issue() });
    // Se reserva antes de esperar a scrypt: los intentos a la vez cuentan ya.
    const wait = limiter.reserve(req.remoteAddress);
    if (wait > 0) {
      // Si solo frenan los intentos que aún se están comprobando, se puede volver enseguida.
      if (limiter.inFlightOnly(req.remoteAddress)) return fail(429, "too_many_attempts", "Hay otros intentos comprobándose. Inténtalo de nuevo en unos segundos.");
      const minutes = Math.max(1, Math.ceil(wait / 60_000));
      return fail(429, "too_many_attempts", `Demasiados intentos fallidos. Espera ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`);
    }
    let settled = false;
    try {
      const { accessCode } = parseJson(req.body);
      if (!(await verifyAccessCode(accessCode, store.settings().accessCode))) {
        settled = true;
        limiter.fail(req.remoteAddress);
        return fail(401, "access_code_required", "El código de acceso no es correcto.");
      }
      settled = true;
      limiter.succeed(req.remoteAddress);
      return ok({ token: sessions.issue() });
    } finally {
      if (!settled) limiter.release(req.remoteAddress);
    }
  };

  /**
   * El texto pegado pasa por la misma normalización que el extraído: la
   * vista previa devuelve el texto ya normal (`text`), que es el que enseña
   * la interfaz y al que se refieren las marcas.
   */
  const normalizedInput = (input: Record<string, unknown>): Record<string, unknown> => ({
    ...input,
    ...(typeof input["text"] === "string" ? { text: normalizeText(input["text"]) } : {}),
    ...(typeof input["instruction"] === "string" ? { instruction: normalizeText(input["instruction"]) } : {}),
  });

  const preview = async (req: ApiRequest): Promise<ApiResponse> => {
    const input = normalizedInput(parseJson(req.body));
    const result = await guard.preview(input as never);
    return ok({ ...result, text: input["text"], instruction: input["instruction"] ?? "" });
  };

  const send = async (req: ApiRequest): Promise<ApiResponse> => {
    const input = normalizedInput(parseJson(req.body));
    // Solo sale lo que se ha visto: sin la vista previa no hay envío.
    if (typeof input["expectedPrompt"] !== "string")
      throw new BadRequest("No se ha enviado nada: falta la vista previa. Pulsa «Ver lo que sale» y revisa lo que sale antes de enviar.");
    // Una clave que no se puede descifrar no es una clave: no sale nada y se dice por qué.
    if (store.apiKeyState().unreadable) {
      await store.appendLog({ status: "blocked", reason: "key_unreadable" }).catch(() => undefined);
      return fail(400, "key_unreadable", KEY_UNREADABLE);
    }
    const settings = store.settings();
    // Se apunta lo que va a salir antes de que salga: si no se puede apuntar, no sale.
    let logId: string | undefined;
    const beforeSend = async (outgoing: Outgoing): Promise<void> => {
      logId = await store.startLog(outgoing);
    };
    let result;
    try {
      result = await guard.send({ ...(input as object), model: settings.model } as never, { apiKey: settings.apiKey ?? "", beforeSend });
    } catch (error) {
      if (error instanceof GuardError) {
        // Lo que no se pueda apuntar aquí no cambia el error que ve la persona.
        if (logId !== undefined) {
          await store
            .finishLog(logId, { status: "error", reason: error.code, ...(error.status === undefined ? {} : { httpStatus: error.status }) })
            .catch(() => undefined);
        } else if (error.code !== "log_failed") {
          await store.appendLog({ status: "blocked", reason: error.code }).catch(() => undefined);
        }
      }
      throw error;
    }
    // Ya salió y ha vuelto: si falla apuntar el resultado, la respuesta no se pierde (consta como pendiente).
    if (logId !== undefined) await store.finishLog(logId, { status: "sent" }).catch(() => undefined);
    return ok(result);
  };

  const updateSettings = async (req: ApiRequest): Promise<ApiResponse> => {
    const body = parseJson(req.body);
    for (const key of Object.keys(body)) if (!SETTINGS_KEYS.has(key)) throw new BadRequest(`Ajuste desconocido: ${key}.`);
    const patch: Partial<Settings> = {};
    if ("apiKey" in body) {
      const key = body["apiKey"];
      if (key === null || key === "") patch.apiKey = null;
      else if (typeof key === "string" && API_KEY.test(key.trim())) patch.apiKey = key.trim();
      else throw new BadRequest("La clave de Anthropic no tiene un formato válido.");
    }
    if ("model" in body) {
      const model = body["model"];
      if (typeof model !== "string" || !MODEL_ID.test(model.trim())) throw new BadRequest("El nombre del modelo no es válido.");
      patch.model = model.trim();
    }
    let generatedAccessCode: string | undefined;
    if (body["generateAccessCode"] === true) {
      generatedAccessCode = generateAccessCode();
      patch.accessCode = await hashAccessCode(generatedAccessCode);
    } else if ("generateAccessCode" in body) {
      throw new BadRequest("generateAccessCode solo admite true.");
    } else if ("accessCode" in body) {
      const code = body["accessCode"];
      if (typeof code !== "string" || code.length < MIN_ACCESS_CODE || code.length > 200)
        throw new BadRequest(`El código de acceso necesita al menos ${MIN_ACCESS_CODE} caracteres (o genera uno).`);
      patch.accessCode = await hashAccessCode(code);
    }
    const current = store.settings();
    if ("networkMode" in body) {
      const mode = body["networkMode"];
      if (mode !== "local" && mode !== "lan") throw new BadRequest("El modo de red no es válido.");
      if (mode === "lan" && patch.accessCode === undefined && current.accessCode === null)
        throw new BadRequest("Para abrir la aplicación a la red de la oficina, pon antes un código de acceso.");
      patch.networkMode = mode;
    }
    let next: Settings;
    try {
      next = await store.updateSettings(patch);
    } catch (error) {
      if (error instanceof SecretCodecError)
        return fail(503, "key_not_saved", "No se ha podido cifrar la clave con la protección de Windows, así que no se ha guardado. Inténtalo otra vez.");
      throw error;
    }
    // Con otro código, nadie sigue dentro con el viejo. Desde la propia cajita, la interfaz pide otra sesión sola.
    if (patch.accessCode !== undefined) sessions.clear();
    return ok({
      ...publicSettings(next, store.apiKeyState(), isLoopback(req.remoteAddress)),
      restartRequired: next.networkMode !== options.network.mode,
      ...(generatedAccessCode === undefined ? {} : { generatedAccessCode }),
    });
  };

  /** Un nombre suelto al registro, desde «Tapar también»: así no hay que volver a marcarlo. */
  const addClient = async (req: ApiRequest): Promise<ApiResponse> => {
    const body = parseJson(req.body);
    for (const key of Object.keys(body)) if (key !== "name" && key !== "kind") throw new BadRequest(`Campo desconocido: ${key}.`);
    const name = typeof body["name"] === "string" ? body["name"].replace(/\s+/g, " ").trim() : "";
    if (name.length < 2 || name.length > 200) throw new BadRequest("El nombre tiene que tener entre 2 y 200 caracteres.");
    const kind = body["kind"] ?? "organization";
    if (kind !== "person" && kind !== "organization") throw new BadRequest("El tipo tiene que ser persona o empresa.");
    const { added } = await store.addClients([{ name, kind }]);
    return ok({ added, total: store.clients().length });
  };

  const importClients = async (req: ApiRequest): Promise<ApiResponse> => {
    const { csv } = parseJson(req.body);
    if (typeof csv !== "string") throw new BadRequest("Falta el contenido del CSV.");
    let parsed;
    try {
      parsed = clientsFromCsv(csv);
    } catch (error) {
      if (error instanceof CsvError) throw new BadRequest(error.message);
      throw error;
    }
    const { added, duplicated } = await store.addClients(parsed.clients);
    return ok({ added, duplicated, skipped: parsed.skipped, total: store.clients().length });
  };

  // Leer un documento cuesta memoria y procesador: como mucho dos a la vez.
  let extracting = 0;
  const extractDocument = async (req: ApiRequest): Promise<ApiResponse> => {
    if (extracting >= MAX_CONCURRENT_EXTRACTIONS)
      return fail(429, "busy", "Se está leyendo otro documento. Espera unos segundos y vuelve a subirlo.");
    let name = "";
    try {
      name = decodeURIComponent(req.headers["x-file-name"] ?? "");
    } catch {
      throw new BadRequest("El nombre del fichero no es válido.");
    }
    extracting++;
    try {
      return ok(await extract(name, req.body));
    } catch (error) {
      if (error instanceof ExtractError) {
        const [status, message] = EXTRACT_MESSAGES[error.code];
        return fail(status, error.code, message);
      }
      throw error;
    } finally {
      extracting--;
    }
  };

  type Handler = (req: ApiRequest, param?: string) => Promise<ApiResponse>;
  const routes: { pattern: RegExp; methods: Record<string, Handler>; open?: boolean }[] = [
    {
      pattern: /^\/api\/status$/,
      open: true,
      methods: {
        // Sin token: solo lo necesario para saber si hay que pedir el código. Ni la clave ni el modelo.
        GET: async (req) => ok({ mode: options.network.mode, needsCode: needsCode(req) }),
      },
    },
    { pattern: /^\/api\/session$/, open: true, methods: { POST: session } },
    { pattern: /^\/api\/preview$/, methods: { POST: preview } },
    { pattern: /^\/api\/send$/, methods: { POST: send } },
    { pattern: /^\/api\/extract$/, methods: { POST: extractDocument } },
    {
      pattern: /^\/api\/settings$/,
      methods: {
        GET: async (req) =>
          ok({ ...publicSettings(store.settings(), store.apiKeyState(), isLoopback(req.remoteAddress)), tlsFingerprint: options.network.tlsFingerprint ?? null }),
        PUT: updateSettings,
      },
    },
    {
      pattern: /^\/api\/clients$/,
      methods: {
        GET: async () => ok({ clients: store.clientList() }),
        POST: addClient,
        DELETE: async () => {
          await store.clearClients();
          return ok({ total: 0 });
        },
      },
    },
    { pattern: /^\/api\/clients\/import$/, methods: { POST: importClients } },
    {
      pattern: /^\/api\/clients\/([A-Za-z0-9-]{1,64})$/,
      methods: {
        DELETE: async (_req, id) =>
          (await store.removeClient(id ?? "")) ? ok({ total: store.clients().length }) : fail(404, "not_found", "Ese cliente ya no está en el registro."),
      },
    },
    { pattern: /^\/api\/log$/, methods: { GET: async () => ok({ entries: await store.readLog() }) } },
  ];

  /** Host, origen y sesión: todo lo que no necesita el cuerpo. */
  const precheck = (req: Omit<ApiRequest, "body">): ApiResponse | null => {
    if (!isAllowedRequest(req.headers, allowedHosts(), options.network.secure === true)) return fail(403, "forbidden", "Petición rechazada: no viene de esta aplicación.");
    const route = routes.find((r) => r.pattern.test(req.path));
    if (route !== undefined && route.open !== true && !sessions.valid(req.headers["x-session-token"]))
      return fail(401, "session_required", "La sesión ha caducado. Recarga la página.");
    return null;
  };

  return {
    precheck,
    async handle(req) {
      const refused = precheck(req);
      if (refused !== null) return refused;
      for (const route of routes) {
        const match = route.pattern.exec(req.path);
        if (match === null) continue;
        const handler = route.methods[req.method];
        if (handler === undefined) return fail(405, "method_not_allowed", "Método no permitido.");
        try {
          return await handler(req, match[1]);
        } catch (error) {
          if (error instanceof BadRequest) return fail(400, "bad_request", error.message);
          if (error instanceof GuardError) return guardFailure(error);
          // Nunca el mensaje del error: podría llevar texto del documento.
          return fail(500, "internal_error", "Ha fallado algo inesperado. No se ha enviado nada que no estuviera tapado.");
        }
      }
      return fail(404, "not_found", "No existe.");
    },
  };
};
