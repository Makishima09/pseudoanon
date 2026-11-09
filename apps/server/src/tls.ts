import { createPrivateKey, X509Certificate } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { generate } from "selfsigned";

/*
 * En modo red, pseudoanon sirve por HTTPS con un certificado propio: lo
 * genera este equipo la primera vez y lo guarda en `data/tls/` (la clave,
 * solo legible por el usuario). No lo firma ninguna autoridad, así que el
 * navegador avisa la primera vez; quien entra compara la huella SHA-256 que
 * le enseña el navegador con la que sale en Ajustes y en la consola de la
 * cajita. Lo que importa es que la huella no cambie: se reutiliza siempre que
 * el certificado guardado sea válido y case con su clave.
 */

export interface TlsMaterial {
  key: string;
  cert: string;
  /** SHA-256 del certificado, como lo enseñan los navegadores (AB:CD:…). */
  fingerprint256: string;
}

export interface CertificateHosts {
  ips: readonly string[];
  names: readonly string[];
}

const YEARS = 5;

const usable = (key: string, cert: string, now: Date): TlsMaterial | undefined => {
  try {
    const x509 = new X509Certificate(cert);
    if (new Date(x509.validTo) <= now || !x509.checkPrivateKey(createPrivateKey(key))) return undefined;
    return { key, cert, fingerprint256: x509.fingerprint256 };
  } catch {
    return undefined;
  }
};

const writePrivate = async (path: string, content: string): Promise<void> => {
  const temp = `${path}.${process.pid}.tmp`;
  await writeFile(temp, content, { encoding: "utf8", mode: 0o600 });
  await rename(temp, path);
};

export const loadOrCreateCertificate = async (dir: string, hosts: CertificateHosts, now = new Date()): Promise<TlsMaterial> => {
  await mkdir(dir, { recursive: true });
  const keyPath = join(dir, "key.pem");
  const certPath = join(dir, "cert.pem");
  try {
    const existing = usable(await readFile(keyPath, "utf8"), await readFile(certPath, "utf8"), now);
    if (existing !== undefined) return existing;
  } catch {
    // No hay certificado todavía (o no se puede leer): se hace uno.
  }
  const notAfter = new Date(now);
  notAfter.setFullYear(notAfter.getFullYear() + YEARS);
  const generated = await generate([{ name: "commonName", value: "pseudoanon" }, { name: "organizationName", value: "pseudoanon (local)" }], {
    keyType: "ec",
    curve: "P-256",
    algorithm: "sha256",
    notBeforeDate: now,
    notAfterDate: notAfter,
    extensions: [
      { name: "basicConstraints", cA: false },
      { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
      { name: "extKeyUsage", serverAuth: true },
      {
        name: "subjectAltName",
        altNames: [...hosts.names.map((value) => ({ type: 2 as const, value })), ...hosts.ips.map((ip) => ({ type: 7 as const, ip }))],
      },
    ],
  });
  await writePrivate(keyPath, generated.private);
  await writeFile(certPath, generated.cert, "utf8");
  const material = usable(generated.private, generated.cert, now);
  if (material === undefined) throw new Error("The generated certificate is not usable.");
  return material;
};
