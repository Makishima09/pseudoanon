import { describe, expect, it, vi } from "vitest";
import { createDesktopBridge, type ParentPort } from "./desktop-bridge.js";

/** Un `process.parentPort` de mentira: guarda lo enviado y deja simular lo recibido. */
const fakePort = () => {
  const sent: unknown[] = [];
  const listeners: ((event: { data: unknown }) => void)[] = [];
  const port: ParentPort = {
    postMessage: (message) => sent.push(message),
    on: (_event, listener) => {
      listeners.push(listener);
    },
  };
  return { port, sent, receive: (data: unknown) => listeners.forEach((l) => l({ data })) };
};

describe("createDesktopBridge", () => {
  it("fuera de la aplicación de escritorio no hace nada", () => {
    const bridge = createDesktopBridge(undefined);
    expect(bridge.active).toBe(false);
    expect(() => bridge.notify({ type: "ready", url: "x", tlsFingerprint: null })).not.toThrow();
    expect(() => bridge.onStop(() => undefined)).not.toThrow();
    expect(bridge.secretCodec()).toBeNull();
  });

  it("dentro, cifra por el mismo canal, siempre con el mismo códec", () => {
    const { port } = fakePort();
    const bridge = createDesktopBridge(port);
    const codec = bridge.secretCodec();
    expect(codec?.encrypts).toBe(true);
    expect(bridge.secretCodec()).toBe(codec);
  });

  it("avisa a la aplicación de que está en marcha o de por qué no arranca", () => {
    const { port, sent } = fakePort();
    const bridge = createDesktopBridge(port);
    expect(bridge.active).toBe(true);
    bridge.notify({ type: "failed", reason: "port_in_use", port: 4317 });
    expect(sent).toEqual([{ type: "failed", reason: "port_in_use", port: 4317 }]);
  });

  it("se para cuando la aplicación lo pide, y no con otros mensajes", () => {
    const { port, receive } = fakePort();
    const stop = vi.fn();
    createDesktopBridge(port).onStop(stop);
    receive({ type: "otra-cosa" });
    receive("stop");
    receive(null);
    expect(stop).not.toHaveBeenCalled();
    receive({ type: "stop" });
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
