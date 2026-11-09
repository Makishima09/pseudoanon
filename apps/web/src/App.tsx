import { useCallback, useEffect, useState } from "react";
import { api, ApiFailure } from "./api.js";
import { ClientsScreen } from "./components/ClientsScreen.js";
import { Icon } from "./components/Icon.js";
import { LoginScreen } from "./components/LoginScreen.js";
import { LogScreen } from "./components/LogScreen.js";
import { Notice } from "./components/Notice.js";
import { SettingsScreen } from "./components/SettingsScreen.js";
import { MobileNav, Sidebar, Topbar } from "./components/Shell.js";
import { ToastProvider } from "./components/Toast.js";
import { Workspace } from "./components/Workspace.js";
import { screenById, type ScreenId } from "./lib/shell.js";
import type { PublicSettings, Status } from "./types.js";

export const App = () => {
  const [screen, setScreen] = useState<ScreenId>("workspace");
  const [status, setStatus] = useState<Status | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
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

  // Si hay clave y qué modelo se usa solo se sabe con sesión: el estado público no lo dice.
  const refreshSettings = useCallback(async () => {
    try {
      const s = await api.request<PublicSettings>("GET", "/api/settings");
      setHasApiKey(s.hasApiKey);
      setModel(s.model);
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
      <main className="center-page">
        <Notice tone="error" title="pseudoanon no responde">
          {error}
        </Notice>
      </main>
    );
  }
  if (status === null) {
    return (
      <main className="center-page" aria-busy="true">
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

  const env = { mode: status.mode, model, hasApiKey };
  const info = screenById(screen);
  const navigate = (id: ScreenId) => {
    setScreen(id);
    document.getElementById("contenido")?.focus();
  };

  return (
    <ToastProvider>
      <div className="app">
        <a className="skip" href="#contenido">
          Saltar al contenido
        </a>
        <Sidebar current={screen} onNavigate={navigate} env={env} />
        <MobileNav open={menuOpen} onClose={() => setMenuOpen(false)} current={screen} onNavigate={navigate} env={env} />
        <div className="main">
          <Topbar
            screen={info}
            onMenu={() => setMenuOpen(true)}
            actions={
              <p className="trust">
                <Icon name="lock" size={16} />
                Los datos reales no salen de este equipo.
              </p>
            }
          />
          <main id="contenido" className="content" tabIndex={-1}>
            <p className="content__lead">{info.description}</p>
            {screen === "workspace" && (
              <Workspace hasApiKey={hasApiKey === true} goToSettings={() => navigate("settings")} onAuthError={onAuthError} />
            )}
            {screen === "clients" && <ClientsScreen onAuthError={onAuthError} />}
            {screen === "log" && <LogScreen onAuthError={onAuthError} />}
            {screen === "settings" && <SettingsScreen onSaved={() => void refreshSettings()} onAuthError={onAuthError} />}
          </main>
          <footer className="footer">
            Seudonimización: lo que sale sigue siendo dato personal y el contexto puede bastar para saber de quién se habla.
          </footer>
        </div>
      </div>
    </ToastProvider>
  );
};
