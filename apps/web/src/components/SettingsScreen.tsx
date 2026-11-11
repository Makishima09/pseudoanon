import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiFailure } from "../api.js";
import { desktopApi, type DesktopApi } from "../lib/desktop.js";
import { MIN_ACCESS_CODE, modelOptions, validateAccessCode, validateApiKey, validateModel } from "../lib/settings.js";
import type { PublicSettings } from "../types.js";
import { Icon } from "./Icon.js";
import { useToast } from "./Toast.js";

type Props = { onSaved: () => void; onAuthError: (e: unknown) => void };
type Saved = PublicSettings & { generatedAccessCode?: string };

/** Una sección de ajustes: título y explicación a la izquierda, el formulario a la derecha. */
const Section = ({ id, title, description, children }: { id: string; title: string; description: ReactNode; children: ReactNode }) => (
  <section className="settings-section" aria-labelledby={id}>
    <div className="settings-section__intro">
      <h2 id={id} className="card__title">
        {title}
      </h2>
      <p className="field__help">{description}</p>
    </div>
    <div className="settings-section__body">{children}</div>
  </section>
);

const FieldError = ({ id, message }: { id: string; message: string | null }) =>
  message === null ? null : (
    <p id={id} className="field__error">
      <Icon name="alert" size={14} />
      {message}
    </p>
  );

