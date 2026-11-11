import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * Adaptado del test de «punto único» de `model-guard` (email-legaltech).
 *
 * Todo lo que sale hacia la IA pasa por este paquete: es lo que garantiza que
 * se seudonimiza antes de enviar y que, si algo falla, no sale nada. Una
 * llamada directa desde otro sitio se saltaría esa garantía sin que ningún
 * otro test lo notara, así que se comprueba sobre el código.
 *
 * Buscar las llamadas (`.messages.create(`) no basta: un alias o
 * `client["messages"]` se escapan. Se corta antes: fuera de este paquete nadie
 * puede tener el SDK ni ninguna forma de abrir una conexión hacia fuera. Es
 * un cable trampa, no un análisis: lo que salte hay que mirarlo.
 *
 * Las excepciones, una por necesidad y cada una con lo justo:
 *
 * - el servidor local tiene que escuchar: solo `http-server.ts` importa
 *   `node:http`, y solo para crear el servidor (nada de `request` ni `get`);
 * - abrir el navegador al arrancar lanza un proceso: solo `open-browser.ts`;
 * - la dirección local (`http://127.0.0.1:…`) se escribe en un único sitio,
 *   `local-url.ts`;
 * - la interfaz habla con su propio servidor: solo `apps/web/src/api.ts`
 *   usa `fetch`, y nunca con una dirección completa;
 * - la aplicación de escritorio arranca el servidor en un proceso de Electron
 *   (`utilityProcess`): solo `apps/desktop/src/server-process.ts`; y abre la
 *   ventana en la dirección que le da el servidor y los enlaces de fuera en
 *   el navegador (`loadURL`, `openExternal`): solo `apps/desktop/src/main.ts`.
 *   La red de Electron (`net`), en ningún sitio.
 */

const root = fileURLToPath(new URL("../../..", import.meta.url));
const GUARD_DIR = "packages/guard/src";
const HTTP_SERVER = "apps/server/src/http-server.ts";
const OPEN_BROWSER = "apps/server/src/open-browser.ts";
const LOCAL_URL = "apps/server/src/local-url.ts";
const WEB_API = "apps/web/src/api.ts";
const DESKTOP_MAIN = "apps/desktop/src/main.ts";
const DESKTOP_SERVER = "apps/desktop/src/server-process.ts";

/**
 * Formas de abrir una conexión: `fetch` (también `globalThis["fetch"]` o en
 * otra variable), los módulos de red de Node con o sin `node:` (salvo `http`
 * y `https`, que van aparte), `undici`, `WebSocket`, `XMLHttpRequest`,
 * `EventSource` y `navigator.sendBeacon`.
 */
