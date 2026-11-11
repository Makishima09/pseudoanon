import { X509Certificate } from "node:crypto";
import { join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, safeStorage, session, shell, Tray, type IpcMainInvokeEvent } from "electron";
import {
  applyDefaultOnce,
  defaultFlag,
  LOGIN_ARGS,
  LOGIN_ITEM_NAME,
  memoryLoginItem,
  OPEN_AT_LOGIN_CHANNELS,
  usesSystemLoginItem,
  type DefaultFlag,
  type LoginItem,
} from "./autostart.js";
import { dataDirOverride, serverEntry, serverEnv, startsHidden } from "./launch.js";
import { handleSecretRequest, type Crypto } from "./secret-broker.js";
import { failureText, type StartFailure } from "./server-messages.js";
import { ServerStartError, startServer, type RunningServer } from "./server-process.js";
import { allowsPermission, allowsRequest, externalLink, isAppPage, isTrustedSender } from "./window-policy.js";

/*
 * pseudoanon en su propia ventana. El proceso principal arranca el servidor
 * local en un proceso aparte, abre la ventana en su dirección y deja un icono
 * junto al reloj. Cerrar la ventana solo la esconde: el servidor sigue y se
 * vuelve a abrir desde el icono. «Salir» para el servidor y cierra.
 *
 * Una sola instancia: abrirlo otra vez enseña la ventana que ya hay. Con
 * `--oculto` (el arranque al iniciar sesión) no se enseña la ventana.
 *
 * Con `PSEUDOANON_DATA_DIR`, toda la carpeta de la aplicación va ahí (las
 * pruebas usan una temporal); sin ella, `%APPDATA%\pseudoanon`.
 *
 * Instalada, se abre sola al iniciar sesión (oculta) salvo que se desactive
 * en Ajustes; `PSEUDOANON_NO_AUTOSTART=1` no lo toca (ver `autostart.ts`).
 *
 * La clave de Anthropic la cifra este proceso para el servidor con la
 * protección de datos de Windows (`secret-broker.ts`).
 */

const APP_ID = "solutions.miguelbrito.pseudoanon";

const dataDir = dataDirOverride(process.env);
if (dataDir !== undefined) app.setPath("userData", dataDir);

let server: RunningServer | null = null;
let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let wantsWindow = !startsHidden(process.argv);

const appOrigin = (): string | null => server?.info.origin ?? null;

const iconPath = (): string => (app.isPackaged ? join(process.resourcesPath, "icon.ico") : join(__dirname, "..", "build", "icon.ico"));

/** Un enlace a otra web se abre en el navegador del sistema; cualquier otra cosa, en ningún sitio. */
const openOutside = (url: string): void => {
  const origin = appOrigin();
  const link = origin === null ? null : externalLink(url, origin);
  if (link !== null) void shell.openExternal(link);
};

const createWindow = (url: string): BrowserWindow => {
  const win = new BrowserWindow({
    title: "pseudoanon",
    width: 1280,
    height: 860,
    minWidth: 360,
    minHeight: 480,
    show: false,
    icon: iconPath(),
    backgroundColor: "#f5f6f8",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      preload: join(__dirname, "preload.js"),
    },
  });
  win.removeMenu();
  // El título es el de la aplicación, no el de la página.
  win.on("page-title-updated", (event) => event.preventDefault());
  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
  });
  win.on("closed", () => {
    window = null;
  });
  win.once("ready-to-show", () => win.show());
  void win.loadURL(url);
  return win;
};

const showWindow = (): void => {
  wantsWindow = true;
  if (server === null) return;
  if (window === null) {
    window = createWindow(server.info.url);
    return;
  }
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
};

/** Para el servidor (dejándole terminar lo que escribe) y cierra. */
const quit = async (): Promise<void> => {
  if (quitting) return;
  quitting = true;
  await server?.stop();
  app.quit();
};

const giveUp = (failure: StartFailure): void => {
  const { title, message } = failureText(failure);
  dialog.showMessageBoxSync({ type: "error", title: "pseudoanon", message: title, detail: message, buttons: ["Aceptar"], noLink: true });
  quitting = true;
  app.quit();
};

/** Todo lo que puede hacer una página: navegar, abrir ventanas, pedir permisos y pedir cosas por la red. */
const lockDown = (): void => {
  app.on("web-contents-created", (_event, contents) => {
    const guard = (event: Electron.Event, url: string): void => {
      const origin = appOrigin();
      if (origin !== null && isAppPage(url, origin)) return;
      event.preventDefault();
      openOutside(url);
    };
    contents.on("will-navigate", (event) => guard(event, event.url));
    contents.on("will-redirect", (event) => guard(event, event.url));
    contents.setWindowOpenHandler(({ url }) => {
      openOutside(url);
      return { action: "deny" };
    });
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });

  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const origin = appOrigin();
    callback(origin !== null && allowsPermission(permission, details.requestingUrl, origin));
  });
  ses.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    const origin = appOrigin();
    return origin !== null && allowsPermission(permission, requestingOrigin, origin);
  });
  // Ninguna petición de la ventana sale del propio servidor (el envío a la IA lo hace el servidor, por el guardián).
  ses.webRequest.onBeforeRequest((details, callback) => {
    const origin = appOrigin();
    callback({ cancel: origin === null || !allowsRequest(details.url, origin) });
  });

  // En modo red el servidor va por HTTPS con su propio certificado: se acepta solo ese, por su huella.
  app.on("certificate-error", (event, _contents, url, _error, certificate, callback) => {
    const info = server?.info;
    let fingerprint: string | null = null;
    try {
      fingerprint = new X509Certificate(certificate.data).fingerprint256;
    } catch {
      fingerprint = null;
    }
    const trusted = info !== undefined && info.tlsFingerprint !== null && isAppPage(url, info.origin) && fingerprint === info.tlsFingerprint;
    if (trusted) event.preventDefault();
    callback(trusted);
  });
};

