import { useState, type FormEvent } from "react";
import { api, ApiFailure } from "../api.js";
import { BrandMark } from "./Icon.js";
import { Notice } from "./Notice.js";

/** En modo red, desde otro equipo de la oficina: el código de acceso. */
export const LoginScreen = ({ onDone }: { onDone: () => void }) => {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(code);
      onDone();
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : "No se ha podido entrar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="center-page">
      <form className="login" onSubmit={(e) => void submit(e)}>
        <BrandMark size={40} />
        <h1 className="login__title">pseudoanon</h1>
        <p className="muted">Este equipo está en la red de la oficina. Escribe el código de acceso que se puso en Ajustes.</p>
        <label className="field">
          <span className="field__label">Código de acceso</span>
          <input
            type="password"
            autoComplete="current-password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            minLength={10}
            autoFocus
          />
        </label>
        {error !== null && <Notice tone="error">{error}</Notice>}
        <button type="submit" className="button button--primary" disabled={busy || code.length < 10}>
          {busy ? "Comprobando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
};
