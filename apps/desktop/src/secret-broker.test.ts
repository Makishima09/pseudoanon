import { describe, expect, it } from "vitest";
import { handleSecretRequest, type Crypto } from "./secret-broker.js";

// Clave ficticia.
const KEY = "sk-ant-ficticia-0000000000";

/** La protección de Windows de mentira: da la vuelta a los bytes. */
const fakeCrypto = (options: { available?: boolean; failDecrypt?: boolean } = {}): Crypto => ({
  available: () => options.available ?? true,
  encrypt: (plain) => Buffer.from(plain, "utf8").reverse(),
  decrypt: (data) => {
    if (options.failDecrypt === true) throw new Error("Error while decrypting the ciphertext provided to safeStorage.decryptString.");
    return Buffer.from(data).reverse().toString("utf8");
  },
});

describe("handleSecretRequest", () => {
  it("cifra en base64 y lo cifrado vuelve a ser la clave", () => {
    const crypto = fakeCrypto();
    const encrypted = handleSecretRequest({ type: "secret", id: 1, op: "encrypt", value: KEY }, crypto);
    expect(encrypted).toMatchObject({ type: "secret-result", id: 1, ok: true });
    const cipher = (encrypted as { value: string }).value;
    expect(cipher).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(cipher).not.toContain("ficticia");
    expect(handleSecretRequest({ type: "secret", id: 2, op: "decrypt", value: cipher }, crypto)).toEqual({ type: "secret-result", id: 2, ok: true, value: KEY });
  });

  it("sin cifrado disponible, o si no se puede descifrar, contesta que no, sin nada más", () => {
    expect(handleSecretRequest({ type: "secret", id: 3, op: "encrypt", value: KEY }, fakeCrypto({ available: false }))).toEqual({
      type: "secret-result",
      id: 3,
      ok: false,
    });
    expect(handleSecretRequest({ type: "secret", id: 4, op: "decrypt", value: "AAAA" }, fakeCrypto({ failDecrypt: true }))).toEqual({
      type: "secret-result",
      id: 4,
      ok: false,
    });
  });

  it("lo que no es base64 no se intenta descifrar", () => {
    expect(handleSecretRequest({ type: "secret", id: 5, op: "decrypt", value: "no es base64!" }, fakeCrypto())).toEqual({ type: "secret-result", id: 5, ok: false });
    expect(handleSecretRequest({ type: "secret", id: 6, op: "decrypt", value: "" }, fakeCrypto())).toEqual({ type: "secret-result", id: 6, ok: false });
  });

  it("otros mensajes no son peticiones de cifrado", () => {
    for (const data of [
      null,
      "secret",
      { type: "ready" },
      { type: "secret", id: "1", op: "encrypt", value: KEY },
      { type: "secret", id: -1, op: "encrypt", value: KEY },
      { type: "secret", id: 1, op: "borrar", value: KEY },
      { type: "secret", id: 1, op: "encrypt", value: 3 },
      { type: "secret", id: 1, op: "encrypt", value: "x".repeat(20_000) },
    ])
      expect(handleSecretRequest(data, fakeCrypto()), JSON.stringify(data)?.slice(0, 80)).toBeNull();
  });
});
