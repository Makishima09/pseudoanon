import { describe, expect, it } from "vitest";
import { createAttemptLimiter, createSessions, hashAccessCode, isAllowedRequest, verifyAccessCode } from "./auth.js";

describe("código de acceso", () => {
  it("se guarda con sal y se comprueba sin guardar el código", async () => {
    const stored = await hashAccessCode("prueba-1234");
    expect(JSON.stringify(stored)).not.toContain("prueba-1234");
    expect(await verifyAccessCode("prueba-1234", stored)).toBe(true);
    expect(await verifyAccessCode("prueba-1235", stored)).toBe(false);
    expect(await verifyAccessCode("", stored)).toBe(false);
    const again = await hashAccessCode("prueba-1234");
    expect(again.salt).not.toBe(stored.salt);
  });
});

describe("sesiones", () => {
  it("un token vale hasta que caduca; uno inventado, nunca", () => {
    let now = 1_000;
    const sessions = createSessions({ ttlMs: 100, now: () => now });
    const token = sessions.issue();
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(sessions.valid(token)).toBe(true);
    expect(sessions.valid("0".repeat(64))).toBe(false);
    expect(sessions.valid(undefined)).toBe(false);
    now += 101;
    expect(sessions.valid(token)).toBe(false);
  });
});

describe("intentos del código", () => {
  it("bloquea tras demasiados fallos desde la misma dirección", () => {
    let now = 0;
    const limiter = createAttemptLimiter({ max: 3, windowMs: 1000, now: () => now });
    for (let i = 0; i < 3; i++) expect(limiter.allow("10.0.0.2")).toBe(true);
    expect(limiter.allow("10.0.0.2")).toBe(false);
    expect(limiter.allow("10.0.0.3")).toBe(true);
    now = 1001;
    expect(limiter.allow("10.0.0.2")).toBe(true);
  });
});

describe("isAllowedRequest: host y origen", () => {
  const hosts = new Set(["127.0.0.1:4317", "localhost:4317"]);

  it("acepta su propio host, con o sin origen igual", () => {
    expect(isAllowedRequest({ host: "127.0.0.1:4317" }, hosts)).toBe(true);
    expect(isAllowedRequest({ host: "localhost:4317", origin: "http://localhost:4317" }, hosts)).toBe(true);
    expect(isAllowedRequest({ host: "127.0.0.1:4317", "sec-fetch-site": "same-origin" }, hosts)).toBe(true);
  });

  it("rechaza otro host (DNS rebinding), otro origen y peticiones entre sitios", () => {
    expect(isAllowedRequest({ host: "evil.example:4317" }, hosts)).toBe(false);
    expect(isAllowedRequest({}, hosts)).toBe(false);
    expect(isAllowedRequest({ host: "127.0.0.1:4317", origin: "http://evil.example" }, hosts)).toBe(false);
    expect(isAllowedRequest({ host: "127.0.0.1:4317", origin: "null" }, hosts)).toBe(false);
    expect(isAllowedRequest({ host: "127.0.0.1:4317", origin: "https://127.0.0.1:4317" }, hosts)).toBe(false);
    expect(isAllowedRequest({ host: "127.0.0.1:4317", "sec-fetch-site": "cross-site" }, hosts)).toBe(false);
  });
});
