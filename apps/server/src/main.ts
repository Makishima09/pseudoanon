import { hostname, networkInterfaces } from "node:os";
import { createGuard, createRampartEdgeDetector, entitiesFromClients } from "@pseudoanon/guard";
import { createApi } from "./api.js";
import { processDesktopBridge } from "./desktop-bridge.js";
import { createHttpServer, type Server } from "./http-server.js";
import { resolveLayout } from "./layout.js";
import { plainCodec } from "./secret-codec.js";
import { appUrl } from "./local-url.js";
import { openBrowser } from "./open-browser.js";
import { loadOrCreateCertificate, type TlsMaterial } from "./tls.js";
import { createStore, type NetworkMode } from "./store.js";

/*
 * Arranque: `pnpm start` compila y llama a esto. Sin configurar nada, escucha
 * solo en 127.0.0.1 y abre el navegador. El modo red de oficina se elige en
 * Ajustes (con código de acceso) y se aplica al reiniciar.
 *
 * Variables opcionales: `PSEUDOANON_PORT` (por defecto 4317),
 * `PSEUDOANON_DATA_DIR` (por defecto `data/` en la raíz del repositorio; en el
 * servidor de un solo archivo es obligatoria), `PSEUDOANON_RESOURCES_DIR` (la
 * carpeta con la interfaz, el modelo y el WASM; ver `layout.ts`) y
 * `PSEUDOANON_NO_OPEN=1` para no abrir el navegador (la cajita).
 */

const DEFAULT_PORT = 4317;
/** Dentro de la aplicación de escritorio, el canal con ella; con `node`, no hace nada. */
const desktop = processDesktopBridge();

/** Lo define esbuild al hacer el servidor de un solo archivo (`scripts/bundle.mjs`). */
declare const __PSEUDOANON_BUNDLE__: boolean | undefined;
const BUNDLED = typeof __PSEUDOANON_BUNDLE__ !== "undefined" && __PSEUDOANON_BUNDLE__ === true;

/** Los host con los que se puede llegar a este servidor; cualquier otro es otra web (DNS rebinding). */
const allowedHostsFor = (mode: NetworkMode, port: number): Set<string> => {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
  if (mode === "lan") {
    const name = hostname().toLowerCase();
    hosts.add(`${name}:${port}`);
    hosts.add(`${name}.local:${port}`);
    for (const list of Object.values(networkInterfaces())) {
      for (const net of list ?? []) {
        hosts.add(net.family === "IPv6" ? `[${net.address.toLowerCase()}]:${port}` : `${net.address}:${port}`);
      }
    }
  }
  return hosts;
};

const listen = (server: Server, port: number, host: string): Promise<void> =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

const main = async (): Promise<void> => {
  const layout = resolveLayout({ env: process.env, moduleUrl: import.meta.url, bundled: BUNDLED });
  const dataDir = layout.dataDir;
  const port = Number(process.env["PSEUDOANON_PORT"] ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PSEUDOANON_PORT no es un puerto válido.");

  // En la aplicación de escritorio, la clave se guarda cifrada (la cifra el proceso principal).
  const store = await createStore(dataDir, { codec: desktop.secretCodec() ?? plainCodec });
  const settings = store.settings();
  // Sin código de acceso no se abre a la red, aunque los ajustes lo pidan.
  const mode: NetworkMode = settings.networkMode === "lan" && settings.accessCode !== null ? "lan" : "local";
  if (settings.networkMode === "lan" && mode === "local") console.warn("Modo red pedido sin código de acceso: se queda en este equipo.");

  // Desde la carpeta de recursos, el mismo modelo con su huella comprobada.
  const detector = createRampartEdgeDetector(layout.detector === undefined ? {} : { ...layout.detector, pinned: true });
  const guard = createGuard({ knownEntities: () => entitiesFromClients(store.clients()), detector });
  // Cada vez que se pregunta: si cambia la dirección del equipo en la red, sigue valiendo.
  const allowedHosts = () => allowedHostsFor(mode, port);
  // En modo red, cifrado: un certificado propio que se crea la primera vez en data/tls.
  let tls: TlsMaterial | undefined;
  if (mode === "lan") {
    const name = hostname().toLowerCase();
    const ips = Object.values(networkInterfaces())
      .flatMap((list) => list ?? [])
      .map((net) => net.address);
    tls = await loadOrCreateCertificate(`${dataDir}/tls`, { ips: [...new Set(["127.0.0.1", ...ips])], names: ["localhost", name, `${name}.local`] });
  }
  const secure = tls !== undefined;
  const api = createApi({
    store,
    guard,
    network: { mode, allowedHosts, secure, ...(tls === undefined ? {} : { tlsFingerprint: tls.fingerprint256 }) },
  });
  const server = createHttpServer({
    api,
    staticDir: layout.staticDir,
    allowedHosts,
    ...(tls === undefined ? {} : { tls: { key: tls.key, cert: tls.cert } }),
  });

  const bind = mode === "lan" ? "0.0.0.0" : "127.0.0.1";
  try {
    await listen(server, port, bind);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
      console.error(`El puerto ${port} ya está en uso. ¿Está pseudoanon abierto en otra ventana? Usa PSEUDOANON_PORT para elegir otro.`);
      desktop.notify({ type: "failed", reason: "port_in_use", port });
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  const url = appUrl("127.0.0.1", port, secure);
  console.log(`pseudoanon está en marcha: ${url}`);
  if (mode === "lan") {
    const lan = [...allowedHosts()].filter((h) => /^\d+\.\d+\.\d+\.\d+:/.test(h) && !h.startsWith("127."));
    console.log(`En la red de la oficina (con código de acceso): ${lan.map((h) => appUrl(h.split(":")[0] ?? "", port, true)).join("  ")}`);
    console.log(`Huella SHA-256 del certificado (compruébala en el navegador): ${tls?.fingerprint256 ?? ""}`);
  }
  if (!desktop.active) console.log("Para cerrarlo, pulsa Ctrl+C en esta ventana.");
  desktop.notify({ type: "ready", url, tlsFingerprint: tls?.fingerprint256 ?? null });

  // El modelo de nombres se carga ya, para que la primera vista previa no espere.
  void detector.detect("Hola.").catch(() => console.warn("No se ha podido cargar el detector de nombres: no saldrá nada hasta que cargue."));
  if (process.env["PSEUDOANON_NO_OPEN"] !== "1") openBrowser(url);

  const stop = () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  // La aplicación de escritorio, al salir, pide parar así: las escrituras a medias terminan.
  desktop.onStop(stop);
};

main().catch((error: unknown) => {
  console.error("pseudoanon no ha podido arrancar:", error instanceof Error ? error.message : error);
  desktop.notify({ type: "failed", reason: "start_failed" });
  process.exitCode = 1;
});
