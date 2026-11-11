import { describe, expect, it } from "vitest";
import type { ParentPort } from "./desktop-bridge.js";
import { brokerCodec, plainCodec, SecretCodecError } from "./secret-codec.js";

// Claves ficticias.
const KEY = "sk-ant-ficticia-0000000000";

/**
 * Un `parentPort` con el proceso principal de mentira detrás: contesta a las
 * peticiones con `answer` (o no contesta si devuelve undefined).
 */
const fakeMain = (answer: (request: { id: number; op: string; value: string }) => Record<string, unknown> | undefined) => {
  const listeners: ((event: { data: unknown }) => void)[] = [];
  const requests: unknown[] = [];
  const port: ParentPort = {
    postMessage: (message) => {
      requests.push(message);
      const reply = answer(message as { id: number; op: string; value: string });
      if (reply !== undefined) queueMicrotask(() => listeners.forEach((l) => l({ data: reply })));
    },
    on: (_event, listener) => {
      listeners.push(listener);
    },
  };
  return { port, requests };
};

/** Un «cifrado» reversible cualquiera, para ver que va y vuelve por el canal. */
const reverse = (s: string) => [...s].reverse().join("");

describe("plainCodec", () => {
  it("no cifra (el servidor con node guarda como siempre) ni sabe leer lo cifrado por otro", async () => {
    expect(plainCodec.encrypts).toBe(false);
    await expect(plainCodec.decrypt("Y2lmcmFkbw==")).rejects.toBeInstanceOf(SecretCodecError);
  });
});

describe("brokerCodec", () => {
  it("pide al proceso principal cifrar y descifrar, y casa cada respuesta con su petición", async () => {
    const { port, requests } = fakeMain((r) => ({ type: "secret-result", id: r.id, ok: true, value: reverse(r.value) }));
    const codec = brokerCodec(port);
    expect(codec.encrypts).toBe(true);
    const [a, b] = await Promise.all([codec.encrypt(KEY), codec.decrypt("abc")]);
    expect(a).toBe(reverse(KEY));
    expect(b).toBe("cba");
    expect(requests).toEqual([
      { type: "secret", id: 1, op: "encrypt", value: KEY },
      { type: "secret", id: 2, op: "decrypt", value: "abc" },
    ]);
  });

  it("si el proceso principal no puede, falla con un error que no lleva la clave", async () => {
    const { port } = fakeMain((r) => ({ type: "secret-result", id: r.id, ok: false }));
    const error = await brokerCodec(port).encrypt(KEY).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SecretCodecError);
    expect(String((error as Error).message)).not.toContain("ficticia");
  });

  it("si no contesta a tiempo, falla", async () => {
    const { port } = fakeMain(() => undefined);
    await expect(brokerCodec(port, 20).decrypt("abc")).rejects.toBeInstanceOf(SecretCodecError);
  });

  it("una respuesta con otro id, o sin valor, no resuelve nada", async () => {
    const { port } = fakeMain((r) => ({ type: "secret-result", id: r.id + 100, ok: true, value: "x" }));
    await expect(brokerCodec(port, 20).encrypt(KEY)).rejects.toBeInstanceOf(SecretCodecError);
    const { port: port2 } = fakeMain((r) => ({ type: "secret-result", id: r.id, ok: true }));
    await expect(brokerCodec(port2, 20).encrypt(KEY)).rejects.toBeInstanceOf(SecretCodecError);
  });
});
