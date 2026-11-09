import { useCallback, useEffect, useState } from "react";
import { api, ApiFailure } from "./api.js";
import { ClientsScreen } from "./components/ClientsScreen.js";
import { LoginScreen } from "./components/LoginScreen.js";
import { LogScreen } from "./components/LogScreen.js";
import { Notice } from "./components/Notice.js";
import { SettingsScreen } from "./components/SettingsScreen.js";
import { Workspace } from "./components/Workspace.js";
import type { PublicSettings, Status } from "./types.js";

type Screen = "workspace" | "clients" | "log" | "settings";

const SCREENS: { id: Screen; label: string }[] = [
  { id: "workspace", label: "Documento" },
  { id: "clients", label: "Clientes" },
  { id: "log", label: "Registro de envíos" },
  { id: "settings", label: "Ajustes" },
];

export const App = () => {
  const [screen, setScreen] = useState<Screen>("workspace");
  const [status, setStatus] = useState<Status | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const s = await api.request<Status>("GET", "/api/status");
      setStatus(s);
      setError(null);
      return s;
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : "No se puede hablar con pseudoanon.");
      return null;
    }
  }, []);

  /** Cualquier pantalla que se encuentre sin sesión en modo red vuelve a pedir el código. */
  const onAuthError = useCallback((e: unknown) => {
    if (e instanceof ApiFailure && e.code === "access_code_required") setNeedsLogin(true);
  }, []);

  // Si hay clave solo se sabe con sesión: el estado público no lo dice.
  const refreshSettings = useCallback(async () => {
    try {
      setHasApiKey((await api.request<PublicSettings>("GET", "/api/settings")).hasApiKey);
    } catch (e) {
      onAuthError(e);
    }
  }, [onAuthError]);

  useEffect(() => {
    void refreshStatus().then((s) => {
      if (s?.needsCode === true) setNeedsLogin(true);
      else if (s !== null) void refreshSettings();
    });
  }, [refreshStatus, refreshSettings]);

  if (error !== null && status === null) {
    return (
      <main className="shell shell--center">
        <Notice tone="error" title="pseudoanon no responde">
          {error}
        </Notice>
      </main>
    );
  }
  if (status === null) {
    return (
      <main className="shell shell--center" aria-busy="true">
        <p className="muted">Cargando…</p>
      </main>
    );
  }
  if (needsLogin)
    return (
      <LoginScreen
        onDone={() => {
          setNeedsLogin(false);
          void refreshSettings();
        }}
      />
    );

  return (
    <div className="shell">
      <a className="skip" href="#contenido">
        Saltar al contenido
      </a>
      <header className="topbar">
        <div className="brand">
          <span className="brand__logo" aria-hidden="true" />
          <div>
            <p className="brand__name">pseudoanon</p>
            <p className="brand__tag">La IA, con los datos de tus clientes tapados</p>
          </div>
        </div>
        <nav aria-label="Secciones">
          <ul className="tabs">
            {SCREENS.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="tabs__item"
                  aria-current={screen === s.id ? "page" : undefined}
                  onClick={() => setScreen(s.id)}
                >
                  {s.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main id="contenido" className="content" tabIndex={-1}>
        {screen === "workspace" && (
          <Workspace hasApiKey={hasApiKey} goToSettings={() => setScreen("settings")} onAuthError={onAuthError} />
        )}
        {screen === "clients" && <ClientsScreen onAuthError={onAuthError} />}
        {screen === "log" && <LogScreen onAuthError={onAuthError} />}
        {screen === "settings" && <SettingsScreen onSaved={() => void refreshSettings()} onAuthError={onAuthError} />}
      </main>

      <footer className="footer">
        <p>
          Los datos se tapan en este equipo antes de salir y vuelven en la respuesta. Es seudonimización: lo que sale sigue
          siendo dato personal, y el contexto puede bastar para saber de quién se habla.
          {status.mode === "lan" ? " Abierto a la red de la oficina con código de acceso y conexión cifrada." : " Solo accesible desde este equipo."}
        </p>
      </footer>
    </div>
  );
};
