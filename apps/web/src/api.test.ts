import { describe, expect, it } from "vitest";
import { createApiClient, ApiFailure } from "./api.js";

type Call = { url: string; init: RequestInit };

/** Un `fetch` falso que contesta en orden lo que se le da. */
const fakeFetch = (replies: { status: number; body: unknown }[]) => {
  const calls: Call[] = [];
  const fn = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const reply = replies.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } });
  };
  return { fn: fn as typeof fetch, calls };
};

const headerOf = (call: Call | undefined, name: string) => new Headers(call?.init.headers).get(name);

describe("cliente de la API", () => {
  it("pide una sesión, la manda en cada petición y solo usa rutas relativas", async () => {
    const { fn, calls } = fakeFetch([
      { status: 200, body: { token: "a".repeat(64) } },
      { status: 200, body: { masked: "x" } },
    ]);
    const api = createApiClient(fn);
    expect(await api.request("POST", "/api/preview", { text: "x" })).toEqual({ masked: "x" });
    expect(calls.map((c) => c.url)).toEqual(["/api/session", "/api/preview"]);
    expect(headerOf(calls[1], "x-session-token")).toBe("a".repeat(64));
    expect(headerOf(calls[1], "content-type")).toBe("application/json");
  });

  it("si la sesión caduca, pide otra y repite una vez", async () => {
    const { fn, calls } = fakeFetch([
      { status: 200, body: { token: "a".repeat(64) } },
      { status: 401, body: { error: { code: "session_required", message: "caducada" } } },
      { status: 200, body: { token: "b".repeat(64) } },
      { status: 200, body: { ok: true } },
    ]);
    const api = createApiClient(fn);
    expect(await api.request("GET", "/api/settings")).toEqual({ ok: true });
    expect(headerOf(calls[3], "x-session-token")).toBe("b".repeat(64));
  });

  it("un error de la API llega con su código y su mensaje en español", async () => {
    const { fn } = fakeFetch([
      { status: 200, body: { token: "a".repeat(64) } },
      { status: 422, body: { error: { code: "protection_failed", message: "No se ha enviado nada." } } },
    ]);
    const api = createApiClient(fn);
    const error = await api.request("POST", "/api/send", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiFailure);
    expect(error).toMatchObject({ code: "protection_failed", status: 422, message: "No se ha enviado nada." });
  });

  it("sin conexión con el servidor, lo dice claro", async () => {
    const api = createApiClient((async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch);
    await expect(api.request("GET", "/api/status")).rejects.toMatchObject({ code: "offline" });
  });

  it("con código de acceso, lo manda al pedir la sesión", async () => {
    const { fn, calls } = fakeFetch([{ status: 200, body: { token: "c".repeat(64) } }]);
    const api = createApiClient(fn);
    await api.login("codigo-ficticio");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ accessCode: "codigo-ficticio" });
  });

  it("sube un documento con su nombre en la cabecera", async () => {
    const { fn, calls } = fakeFetch([
      { status: 200, body: { token: "a".repeat(64) } },
      { status: 200, body: { kind: "txt", text: "hola" } },
    ]);
    const api = createApiClient(fn);
    const file = new File(["hola"], "nómina ñ.txt", { type: "text/plain" });
    expect(await api.upload(file)).toEqual({ kind: "txt", text: "hola" });
    expect(calls[1]?.url).toBe("/api/extract");
    expect(decodeURIComponent(headerOf(calls[1], "x-file-name") ?? "")).toBe("nómina ñ.txt");
  });
});
