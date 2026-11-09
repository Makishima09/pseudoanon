import { describe, expect, it } from "vitest";
import { createCodeLimiter, createSessions, generateAccessCode, hashAccessCode, isAllowedRequest, verifyAccessCode } from "./auth.js";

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
  const limiter = (now: () => number, overrides = {}) =>
    createCodeLimiter({ perIp: { max: 3, windowMs: 1000 }, global: { max: 10, windowMs: 60_000 }, baseLockMs: 1000, maxLockMs: 8000, maxEntries: 50, now, ...overrides });

  it("bloquea una dirección tras demasiados fallos, y no a las demás", () => {
    let now = 0;
    const l = limiter(() => now);
    for (let i = 0; i < 3; i++) {
      expect(l.check("10.0.0.2")).toBe(0);
      l.fail("10.0.0.2");
    }
    expect(l.check("10.0.0.2")).toBeGreaterThan(0);
    expect(l.check("10.0.0.3")).toBe(0);
    now = 1001;
    expect(l.check("10.0.0.2")).toBe(0);
  });

  it("muchas direcciones distintas no esquivan el límite: hay uno global, con bloqueo que crece", () => {
    let now = 0;
    const l = limiter(() => now);
    // 50 direcciones, dos fallos cada una: ninguna llega a su límite, pero el global sí.
    let allowed = 0;
    for (let ip = 0; ip < 50; ip++) {
      for (let k = 0; k < 2; k++) {
        if (l.check(`10.0.1.${ip}`) === 0) {
          allowed++;
          l.fail(`10.0.1.${ip}`);
        }
      }
    }
    expect(allowed).toBe(10);
    const first = l.check("10.0.9.9");
    expect(first).toBe(1000);
    // Al acabar el bloqueo, otros 10 fallos bloquean el doble de tiempo.
    now += first;
    for (let i = 0; i < 10; i++) {
      expect(l.check(`10.0.2.${i}`)).toBe(0);
      l.fail(`10.0.2.${i}`);
    }
    expect(l.check("10.0.9.9")).toBe(2000);
    now += 2000;
    for (let i = 0; i < 10; i++) l.fail(`10.0.3.${i}`);
    now += 0;
    expect(l.check("10.0.9.9")).toBe(4000);
    // Con tope.
    for (let round = 0; round < 5; round++) {
      now += l.check("10.0.9.9");
      for (let i = 0; i < 10; i++) l.fail(`10.0.4.${i}`);
    }
    expect(l.check("10.0.9.9")).toBe(8000);
  });

  it("un acierto vuelve a empezar la cuenta de esa dirección y del bloqueo", () => {
    let now = 0;
    const l = limiter(() => now);
    for (let i = 0; i < 10; i++) l.fail(`10.0.5.${i}`);
    now += l.check("x");
    for (let i = 0; i < 10; i++) l.fail(`10.0.6.${i}`);
    now += l.check("x");
    l.succeed("10.0.7.1");
    for (let i = 0; i < 10; i++) l.fail(`10.0.8.${i}`);
    expect(l.check("x")).toBe(1000);
  });

  it("no guarda más direcciones de las que caben", () => {
    const l = limiter(() => 0, { global: { max: 1_000_000, windowMs: 60_000 } });
    for (let i = 0; i < 500; i++) l.fail(`10.1.${Math.floor(i / 250)}.${i % 250}`);
    expect(l.size()).toBeLessThanOrEqual(50);
  });
});

describe("generateAccessCode", () => {
  it("da un código largo, legible y distinto cada vez", () => {
    const a = generateAccessCode();
    expect(a).toMatch(/^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){3}$/);
    expect(a).not.toMatch(/[01OI]/);
    expect(generateAccessCode()).not.toBe(a);
  });
});

describe("sesiones: cerrar todas", () => {
  it("clear invalida los tokens ya dados", () => {
    const sessions = createSessions();
    const token = sessions.issue();
    sessions.clear();
    expect(sessions.valid(token)).toBe(false);
  });
});

describe("isAllowedRequest: host y origen", () => {
  const hosts = new Set(["127.0.0.1:4317", "localhost:4317"]);

  it("acepta su propio host, con o sin origen igual", () => {
    expect(isAllowedRequest({ host: "127.0.0.1:4317" }, hosts)).toBe(true);
    expect(isAllowedRequest({ host: "localhost:4317", origin: "http://localhost:4317" }, hosts)).toBe(true);
    expect(isAllowedRequest({ host: "127.0.0.1:4317", "sec-fetch-site": "same-origin" }, hosts)).toBe(true);
  });

  it("en modo red, con HTTPS, el origen tiene que ser https", () => {
    const lan = new Set(["192.168.1.20:4317"]);
    expect(isAllowedRequest({ host: "192.168.1.20:4317", origin: "https://192.168.1.20:4317" }, lan, true)).toBe(true);
    expect(isAllowedRequest({ host: "192.168.1.20:4317", origin: "http://192.168.1.20:4317" }, lan, true)).toBe(false);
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
