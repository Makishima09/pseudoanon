import { useEffect, useState } from "react";
import { api, ApiFailure } from "../api.js";
import { countsSummary } from "../lib/text.js";
import type { LogEntry } from "../types.js";
import { Notice } from "./Notice.js";

const STATUS: Record<LogEntry["status"], { label: string; tone: string }> = {
  pending: { label: "Enviado, sin resultado apuntado", tone: "warn" },
  sent: { label: "Enviado", tone: "ok" },
  error: { label: "Enviado, con error", tone: "warn" },
  blocked: { label: "Bloqueado: no salió nada", tone: "blocked" },
};

const REASONS: Record<string, string> = {
  protection_failed: "no se pudo comprobar que todo estuviera tapado",
  preview_mismatch: "el texto había cambiado desde la vista previa",
  not_configured: "faltaba la clave de Anthropic",
  invalid_request: "petición no válida",
  model_failed: "error de Anthropic",
  restore_failed: "la respuesta llegó, pero no se pudieron devolver los datos",
  log_failed: "no se pudo apuntar antes de enviar",
};

const when = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });

export const LogScreen = ({ onAuthError }: { onAuthError: (e: unknown) => void }) => {
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .request<{ entries: LogEntry[] }>("GET", "/api/log")
      .then((r) => setEntries(r.entries))
      .catch((e: unknown) => {
        onAuthError(e);
        setError(e instanceof ApiFailure ? e.message : "No se ha podido cargar el registro.");
      });
  }, [onAuthError]);

  return (
    <div className="page">
      <h1 className="page__title">Registro de envíos</h1>
      <p className="page__lead">
        Qué salió hacia la IA, cuándo y con qué modelo, tal como salió: con los datos tapados. Se apunta antes de enviar (si no
        se puede apuntar, no se envía) y luego se completa con el resultado. El original no se guarda nunca.
      </p>
      {error !== null && <Notice tone="error">{error}</Notice>}
      {entries === null && error === null && <p className="muted">Cargando…</p>}
      {entries !== null && entries.length === 0 && <p className="empty">Todavía no se ha enviado nada.</p>}
      {entries !== null && entries.length > 0 && (
        <ol className="log">
          {entries.map((e) => (
            <li key={e.id} className="card log__item">
              <div className="log__head">
                <span className={`badge badge--${STATUS[e.status].tone}`}>{STATUS[e.status].label}</span>
                <time dateTime={e.at}>{when(e.at)}</time>
                {e.model !== undefined && <span className="small muted">{e.model}</span>}
              </div>
              {e.reason !== undefined && e.status !== "sent" && (
                <p className="small muted">
                  Motivo: {REASONS[e.reason] ?? e.reason}
                  {e.httpStatus !== undefined ? ` (código ${e.httpStatus})` : ""}.
                </p>
              )}
              {e.counts !== undefined && (
                <p className="small">
                  {countsSummary(e.counts)
                    .map((s) => `${s.count} ${s.label}`)
                    .join(" · ") || "Sin datos tapados."}
                </p>
              )}
              {e.prompt !== undefined && e.prompt !== "" && (
                <details>
                  <summary>Ver lo que salió</summary>
                  <pre className="doc doc--compact">{e.prompt}</pre>
                </details>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};
