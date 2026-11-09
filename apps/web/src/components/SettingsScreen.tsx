import { useEffect, useState, type FormEvent } from "react";
import { api, ApiFailure } from "../api.js";
import type { PublicSettings } from "../types.js";
import { Notice } from "./Notice.js";

type Props = { onSaved: () => void; onAuthError: (e: unknown) => void };

export const SettingsScreen = ({ onSaved, onAuthError }: Props) => {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [networkMode, setNetworkMode] = useState<"local" | "lan">("local");
  const [accessCode, setAccessCode] = useState("");
  const [message, setMessage] = useState<{ tone: "success" | "error" | "warning"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [generated, setGenerated] = useState<string | null>(null);

  useEffect(() => {
    api
      .request<PublicSettings>("GET", "/api/settings")
      .then((s) => {
        setSettings(s);
        setModel(s.model);
        setNetworkMode(s.networkMode);
      })
      .catch((e: unknown) => {
        onAuthError(e);
        setMessage({ tone: "error", text: e instanceof ApiFailure ? e.message : "No se han podido cargar los ajustes." });
      });
  }, [onAuthError]);

  const save = async (patch: Record<string, unknown>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const next = await api.request<PublicSettings & { generatedAccessCode?: string }>("PUT", "/api/settings", patch);
      setSettings(next);
      setGenerated(next.generatedAccessCode ?? null);
      setApiKey("");
      setAccessCode("");
      setMessage(
        next.restartRequired === true
          ? { tone: "warning", text: `${done} El cambio de red se aplica al reiniciar pseudoanon (cierra la ventana y vuelve a abrirlo).` }
          : { tone: "success", text: done },
      );
      onSaved();
    } catch (e) {
      onAuthError(e);
      setMessage({ tone: "error", text: e instanceof ApiFailure ? e.message : "No se han podido guardar los ajustes." });
    } finally {
      setBusy(false);
    }
  };

  const submitAi = (event: FormEvent) => {
    event.preventDefault();
    const patch: Record<string, unknown> = { model: model.trim() };
    if (apiKey.trim() !== "") patch["apiKey"] = apiKey.trim();
    void save(patch, "Ajustes de la IA guardados.");
  };

  const submitNetwork = (event: FormEvent) => {
    event.preventDefault();
    const patch: Record<string, unknown> = { networkMode };
    if (accessCode !== "") patch["accessCode"] = accessCode;
    void save(patch, "Ajustes de red guardados.");
  };

  if (settings === null) {
    return (
      <div className="page">
        <h1 className="page__title">Ajustes</h1>
        {message !== null ? <Notice tone={message.tone}>{message.text}</Notice> : <p className="muted">Cargando…</p>}
      </div>
    );
  }

  return (
    <div className="page">
      <h1 className="page__title">Ajustes</h1>
      <p className="page__lead">Se guardan solo en este equipo, en la carpeta «data» de pseudoanon.</p>
      {message !== null && <Notice tone={message.tone}>{message.text}</Notice>}

      <form className="card" onSubmit={submitAi} aria-labelledby="ai-title">
        <h2 id="ai-title" className="card__title">La IA</h2>
        <label className="field">
          <span className="field__label">Clave de Anthropic</span>
          <input
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={settings.hasApiKey ? `Guardada (termina en ${settings.apiKeyHint ?? "…"})` : "sk-ant-…"}
            aria-describedby="key-hint"
          />
          <span id="key-hint" className="small muted">
            {settings.hasApiKey ? "Déjalo vacío para mantener la que hay." : "Sin clave puedes ver lo que sale, pero no enviarlo."}
          </span>
        </label>
        <label className="field">
          <span className="field__label">Modelo</span>
          <input value={model} onChange={(e) => setModel(e.target.value)} required maxLength={100} spellCheck={false} aria-describedby="model-hint" />
          <span id="model-hint" className="small muted">
            El identificador del modelo de Anthropic. Por defecto, claude-opus-5.
          </span>
        </label>
        <div className="row">
          <button type="submit" className="button button--primary" disabled={busy}>
            Guardar
          </button>
          {settings.hasApiKey && (
            <button type="button" className="button button--quiet" disabled={busy} onClick={() => void save({ apiKey: null }, "Clave borrada.")}>
              Borrar la clave
            </button>
          )}
        </div>
      </form>

      <form className="card" onSubmit={submitNetwork} aria-labelledby="net-title">
        <h2 id="net-title" className="card__title">Red</h2>
        <fieldset className="choices">
          <legend className="field__label">Quién puede abrir pseudoanon</legend>
          <label className="choice">
            <input type="radio" name="network" value="local" checked={networkMode === "local"} onChange={() => setNetworkMode("local")} />
            <span>
              <strong>Solo este equipo</strong>
              <span className="small muted block">Lo más seguro. Es lo que viene por defecto.</span>
            </span>
          </label>
          <label className="choice">
            <input type="radio" name="network" value="lan" checked={networkMode === "lan"} onChange={() => setNetworkMode("lan")} />
            <span>
              <strong>Los equipos de la red de la oficina, con código de acceso</strong>
              <span className="small muted block">Para la cajita o para que varias personas lo usen desde su ordenador.</span>
            </span>
          </label>
        </fieldset>
        {networkMode === "lan" && (
          <label className="field">
            <span className="field__label">Código de acceso{settings.hasAccessCode ? " (ya hay uno; escribe otro para cambiarlo)" : ""}</span>
            <input
              type="password"
              autoComplete="new-password"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)}
              minLength={10}
              required={!settings.hasAccessCode}
            />
            <span className="small muted">
              Al menos 10 caracteres. Desde este mismo equipo no se pide. Al cambiarlo, todos los equipos tienen que volver a
              entrar.
            </span>
          </label>
        )}
        {networkMode === "lan" && (
          <div className="row">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void save({ networkMode: "lan", generateAccessCode: true }, "Código nuevo generado.")}
            >
              Generar un código seguro
            </button>
          </div>
        )}
        {networkMode === "lan" && (
          <p className="small muted">
            En la red de la oficina, pseudoanon va cifrado (https) con un certificado propio que crea este equipo. Como no lo firma
            ninguna autoridad, el navegador avisa la primera vez: antes de aceptarlo, comprueba que la huella SHA-256 que enseña es
            la de aquí.
          </p>
        )}
        {settings.tlsFingerprint !== undefined && settings.tlsFingerprint !== null && (
          <div className="fingerprint">
            <p className="field__label">Huella del certificado (SHA-256)</p>
            <p className="code code--wrap">{settings.tlsFingerprint}</p>
          </div>
        )}
        {generated !== null && (
          <Notice tone="warning" title="Apunta este código: no se vuelve a enseñar">
            <p className="code">{generated}</p>
          </Notice>
        )}
        <button type="submit" className="button button--primary" disabled={busy}>
          Guardar
        </button>
      </form>
    </div>
  );
};
