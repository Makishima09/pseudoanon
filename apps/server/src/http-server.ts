import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { extname, join, normalize, resolve, sep } from "node:path";
import type { Api } from "./api.js";
import { isAllowedRequest } from "./auth.js";
import { MAX_UPLOAD_BYTES } from "./extract.js";

/*
 * El único fichero que usa `node:http`, y solo para escuchar (lo comprueba el
 * test de punto único). Lee el cuerpo con límite, pasa la API y sirve la
 * interfaz ya compilada.
 */

/** Un documento de 200.000 caracteres en UTF-8, con margen; o un CSV grande. */
export const MAX_JSON_BYTES = 2 * 1024 * 1024;

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

class TooLarge extends Error {}

/**
 * El cuerpo, hasta `limit` bytes. Si se pasa, se deja de guardar y se
 * descarta el resto, para poder contestar 413 en vez de cortar la conexión;
 * si sigue llegando mucho más, se corta.
 */
const readBody = (req: IncomingMessage, limit: number): Promise<Buffer> =>
  new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = Number(req.headers["content-length"] ?? "0") > limit;
    if (tooLarge) reject(new TooLarge());
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (tooLarge) {
        if (size > limit * 4) req.destroy();
        return;
      }
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        reject(new TooLarge());
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks)));
    req.on("error", reject);
  });

const sendJson = (res: ServerResponse, status: number, body: unknown): void => {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(data),
  });
  res.end(data);
};

/**
 * Un cuerpo que no se va a leer: se descarta lo que llegue (así quien lo manda
 * recibe la respuesta en lugar de un corte) y, si sigue llegando mucho, se corta.
 */
const discardBody = (req: IncomingMessage): void => {
  let size = 0;
  req.on("data", (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_JSON_BYTES * 4) req.destroy();
  });
  req.on("error", () => undefined);
  req.resume();
};

/** Cuerpos que se leen a la vez, como mucho: más esperarían en memoria. */
export const MAX_CONCURRENT_BODIES = 8;
/** Conexiones abiertas a la vez, como mucho: la oficina no necesita más. */
export const MAX_CONNECTIONS = 128;

const headersOf = (req: IncomingMessage): Record<string, string | undefined> => {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(req.headers)) out[key] = Array.isArray(value) ? value.join(", ") : value;
  return out;
};

export interface HttpServerOptions {
  /** `precheck`, si está, se mira antes de leer el cuerpo. */
  api: Pick<Api, "handle"> & Partial<Pick<Api, "precheck">>;
  maxConcurrentBodies?: number;
  /** La interfaz compilada (`apps/web/dist`). */
  staticDir: string;
  allowedHosts: () => ReadonlySet<string>;
  /** En modo red: se sirve por HTTPS con este certificado (ver `tls.ts`). */
  tls?: { key: string; cert: string };
}

export const createHttpServer = (options: HttpServerOptions): Server => {
  const root = resolve(options.staticDir);

  /** Un fichero de la interfaz, sin salir de su carpeta. Lo que no existe es la propia aplicación. */
  const serveStatic = async (res: ServerResponse, pathname: string): Promise<void> => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      decoded = "/";
    }
    const candidate = normalize(join(root, decoded));
    const inside = candidate === root || candidate.startsWith(root + sep);
    let file = join(root, "index.html");
    if (inside && !decoded.includes("\0")) {
      try {
        if ((await stat(candidate)).isFile()) file = candidate;
      } catch {
        // No existe: la aplicación decide la ruta.
      }
    }
    try {
      const info = await stat(file);
      const type = CONTENT_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        "content-type": type,
        "content-length": info.size,
        // Los ficheros con huella (assets) no cambian; el index, sí.
        "cache-control": file.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
      });
      createReadStream(file).pipe(res);
    } catch {
      res.writeHead(503, { ...SECURITY_HEADERS, "content-type": "text/plain; charset=utf-8" });
      res.end("La interfaz no está compilada. Ejecuta «pnpm start».");
    }
  };

  const secure = options.tls !== undefined;
  const maxBodies = options.maxConcurrentBodies ?? MAX_CONCURRENT_BODIES;
  let reading = 0;
  const handler = (req: IncomingMessage, res: ServerResponse): void => {
    void (async () => {
      const pathname = (req.url ?? "/").split("?")[0] ?? "/";
      const headers = headersOf(req);
      try {
        if (pathname.startsWith("/api/")) {
          const meta = { method: req.method ?? "GET", path: pathname, headers, remoteAddress: req.socket.remoteAddress ?? "" };
          // Host, origen y sesión antes de leer nada: un extraño no hace que se guarde su cuerpo en memoria.
          const refused = options.api.precheck?.(meta) ?? null;
          if (refused !== null) {
            discardBody(req);
            sendJson(res, refused.status, refused.body);
            return;
          }
          if (reading >= maxBodies) {
            discardBody(req);
            sendJson(res, 503, { error: { code: "busy", message: "Hay demasiadas peticiones a la vez. Inténtalo de nuevo en unos segundos." } });
            return;
          }
          const limit = pathname === "/api/extract" ? MAX_UPLOAD_BYTES : MAX_JSON_BYTES;
          reading++;
          let body: Buffer;
          try {
            body = await readBody(req, limit);
          } finally {
            reading--;
          }
          const result = await options.api.handle({ ...meta, body });
          sendJson(res, result.status, result.body);
          return;
        }
        if (!isAllowedRequest(headers, options.allowedHosts(), secure)) {
          sendJson(res, 403, { error: { code: "forbidden", message: "Petición rechazada." } });
          return;
        }
        if (req.method !== "GET" && req.method !== "HEAD") {
          sendJson(res, 405, { error: { code: "method_not_allowed", message: "Método no permitido." } });
          return;
        }
        await serveStatic(res, pathname);
      } catch (error) {
        if (error instanceof TooLarge) {
          sendJson(res, 413, { error: { code: "too_large", message: "La petición es demasiado grande." } });
          return;
        }
        if (!res.headersSent) sendJson(res, 500, { error: { code: "internal_error", message: "Ha fallado algo inesperado." } });
        else res.destroy();
      }
    })();
  };

  const server =
    options.tls === undefined
      ? createServer(handler)
      : (createHttpsServer({ key: options.tls.key, cert: options.tls.cert, minVersion: "TLSv1.2" }, handler) as unknown as Server);
  // Límites: conexiones abiertas, y cuánto se espera a las cabeceras y a la petición entera (un documento de 10 MB por la red
  // de la oficina cabe de sobra en un minuto).
  server.maxConnections = MAX_CONNECTIONS;
  server.headersTimeout = 20_000;
  server.requestTimeout = 60_000;
  server.keepAliveTimeout = 5_000;
  return server;
};

export type { Server };