/** Solo en la aplicación de escritorio: si se abre sola al iniciar sesión en Windows. */
const StartupSection = ({ desktop }: { desktop: DesktopApi }) => {
  const toast = useToast();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    desktop.getOpenAtLogin().then(setEnabled, () => setEnabled(false));
  }, [desktop]);

  const change = async (value: boolean) => {
    setBusy(true);
    try {
      const now = await desktop.setOpenAtLogin(value);
      setEnabled(now);
      toast("success", now ? "pseudoanon se abrirá al iniciar sesión." : "pseudoanon ya no se abrirá al iniciar sesión.");
    } catch {
      toast("error", "No se ha podido cambiar el arranque.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section id="startup-title" title="Arranque" description="Para que pseudoanon esté listo nada más encender el ordenador.">
      <div className="form">
        <label className="choice">
          <input type="checkbox" role="switch" checked={enabled === true} disabled={enabled === null || busy} onChange={(e) => void change(e.target.checked)} />
          <span>
            <strong>Abrir pseudoanon al iniciar sesión en Windows (en segundo plano)</strong>
            <span className="field__help block">Se queda junto al reloj, sin ventana. Se abre desde ese icono o desde el acceso directo.</span>
          </span>
        </label>
      </div>
    </Section>
  );
};

export const SettingsScreen = ({ onSaved, onAuthError }: Props) => {
  const toast = useToast();
  // En el navegador no existe: la sección de arranque no sale.
  const desktop = useMemo(() => desktopApi(), []);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [networkMode, setNetworkMode] = useState<"local" | "lan">("local");
  const [accessCode, setAccessCode] = useState("");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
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
        toast("error", e instanceof ApiFailure ? e.message : "No se han podido cargar los ajustes.");
      });
  }, [onAuthError, toast]);

  const save = async (section: string, patch: Record<string, unknown>, done: string) => {
    setBusy(section);
    try {
      const next = await api.request<Saved>("PUT", "/api/settings", patch);
      setSettings(next);
      setApiKey("");
      setAccessCode("");
      setTouched({});
      if (next.generatedAccessCode !== undefined) setGenerated(next.generatedAccessCode);
      toast(next.restartRequired === true ? "info" : "success", next.restartRequired === true ? `${done} El cambio de red se aplica al reiniciar pseudoanon.` : done);
      onSaved();
    } catch (e) {
      onAuthError(e);
      toast("error", e instanceof ApiFailure ? e.message : "No se han podido guardar los ajustes.");
    } finally {
      setBusy(null);
    }
  };

  if (settings === null) {
    return (
      <div className="page settings" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="settings-section settings-section--loading">
            <span className="skeleton" style={{ width: "40%" }} />
            <span className="skeleton" style={{ height: 96 }} />
          </div>
        ))}
      </div>
    );
  }

  const keyError = validateApiKey(apiKey);
  const modelError = validateModel(model);
  const codeError = validateAccessCode(accessCode, { lan: networkMode === "lan", hasExisting: settings.hasAccessCode });
  const show = (field: string, error: string | null) => (touched[field] === true ? error : null);
  const touch = (field: string) => setTouched((t) => ({ ...t, [field]: true }));

  const submitAi = (event: FormEvent) => {
    event.preventDefault();
    setTouched((t) => ({ ...t, apiKey: true, model: true }));
    if (keyError !== null || modelError !== null) return;
    const patch: Record<string, unknown> = { model: model.trim() };
    if (apiKey.trim() !== "") patch["apiKey"] = apiKey.trim();
    void save("ai", patch, "Conexión con la IA guardada.");
  };

  const submitNetwork = (event: FormEvent) => {
    event.preventDefault();
    if (networkMode === "lan" && !settings.hasAccessCode) {
      touch("networkCode");
      return;
    }
    void save("network", { networkMode }, "Red guardada.");
  };

  const submitCode = (event: FormEvent) => {
    event.preventDefault();
    touch("accessCode");
    if (accessCode === "" || codeError !== null) return;
    void save("security", { accessCode }, "Código de acceso cambiado. Todos los equipos tienen que volver a entrar.");
  };

  return (
    <div className="page settings">
      <Section
        id="ai-title"
        title="Conexión con la IA"
        description={
          settings.apiKeyProtected === true
            ? "La clave de Anthropic y el modelo. Se guardan solo en este equipo; la clave, cifrada con la protección de Windows."
            : "La clave de Anthropic y el modelo. Se guardan solo en este equipo, en la carpeta «data» de pseudoanon."
        }
      >
        <form className="form" onSubmit={submitAi} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="api-key">
              Clave de Anthropic
            </label>
            <p className="status-line">
              <span className={`dot dot--${settings.hasApiKey ? "ok" : "warn"}`} aria-hidden="true" />
              {settings.hasApiKey
                ? `Configurada (termina en ${settings.apiKeyHint ?? "…"})`
                : settings.apiKeyUnreadable === true
                  ? "La clave guardada no se puede leer en este equipo (¿se copiaron los datos de otro ordenador?). Escríbela otra vez para poder enviar."
                  : "Sin configurar: puedes ver lo que sale, pero no enviarlo."}
            </p>
            <input
              id="api-key"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              onBlur={() => touch("apiKey")}
              placeholder={settings.hasApiKey ? "Escribe otra para cambiarla" : "sk-ant-…"}
              aria-invalid={show("apiKey", keyError) !== null}
              aria-describedby="api-key-help api-key-error"
            />
            <p id="api-key-help" className="field__help">
              {settings.hasApiKey ? "Déjalo vacío para mantener la que hay." : "Las claves de Anthropic empiezan por «sk-ant-»."}
            </p>
            <FieldError id="api-key-error" message={show("apiKey", keyError)} />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="model">
              Modelo
            </label>
            <select
              id="model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              onBlur={() => touch("model")}
              aria-invalid={show("model", modelError) !== null}
              aria-describedby="model-help model-error"
            >
              {modelOptions(settings.model).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <p id="model-help" className="field__help">
              Opus 5.5 es el que mejor razona. Sonnet 5.5 y Haiku 5.5 contestan antes y cuestan menos.
            </p>
            <FieldError id="model-error" message={show("model", modelError)} />
          </div>
          <div className="form__actions">
            {settings.hasApiKey && (
              <button type="button" className="button button--danger" disabled={busy !== null} onClick={() => void save("ai", { apiKey: null }, "Clave borrada.")}>
                Borrar la clave
              </button>
            )}
            <button type="submit" className="button button--primary" disabled={busy !== null} aria-busy={busy === "ai"}>
              Guardar
            </button>
          </div>
        </form>
      </Section>

      <Section
        id="net-title"
        title="Red de la oficina"
        description="Quién puede abrir pseudoanon. En la red de la oficina va cifrado (https) con un certificado propio de este equipo."
      >
        <form className="form" onSubmit={submitNetwork} noValidate>
          <fieldset className="choices">
            <legend className="field__label">Acceso</legend>
            <label className="choice">
              <input type="radio" name="network" value="local" checked={networkMode === "local"} onChange={() => setNetworkMode("local")} />
              <span>
                <strong>Solo este equipo</strong>
                <span className="field__help block">Lo más seguro. Es lo que viene por defecto.</span>
              </span>
            </label>
            <label className="choice">
              <input type="radio" name="network" value="lan" checked={networkMode === "lan"} onChange={() => setNetworkMode("lan")} />
              <span>
                <strong>Equipos de la red de la oficina, con código de acceso</strong>
                <span className="field__help block">Para la cajita o para que varias personas lo usen desde su ordenador.</span>
              </span>
            </label>
          </fieldset>
          {networkMode === "lan" && !settings.hasAccessCode && touched["networkCode"] === true && (
            <FieldError id="network-error" message="Antes, pon un código de acceso en Seguridad." />
          )}
          {networkMode === "lan" && (
            <p className="field__help">
              El navegador avisará la primera vez porque el certificado no lo firma ninguna autoridad. Antes de aceptarlo, comprueba que la
              huella SHA-256 que enseña es la de aquí.
            </p>
          )}
          {settings.tlsFingerprint !== undefined && settings.tlsFingerprint !== null && (
            <div className="fingerprint">
              <p className="field__label">Huella del certificado (SHA-256)</p>
              <p className="code code--wrap">{settings.tlsFingerprint}</p>
            </div>
          )}
          <div className="form__actions">
            <button type="submit" className="button button--primary" disabled={busy !== null} aria-busy={busy === "network"}>
              Guardar
            </button>
          </div>
        </form>
      </Section>

      <Section
        id="sec-title"
        title="Seguridad"
        description="El código que piden los otros equipos de la oficina. Desde este mismo equipo no se pide. Al cambiarlo, todos tienen que volver a entrar."
      >
        <form className="form" onSubmit={submitCode} noValidate>
          <p className="status-line">
            <span className={`dot dot--${settings.hasAccessCode ? "ok" : "neutral"}`} aria-hidden="true" />
            {settings.hasAccessCode ? "Hay un código de acceso." : "Todavía no hay código de acceso."}
          </p>
          <div className="field">
            <label className="field__label" htmlFor="access-code">
              {settings.hasAccessCode ? "Nuevo código de acceso" : "Código de acceso"}
            </label>
            <input
              id="access-code"
              type="password"
              autoComplete="new-password"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)}
              onBlur={() => accessCode !== "" && touch("accessCode")}
              aria-invalid={show("accessCode", codeError) !== null}
              aria-describedby="code-help code-error"
            />
            <p id="code-help" className="field__help">
              Al menos {MIN_ACCESS_CODE} caracteres. Mejor, genera uno.
            </p>
            <FieldError id="code-error" message={show("accessCode", accessCode === "" ? "Escribe el código o genera uno." : codeError)} />
          </div>
          {generated !== null && (
            <div className="generated" role="status">
              <p className="field__label">Apunta este código: no se vuelve a enseñar</p>
              <div className="generated__row">
                <p className="code">{generated}</p>
                <button
                  type="button"
                  className="button button--small"
                  onClick={() => void navigator.clipboard?.writeText(generated).then(() => toast("success", "Código copiado."))}
                >
                  <Icon name="copy" size={16} />
                  Copiar
                </button>
              </div>
            </div>
          )}
          <div className="form__actions">
            <button
              type="button"
              className="button"
              disabled={busy !== null}
              aria-busy={busy === "generate"}
              onClick={() => void save("generate", { generateAccessCode: true }, "Código nuevo generado. Todos los equipos tienen que volver a entrar.")}
            >
              <Icon name="key" size={16} />
              Generar un código seguro
            </button>
            <button type="submit" className="button button--primary" disabled={busy !== null} aria-busy={busy === "security"}>
              Guardar código
            </button>
          </div>
        </form>
      </Section>

      {desktop !== null && <StartupSection desktop={desktop} />}
    </div>
  );
};
