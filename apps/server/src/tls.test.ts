import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadOrCreateCertificate } from "./tls.js";

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "pseudoanon-tls-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const HOSTS = { ips: ["127.0.0.1", "192.168.1.20"], names: ["localhost", "cajita-ficticia", "cajita-ficticia.local"] };
const FINGERPRINT = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

describe("loadOrCreateCertificate", () => {
  it("la primera vez crea un certificado propio en la carpeta de datos, con los nombres y direcciones del equipo", async () => {
    const dir = tempDir();
    const tls = await loadOrCreateCertificate(dir, HOSTS);
    expect(tls.fingerprint256).toMatch(FINGERPRINT);
    const cert = new X509Certificate(readFileSync(join(dir, "cert.pem")));
    expect(cert.fingerprint256).toBe(tls.fingerprint256);
    expect(cert.subjectAltName).toContain("IP Address:192.168.1.20");
    expect(cert.subjectAltName).toContain("DNS:cajita-ficticia.local");
    expect(new Date(cert.validTo).getTime()).toBeGreaterThan(Date.now() + 365 * 24 * 3600 * 1000);
    expect(readFileSync(join(dir, "key.pem"), "utf8")).toContain("PRIVATE KEY");
    if (process.platform !== "win32") expect(statSync(join(dir, "key.pem")).mode & 0o077).toBe(0);
  });

  it("las siguientes veces usa el mismo: la huella no cambia", async () => {
    const dir = tempDir();
    const first = await loadOrCreateCertificate(dir, HOSTS);
    const again = await loadOrCreateCertificate(dir, { ips: ["10.0.0.9"], names: ["otro"] });
    expect(again.fingerprint256).toBe(first.fingerprint256);
    expect(again.cert).toBe(first.cert);
  });

  it("si el certificado guardado está roto o no casa con la clave, hace otro", async () => {
    const dir = tempDir();
    const first = await loadOrCreateCertificate(dir, HOSTS);
    writeFileSync(join(dir, "cert.pem"), "no es un certificado");
    const second = await loadOrCreateCertificate(dir, HOSTS);
    expect(second.fingerprint256).not.toBe(first.fingerprint256);
    const other = tempDir();
    await loadOrCreateCertificate(other, HOSTS);
    writeFileSync(join(dir, "key.pem"), readFileSync(join(other, "key.pem")));
    const third = await loadOrCreateCertificate(dir, HOSTS);
    expect(third.fingerprint256).not.toBe(second.fingerprint256);
  });
});