const OUTBOUND =
  /(?<![\w-])fetch\b(?!-)|["'`](?:node:)?(?:http2|net|tls|dgram|dns)["'`]|["'`]undici(?:\/[^"'`]*)?["'`]|\bWebSocket\b|\bXMLHttpRequest\b|\bEventSource\b|\bsendBeacon\b/;
/** `node:http` y `node:https`: el servidor los usa para escuchar (en modo red, con TLS). */
const NODE_HTTP = /["'`](?:node:)?https?["'`]/;
/** En el servidor, de ellos solo se puede traer lo necesario para escuchar. */
const HTTP_IMPORT = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'`](?:node:)?https?["'`]/g;
const HTTP_ALLOWED_NAMES: ReadonlySet<string> = new Set(["createServer", "IncomingMessage", "ServerResponse", "Server", "ServerOptions"]);
const URL_LITERAL = /\bhttps?:\/\//i;
const CHILD_PROCESS = /["'`](?:node:)?child_process["'`]/;
/** Los procesos de Electron. */
const ELECTRON_PROCESS = /\butilityProcess\b/;
/** Lo de Electron que carga direcciones o abre otras aplicaciones. */
const ELECTRON_OPEN = /\b(?:loadURL|downloadURL|openExternal|openPath)\b/;
/** La red de Electron: `net` traído de "electron" o `net.request`. */
const ELECTRON_NET = /\bnet\b[^;]*["'`]electron["'`]|require\(\s*["'`]electron["'`]\s*\)\s*\.\s*net\b|\bnet\s*\.\s*request\b/;

/** Un paquete de Anthropic (`@anthropic-ai/sdk`, `@anthropic-ai/bedrock-sdk`, …) con valor. */
const ANTHROPIC_MODULE = String.raw`["'\x60]@anthropic-ai\/[^"'\x60]*["'\x60]`;
const SDK_VALUE_IMPORT = new RegExp(
  [
    String.raw`(?:^|[\s;])(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s*${ANTHROPIC_MODULE}`,
    String.raw`(?:^|[\s;])import\s*${ANTHROPIC_MODULE}`,
    String.raw`\bimport\s*\(\s*${ANTHROPIC_MODULE}`,
    String.raw`\brequire\s*\(\s*${ANTHROPIC_MODULE}`,
  ].join("|"),
  "m",
);
const ANTHROPIC_HOST = /api\.anthropic\.com/i;

const SOURCE = /\.(?:[cm]?ts|[cm]?js|tsx|jsx)$/;
const TEST = /\.test\.[cm]?[jt]sx?$/;

type Rule = { name: string; test: (code: string) => boolean; allowed: (file: string) => boolean };

const insideGuard = (file: string) => file.startsWith(`${GUARD_DIR}/`);

/**
 * El código sin comentarios de bloque ni líneas de comentario: las cabeceras
 * de atribución llevan la dirección del proyecto original, y eso no conecta
 * con nada. Una dirección en una cadena sigue contando.
 */
const withoutComments = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** Si el código importa de `node:http` algo que no sirve solo para escuchar. */
const httpBeyondListening = (code: string): boolean => {
  if (!NODE_HTTP.test(code)) return false;
  const imports = [...code.matchAll(HTTP_IMPORT)];
  // Cualquier otra forma de traer el módulo (por defecto, `* as`, `require`) da acceso a `request`.
  const mentions = code.match(new RegExp(NODE_HTTP.source, "g"))?.length ?? 0;
  if (imports.length !== mentions) return true;
  return imports.some((m) =>
    (m[1] ?? "")
      .split(",")
      // «createServer as createHttpsServer» trae createServer.
      .map((name) => name.trim().replace(/^type\s+/, "").replace(/\s+as\s+\w+$/, ""))
      .filter((name) => name !== "")
      .some((name) => !HTTP_ALLOWED_NAMES.has(name)),
  );
};

const RULES: readonly Rule[] = [
  { name: "importa el SDK de Anthropic con valor", test: (code) => SDK_VALUE_IMPORT.test(code), allowed: insideGuard },
  { name: "llama a api.anthropic.com", test: (code) => ANTHROPIC_HOST.test(code), allowed: insideGuard },
  {
    name: "abre conexiones hacia fuera",
    test: (code) => OUTBOUND.test(code),
    allowed: (f) => insideGuard(f) || f === WEB_API,
  },
  {
    name: "usa node:http",
    test: (code) => NODE_HTTP.test(code),
    allowed: (f) => insideGuard(f) || f === HTTP_SERVER,
  },
  {
    name: "usa de node:http algo más que lo necesario para escuchar",
    test: httpBeyondListening,
    allowed: insideGuard,
  },
  {
    name: "escribe una dirección http(s)",
    test: (code) => URL_LITERAL.test(code),
    allowed: (f) => insideGuard(f) || f === LOCAL_URL,
  },
  { name: "lanza procesos", test: (code) => CHILD_PROCESS.test(code), allowed: (f) => f === OPEN_BROWSER },
  { name: "lanza procesos de Electron", test: (code) => ELECTRON_PROCESS.test(code), allowed: (f) => f === DESKTOP_SERVER },
  { name: "abre direcciones u otras aplicaciones con Electron", test: (code) => ELECTRON_OPEN.test(code), allowed: (f) => f === DESKTOP_MAIN },
  { name: "usa la red de Electron", test: (code) => ELECTRON_NET.test(code), allowed: () => false },
];

/** Los comentarios no conectan con nada: el código se mira sin ellos. */
const violations = (file: string, code: string): string[] => {
  const bare = withoutComments(code);
  return RULES.filter((r) => !r.allowed(file) && r.test(bare)).map((r) => r.name);
};

const sourceFiles = (): string[] => {
  const files: string[] = [];
  for (const area of ["apps", "packages"]) {
    let names: string[];
    try {
      names = readdirSync(join(root, area));
    } catch {
      continue;
    }
    for (const name of names) {
      const src = join(root, area, name, "src");
      try {
        if (!statSync(src).isDirectory()) continue;
      } catch {
        continue;
      }
      for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
        if (SOURCE.test(file) && !TEST.test(file)) files.push(relative(root, join(src, file)).split(sep).join("/"));
      }
    }
  }
  return files;
};

