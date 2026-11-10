import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { request as httpsRequest } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import type { TLSSocket } from "node:tls";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiRequest } from "./api.js";
import { createHttpServer } from "./http-server.js";
import { loadOrCreateCertificate } from "./tls.js";

/*
 * El servidor de verdad, escuchando solo en 127.0.0.1 y en un puerto libre.
 * No sale nada fuera del equipo.
 */
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: string };

const send = (port: number, method: string, path: string, headers: Record<string, string>, body?: Buffer): Promise<Reply> =>
  new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });

const start = async () => {
  const staticDir = mkdtempSync(join(tmpdir(), "pseudoanon-web-"));
  mkdirSync(join(staticDir, "assets"));
  writeFileSync(join(staticDir, "index.html"), "<!doctype html><title>pseudoanon</title>");
  writeFileSync(join(staticDir, "assets", "app.js"), "console.log(1)");
  const seen: ApiRequest[] = [];
  let port = 0;
  const server = createHttpServer({
    api: {
      handle: async (req) => {
        seen.push(req);
        return { status: 200, body: { ok: true, bytes: req.body.length } };
      },
    },
    staticDir,
    allowedHosts: () => new Set([`127.0.0.1:${port}`]),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
  closers.push(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(staticDir, { recursive: true, force: true });
  });
  return { port, seen, host: { host: `127.0.0.1:${port}` } };
};

describe("createHttpServer", () => {
  it("pasa la API con su cuerpo y responde JSON sin caché", async () => {
    const { port, seen, host } = await start();
    const res = await send(port, "POST", "/api/preview", { ...host, "content-type": "application/json" }, Buffer.from('{"text":"x"}'));
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true, bytes: 12 });
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(seen[0]?.remoteAddress).toMatch(/127\.0\.0\.1/);
  });

  it("corta un cuerpo demasiado grande con 413", async () => {
    const { port, seen, host } = await start();
    const res = await send(port, "POST", "/api/preview", host, Buffer.alloc(3 * 1024 * 1024, 0x61));
    expect(res.status).toBe(413);
    expect(seen).toEqual([]);
  });

  it("sirve la interfaz con cabeceras de seguridad, y el index para cualquier otra ruta", async () => {
    const { port, host } = await start();
    const index = await send(port, "GET", "/", host);
    expect(index.status).toBe(200);
    expect(index.body).toContain("<title>pseudoanon</title>");
    expect(index.headers["content-security-policy"]).toMatch(/default-src 'self'/);
    expect(index.headers["x-frame-options"]).toBe("DENY");
    expect(index.headers["x-content-type-options"]).toBe("nosniff");
    expect((await send(port, "GET", "/assets/app.js", host)).headers["content-type"]).toMatch(/javascript/);
    expect((await send(port, "GET", "/ajustes", host)).body).toContain("<title>pseudoanon</title>");
  });

  it("no sale de su carpeta", async () => {
    const { port, host } = await start();
    for (const path of ["/../package.json", "/%2e%2e/%2e%2e/package.json", "/assets/..%5c..%5cpackage.json"]) {
      const res = await send(port, "GET", path, host);
      expect(res.body, path).not.toContain('"name"');
    }
  });

  it("con otro host no sirve nada (DNS rebinding)", async () => {
    const { port } = await start();
    expect((await send(port, "GET", "/", { host: "evil.example" })).status).toBe(403);
  });
});

