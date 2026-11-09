/*
 * El único fichero de la interfaz que usa `fetch`, y solo con rutas
 * relativas: habla con su propio servidor y con nadie más (lo comprueba el
 * test de punto único). La IA la llama el servidor, a través del guardián.
 */

export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiFailure";
  }
}

type Method = "GET" | "POST" | "PUT" | "DELETE";

export interface ApiClient {
  request<T>(method: Method, path: string, body?: unknown): Promise<T>;
  upload<T>(file: File): Promise<T>;
  /** Pide la sesión con el código de acceso (modo red). */
  login(accessCode: string): Promise<void>;
}

const OFFLINE = new ApiFailure(
  "offline",
  "No se puede hablar con pseudoanon. ¿Sigue abierta la ventana donde se arrancó?",
  0,
);

export const createApiClient = (fetchFn: typeof fetch = (...args) => fetch(...args)): ApiClient => {
  let token: string | null = null;

  const raw = async (path: string, init: RequestInit): Promise<Response> => {
    try {
      return await fetchFn(path, { ...init, credentials: "same-origin", cache: "no-store" });
    } catch {
      throw OFFLINE;
    }
  };

  const parse = async <T>(res: Response): Promise<T> => {
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = undefined;
    }
    if (res.ok) return body as T;
    const error = (body as { error?: { code?: string; message?: string } } | undefined)?.error;
    throw new ApiFailure(error?.code ?? "unknown", error?.message ?? "Ha fallado algo inesperado.", res.status);
  };

  const session = async (accessCode?: string): Promise<string> => {
    const res = await raw("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(accessCode === undefined ? {} : { accessCode }),
    });
    const { token: issued } = await parse<{ token: string }>(res);
    token = issued;
    return issued;
  };

  /** Con sesión; si ha caducado, se pide otra y se repite una vez. */
  const withSession = async <T>(path: string, init: RequestInit): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      const current = token ?? (await session());
      const headers = new Headers(init.headers);
      headers.set("x-session-token", current);
      const res = await raw(path, { ...init, headers });
      if (res.status === 401 && attempt === 0) {
        token = null;
        continue;
      }
      return parse<T>(res);
    }
  };

  return {
    request: (method, path, body) =>
      path === "/api/status"
        ? raw(path, { method }).then((res) => parse(res))
        : withSession(path, {
            method,
            ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
          }),
    upload: (file) =>
      withSession("/api/extract", {
        method: "POST",
        headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) },
        body: file,
      }),
    login: async (accessCode) => {
      await session(accessCode);
    },
  };
};

export const api = createApiClient();
