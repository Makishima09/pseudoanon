import { describe, expect, it } from "vitest";
import { failureText, parseServerMessage } from "./server-messages.js";

const local = "http://127.0.0.1:4393/";

describe("parseServerMessage", () => {
  it("«en marcha» con la dirección local", () => {
    expect(parseServerMessage({ type: "ready", url: local, tlsFingerprint: null })).toEqual({
      type: "ready",
      url: local,
      origin: local.slice(0, -1),
      tlsFingerprint: null,
    });
  });

  it("en modo red, https solo con la huella del certificado", () => {
    const secure = `https://127.0.0.1:4393/`;
    expect(parseServerMessage({ type: "ready", url: secure, tlsFingerprint: "AA:BB" })).toMatchObject({ type: "ready", tlsFingerprint: "AA:BB" });
    expect(parseServerMessage({ type: "ready", url: secure, tlsFingerprint: null })).toBeNull();
  });

  it("una dirección que no es la del propio equipo no se abre", () => {
    for (const url of [`http://otra-web-ficticia.example/`, `http://192.168.1.10:4393/`, `file:///C:/x`, "basura", 7])
      expect(parseServerMessage({ type: "ready", url, tlsFingerprint: null }), String(url)).toBeNull();
  });

  it("los fallos: puerto ocupado (con su número) o no arranca", () => {
    expect(parseServerMessage({ type: "failed", reason: "port_in_use", port: 4317 })).toEqual({ type: "failed", reason: "port_in_use", port: 4317 });
    expect(parseServerMessage({ type: "failed", reason: "start_failed" })).toEqual({ type: "failed", reason: "start_failed" });
    expect(parseServerMessage({ type: "failed", reason: "port_in_use", port: "4317" })).toBeNull();
  });

  it("lo demás se ignora", () => {
    for (const data of [null, "ready", { type: "otra" }, { type: "failed", reason: "otra" }]) expect(parseServerMessage(data)).toBeNull();
  });
});

describe("failureText", () => {
  it("puerto ocupado: dice cuál y qué hacer", () => {
    const { title, message } = failureText({ reason: "port_in_use", port: 4317 });
    expect(title).toContain("pseudoanon");
    expect(message).toContain("4317");
    expect(message).toMatch(/otra ventana|pnpm start/);
  });

  it("cada fallo tiene su mensaje en español, sin nombrarlo como anonimización", () => {
    for (const failure of [{ reason: "start_failed" }, { reason: "timeout" }, { reason: "stopped" }] as const) {
      const { title, message } = failureText(failure);
      expect(title.length).toBeGreaterThan(0);
      expect(message.length).toBeGreaterThan(20);
      expect(`${title} ${message}`).not.toMatch(/an[oó]nim/i);
    }
  });
});