describe("un único punto de salida hacia la IA", () => {
  const files = sourceFiles();

  it("encuentra el código del guardián y de los paquetes", () => {
    expect(files).toContain(`${GUARD_DIR}/guard.ts`);
    expect(files).toContain("packages/pseudonymizer/src/pseudonymizer.ts");
    expect(files).toContain("packages/name-detector/src/rampart-edge.ts");
    // Y las excepciones existen: si se mueven, la regla dejaría de vigilar el sitio correcto.
    for (const file of [HTTP_SERVER, OPEN_BROWSER, LOCAL_URL, WEB_API, "apps/web/src/App.tsx", DESKTOP_MAIN, DESKTOP_SERVER]) expect(files).toContain(file);
  });

  it("el comprobador reconoce las formas de saltarse el punto único", () => {
    const outside = "apps/otra/src/x.ts";
    const withClient = (call: string) => `import Anthropic from "@anthropic-ai/sdk";\nconst client = new Anthropic();\n${call}`;
    for (const code of [
      withClient("const m = client.messages; m.create({"),
      withClient('client["messages"].create({'),
      'import { AnthropicBedrock } from "@anthropic-ai/bedrock-sdk";\nnew AnthropicBedrock();',
      'import * as sdk from "@anthropic-ai/sdk";',
      'import Anthropic, { type APIError } from "@anthropic-ai/sdk";',
      'import "@anthropic-ai/sdk/shims/node";',
      'export { default } from "@anthropic-ai/sdk";',
      'const { default: Anthropic } = await import("@anthropic-ai/sdk");',
      'const Anthropic = require("@anthropic-ai/sdk");',
      'await fetch("https://api.anthropic.com/v1/messages", { method: "POST" });',
      'const url = "https://API.ANTHROPIC.COM/v1/complete";',
      "const get = globalThis.fetch;\nawait get(url);",
      'await globalThis["fetch"](url);',
      'import { request } from "node:https";',
      'import net from "node:net";',
      'import { request } from "undici";',
      'import { lookup } from "node:dns";',
      'import tls from "tls";',
      "const socket = new WebSocket(url);",
      "const xhr = new XMLHttpRequest();",
      "navigator.sendBeacon(url, data);",
      'import { createServer } from "node:http";',
      'const url = "http://127.0.0.1:8080/";',
      '// una línea de comentario\nconst url = `https://otro.example/${id}`;',
      'import { spawn } from "node:child_process";',
      'const { fork } = require("child_process");',
      'import { utilityProcess } from "electron";\nutilityProcess.fork("x.mjs");',
      'win.loadURL(url);',
      'void shell.openExternal(url);',
      'import { app, net } from "electron";',
      'const { net } = require("electron");',
      'const request = require("electron").net.request(url);',
    ]) {
      expect(violations(outside, code), code).not.toEqual([]);
    }
  });

  it("el servidor solo puede escuchar: nada de pedir a otros con node:http", () => {
    expect(violations(HTTP_SERVER, 'import { createServer, type IncomingMessage, type ServerResponse } from "node:http";')).toEqual([]);
    expect(violations(HTTP_SERVER, 'import { createServer as createHttpsServer } from "node:https";')).toEqual([]);
    for (const code of [
      'import { createServer, request } from "node:http";',
      'import { request } from "node:https";',
      'import { createServer as createHttpsServer, get } from "node:https";',
      'import { request as createServer } from "node:https";',
      'import https from "node:https";',
      'import { get } from "node:http";',
      'import http from "node:http";',
      'import * as http from "node:http";',
      'import { createServer } from "node:http";\nconst http = require("http");',
      'import { createServer } from "node:http";\nawait fetch("/x");',
      'import { createServer } from "node:http";\nconst u = "http://otro.es/";',
    ]) {
      expect(violations(HTTP_SERVER, code), code).not.toEqual([]);
    }
  });

  it("la interfaz solo habla con su servidor, sin direcciones completas", () => {
    expect(violations(WEB_API, 'await fetch("/api/preview", { method: "POST" });')).toEqual([]);
    expect(violations(WEB_API, 'await fetch("https://api.anthropic.com/v1/messages");')).not.toEqual([]);
    expect(violations(WEB_API, 'await fetch("http://evil.example/");')).not.toEqual([]);
    expect(violations("apps/web/src/App.tsx", 'await fetch("/api/preview");')).not.toEqual([]);
  });

  it("deja pasar los tipos y el paquete del guardián", () => {
    const outside = "apps/otra/src/x.ts";
    for (const code of [
      'import type Anthropic from "@anthropic-ai/sdk";',
      'import type { Message } from "@anthropic-ai/sdk/resources/messages";',
      'import { createGuard, GuardError } from "@pseudoanon/guard";',
      "const answer = await guard.send({",
      "// Anthropic no ha podido contestar.",
      "/*\n * Adaptado de https://github.com/ejemplo/proyecto\n */\nexport const x = 1;",
      "// Ver https://ejemplo.es/licencia\nexport const y = 2;",
    ]) {
      expect(violations(outside, code), code).toEqual([]);
    }
    expect(violations(`${GUARD_DIR}/guard.ts`, 'import Anthropic from "@anthropic-ai/sdk";')).toEqual([]);
    expect(violations(OPEN_BROWSER, 'import { spawn } from "node:child_process";')).toEqual([]);
    // «sec-fetch-site» es una cabecera, no una llamada.
    expect(violations("apps/server/src/auth.ts", 'const site = headers["sec-fetch-site"];')).toEqual([]);
    expect(violations(LOCAL_URL, "export const localUrl = (port: number) => `http://127.0.0.1:${port}/`;")).toEqual([]);
    expect(violations(DESKTOP_SERVER, 'const child = utilityProcess.fork(entry, [], { env });')).toEqual([]);
    expect(violations(DESKTOP_MAIN, "void win.loadURL(url);\nvoid shell.openExternal(link);")).toEqual([]);
    // En la aplicación de escritorio, lo de siempre sigue prohibido.
    expect(violations(DESKTOP_MAIN, 'import { app, net } from "electron";')).not.toEqual([]);
    expect(violations(DESKTOP_MAIN, 'utilityProcess.fork("otro.mjs");')).not.toEqual([]);
    expect(violations(DESKTOP_SERVER, "void win.loadURL(url);")).not.toEqual([]);
    expect(violations(DESKTOP_MAIN, 'await fetch("/api/preview");')).not.toEqual([]);
    // Las variables con «net» dentro no son la red de Electron.
    expect(violations("apps/server/src/main.ts", "for (const net of list) hosts.add(net.address);")).toEqual([]);
  });

  it("fuera del guardián nadie tiene el SDK ni se conecta a ningún sitio", () => {
    const offenders = files
      .map((f) => ({ file: f, rules: violations(f, readFileSync(join(root, f), "utf8")) }))
      .filter((o) => o.rules.length > 0);
    expect(offenders).toEqual([]);
  });
});