describe("createHttpServer en modo red: HTTPS", () => {
  it("con certificado, sirve por TLS ese certificado y no contesta en claro", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "pseudoanon-tls-"));
    const tls = await loadOrCreateCertificate(dataDir, { ips: ["127.0.0.1"], names: ["localhost"] });
    const staticDir = mkdtempSync(join(tmpdir(), "pseudoanon-web-"));
    writeFileSync(join(staticDir, "index.html"), "<!doctype html><title>pseudoanon</title>");
    let port = 0;
    const server = createHttpServer({
      api: { handle: async () => ({ status: 200, body: { ok: true } }) },
      staticDir,
      allowedHosts: () => new Set([`127.0.0.1:${port}`]),
      tls: { key: tls.key, cert: tls.cert },
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
    closers.push(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(staticDir, { recursive: true, force: true });
      rmSync(dataDir, { recursive: true, force: true });
    });
    const secure = await new Promise<{ status: number; fingerprint: string; body: string }>((resolve, reject) => {
      // El certificado es propio: aquí se comprueba su huella en vez de una autoridad.
      const req = httpsRequest(
        { host: "127.0.0.1", port, path: "/", headers: { host: `127.0.0.1:${port}`, origin: `https://127.0.0.1:${port}` }, rejectUnauthorized: false },
        (res) => {
          const fingerprint = (res.socket as TLSSocket).getPeerX509Certificate()?.fingerprint256 ?? "";
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, fingerprint, body: Buffer.concat(chunks).toString("utf8") }));
        },
      );
      req.on("error", reject);
      req.end();
    });
    expect(secure.status).toBe(200);
    expect(secure.fingerprint).toBe(tls.fingerprint256);
    expect(secure.body).toContain("pseudoanon");
    // En claro no hay página: o se corta la conexión o no es un 200.
    const plain = await send(port, "GET", "/", { host: `127.0.0.1:${port}` }).catch(() => null);
    expect(plain === null || plain.status !== 200).toBe(true);
  });
});

describe("createHttpServer: comprobar antes de leer el cuerpo y limitar (P10-8a)", () => {
  const startWith = async (options: { maxConcurrentBodies?: number; slow?: boolean } = {}) => {
    const staticDir = mkdtempSync(join(tmpdir(), "pseudoanon-web-"));
    writeFileSync(join(staticDir, "index.html"), "<!doctype html><title>pseudoanon</title>");
    const seen: ApiRequest[] = [];
    let port = 0;
    const server = createHttpServer({
      api: {
        precheck: (req) => (req.headers["x-session-token"] === "bueno" ? null : { status: 401, body: { error: { code: "session_required" } } }),
        handle: async (req) => {
          seen.push(req);
          return { status: 200, body: { ok: true } };
        },
      },
      staticDir,
      allowedHosts: () => new Set([`127.0.0.1:${port}`]),
      ...(options.maxConcurrentBodies === undefined ? {} : { maxConcurrentBodies: options.maxConcurrentBodies }),
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
    closers.push(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(staticDir, { recursive: true, force: true });
    });
    return { server, port, seen, host: `127.0.0.1:${port}` };
  };

  it("sin sesión, contesta 401 sin leer el cuerpo (ni siquiera uno demasiado grande)", async () => {
    const { port, seen, host } = await startWith();
    const res = await send(port, "POST", "/api/preview", { host }, Buffer.alloc(3 * 1024 * 1024, 0x61));
    expect(res.status).toBe(401);
    expect(seen).toEqual([]);
  });

  it("como mucho N cuerpos a la vez: el siguiente recibe 503 sin esperar", async () => {
    const { port, host } = await startWith({ maxConcurrentBodies: 1 });
    // Una petición que empieza a mandar el cuerpo y se queda a medias.
    const first = request({ host: "127.0.0.1", port, method: "POST", path: "/api/preview", headers: { host, "x-session-token": "bueno", "content-length": "100" } });
    first.on("error", () => undefined);
    first.write("a".repeat(10));
    await new Promise((r) => setTimeout(r, 150));
    const second = await send(port, "POST", "/api/preview", { host, "x-session-token": "bueno" }, Buffer.from("{}"));
    expect(second.status).toBe(503);
    first.destroy();
  });

  it("limita las conexiones y los tiempos de espera", async () => {
    const { server } = await startWith();
    expect(server.maxConnections).toBeGreaterThan(0);
    expect(server.maxConnections).toBeLessThanOrEqual(256);
    expect(server.headersTimeout).toBeLessThanOrEqual(30_000);
    expect(server.requestTimeout).toBeLessThanOrEqual(120_000);
  });
});