/** La protección de datos de Windows (DPAPI), a través de Electron. */
const windowsCrypto: Crypto = {
  available: () => safeStorage.isEncryptionAvailable(),
  encrypt: (plain) => safeStorage.encryptString(plain),
  decrypt: (data) => safeStorage.decryptString(data),
};

/** El arranque de Windows de verdad (la entrada `Run` del usuario). */
const systemLoginItem = (): LoginItem => ({
  get: () => app.getLoginItemSettings({ args: [...LOGIN_ARGS] }).executableWillLaunchAtLogin,
  set: (openAtLogin) => app.setLoginItemSettings({ openAtLogin, args: [...LOGIN_ARGS], name: LOGIN_ITEM_NAME, enabled: true }),
});

/**
 * El interruptor de Ajustes. Solo contesta a la página principal de la propia
 * aplicación. Con `flag`, lo que se elija aquí deja sin efecto el valor por defecto.
 */
const exposeOpenAtLogin = (item: LoginItem, flag: DefaultFlag | null): void => {
  const trusted = (event: IpcMainInvokeEvent): boolean => {
    const frame = event.senderFrame;
    return isTrustedSender(frame === null ? null : { url: frame.url, isMainFrame: frame.parent === null }, appOrigin());
  };
  ipcMain.handle(OPEN_AT_LOGIN_CHANNELS.get, (event) => {
    if (!trusted(event)) throw new Error("forbidden");
    return item.get();
  });
  ipcMain.handle(OPEN_AT_LOGIN_CHANNELS.set, (event, value: unknown) => {
    if (!trusted(event) || typeof value !== "boolean") throw new Error("forbidden");
    item.set(value);
    // Lo ha elegido la persona: el valor por defecto ya no se aplica nunca.
    flag?.markApplied();
    return item.get();
  });
};

const createTray = (): void => {
  tray = new Tray(nativeImage.createFromPath(iconPath()));
  tray.setToolTip("pseudoanon");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Abrir pseudoanon", click: showWindow },
      { type: "separator" },
      { label: "Salir", click: () => void quit() },
    ]),
  );
  tray.on("click", showWindow);
};

const start = async (): Promise<void> => {
  app.setAppUserModelId(APP_ID);
  Menu.setApplicationMenu(null);
  lockDown();
  // La protección de Windows guarda su llave en «Local State», que Chromium escribe unos segundos
  // después de crearla. Se crea ya al arrancar: si la clave se guardara justo antes de un apagón,
  // con la llave aún sin escribir, al volver no se podría leer.
  try {
    if (windowsCrypto.available()) windowsCrypto.encrypt("pseudoanon");
  } catch {
    // Sin cifrado disponible: el servidor no guardará la clave y lo dirá en Ajustes.
  }
  const userData = app.getPath("userData");
  try {
    server = await startServer({
      entry: serverEntry({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appDir: app.getAppPath() }),
      env: serverEnv(process.env, userData),
      logPath: join(userData, "pseudoanon.log"),
      onRequest: (data) => handleSecretRequest(data, windowsCrypto),
    });
  } catch (error) {
    giveUp(error instanceof ServerStartError ? error.failure : { reason: "start_failed" });
    return;
  }
  server.onUnexpectedExit(() => {
    if (!quitting) giveUp({ reason: "stopped" });
  });
  const system = usesSystemLoginItem(app.isPackaged, process.env);
  const loginItem = system ? systemLoginItem() : memoryLoginItem();
  const flag = system ? defaultFlag(join(userData, "arranque.json")) : null;
  if (flag !== null) {
    try {
      applyDefaultOnce(loginItem, flag);
    } catch {
      // Sin poder escribir la marca o el registro, sigue sin arranque automático; se puede activar en Ajustes.
    }
  }
  exposeOpenAtLogin(loginItem, flag);
  createTray();
  if (wantsWindow) showWindow();
};

if (!app.requestSingleInstanceLock()) {
  // Ya hay una abierta (que enseña su ventana). Se sale sin más: un cierre normal
  // reescribiría «Local State» y podría pisar la llave de la que ya está abierta.
  app.exit(0);
} else {
  app.on("second-instance", showWindow);
  // Cerrar la ventana no es salir: sigue el icono junto al reloj.
  app.on("window-all-closed", () => undefined);
  app.on("before-quit", (event) => {
    if (quitting) return;
    event.preventDefault();
    void quit();
  });
  void app.whenReady().then(start);
}
