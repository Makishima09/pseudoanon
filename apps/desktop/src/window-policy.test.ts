import { describe, expect, it } from "vitest";
import { allowsPermission, allowsRequest, externalLink, isAppPage, isTrustedSender } from "./window-policy.js";

const app = "http://127.0.0.1:4393";
const other = "https://otra-web-ficticia.example";

describe("isAppPage", () => {
  it("solo las páginas del propio servidor", () => {
    expect(isAppPage(`${app}/`, app)).toBe(true);
    expect(isAppPage(`${app}/ajustes?x=1#y`, app)).toBe(true);
  });

  it("otro puerto, otro host, otro esquema o algo que no es una dirección: fuera", () => {
    expect(isAppPage(`http://127.0.0.1:4394/`, app)).toBe(false);
    expect(isAppPage(`http://localhost:4393/`, app)).toBe(false);
    expect(isAppPage(`https://127.0.0.1:4393/`, app)).toBe(false);
    expect(isAppPage(`file:///C:/Windows/win.ini`, app)).toBe(false);
    expect(isAppPage(`${other}/`, app)).toBe(false);
    expect(isAppPage("no es una dirección", app)).toBe(false);
  });
});

describe("externalLink", () => {
  it("un enlace http(s) a otra web se abre en el navegador", () => {
    expect(externalLink(`${other}/ayuda`, app)).toBe(`${other}/ayuda`);
  });

  it("nada de otros esquemas: ni archivos, ni programas, ni la propia aplicación", () => {
    for (const url of [`file:///C:/Windows/notepad.exe`, "javascript:alert(1)", "ms-settings:", "mailto:ficticio@example.com", `${app}/`, "basura"])
      expect(externalLink(url, app), url).toBeNull();
  });
});

describe("allowsRequest", () => {
  it("la ventana solo pide cosas a su propio servidor", () => {
    expect(allowsRequest(`${app}/api/preview`, app)).toBe(true);
    expect(allowsRequest(`${app}/assets/index.js`, app)).toBe(true);
    expect(allowsRequest("data:image/png;base64,AAAA", app)).toBe(true);
    expect(allowsRequest(`blob:${app}/0f0f0f0f-0000-0000-0000-000000000000`, app)).toBe(true);
  });

  it("nada hacia fuera, ni a otro puerto del equipo, ni a archivos", () => {
    for (const url of [
      `${other}/v1/messages`,
      `http://127.0.0.1:4317/api/preview`,
      `ws://127.0.0.1:4393/`,
      `file:///C:/Windows/win.ini`,
      `blob:${other}/0f0f0f0f-0000-0000-0000-000000000000`,
      "basura",
    ])
      expect(allowsRequest(url, app), url).toBe(false);
  });
});

describe("allowsPermission", () => {
  it("solo escribir en el portapapeles, y solo la propia aplicación", () => {
    expect(allowsPermission("clipboard-sanitized-write", app, app)).toBe(true);
    expect(allowsPermission("clipboard-sanitized-write", other, app)).toBe(false);
  });

  it("todo lo demás se deniega", () => {
    for (const permission of ["clipboard-read", "media", "geolocation", "notifications", "openExternal", "fullscreen", "unknown"])
      expect(allowsPermission(permission, app, app), permission).toBe(false);
  });
});

describe("isTrustedSender", () => {
  it("solo la página principal de la propia aplicación habla con el proceso principal", () => {
    expect(isTrustedSender({ url: `${app}/`, isMainFrame: true }, app)).toBe(true);
  });

  it("ni un marco de dentro, ni otra web, ni sin marco, ni antes de que haya servidor", () => {
    expect(isTrustedSender({ url: `${app}/`, isMainFrame: false }, app)).toBe(false);
    expect(isTrustedSender({ url: `${other}/`, isMainFrame: true }, app)).toBe(false);
    expect(isTrustedSender({ url: "file:///C:/x.html", isMainFrame: true }, app)).toBe(false);
    expect(isTrustedSender(null, app)).toBe(false);
    expect(isTrustedSender({ url: `${app}/`, isMainFrame: true }, null)).toBe(false);
  });
});
