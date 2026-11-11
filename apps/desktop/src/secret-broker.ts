/*
 * El proceso principal cifra y descifra la clave de Anthropic para el
 * servidor (`apps/server/src/secret-codec.ts`) con `safeStorage` de Electron:
 * en Windows, la protección de datos del usuario (DPAPI). Lo cifrado aquí
 * solo se descifra en este equipo y con este usuario.
 *
 * Sin Electron, para probarlo con vitest: `main.ts` le pasa `safeStorage`.
 * Una respuesta que falla no lleva nada más que su id, y nada se escribe en
 * ningún registro.
 */

export interface Crypto {
  available(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

export type SecretReply = { type: "secret-result"; id: number; ok: true; value: string } | { type: "secret-result"; id: number; ok: false };

/** Una clave de Anthropic cabe de sobra; lo que pase de aquí no es una clave. */
const MAX_VALUE = 16 * 1024;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})+(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$|^(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)$/;

/** La respuesta a una petición de cifrado del servidor, o `null` si el mensaje no es una. */
export const handleSecretRequest = (data: unknown, crypto: Crypto): SecretReply | null => {
  if (typeof data !== "object" || data === null) return null;
  const { type, id, op, value } = data as Record<string, unknown>;
  if (type !== "secret" || typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) return null;
  if ((op !== "encrypt" && op !== "decrypt") || typeof value !== "string" || value.length > MAX_VALUE) return null;
  const refused: SecretReply = { type: "secret-result", id, ok: false };
  try {
    if (!crypto.available()) return refused;
    if (op === "encrypt") return { type: "secret-result", id, ok: true, value: crypto.encrypt(value).toString("base64") };
    if (!BASE64.test(value)) return refused;
    return { type: "secret-result", id, ok: true, value: crypto.decrypt(Buffer.from(value, "base64")) };
  } catch {
    // Cifrado de otro equipo o de otro usuario: no se puede leer.
    return refused;
  }
};
