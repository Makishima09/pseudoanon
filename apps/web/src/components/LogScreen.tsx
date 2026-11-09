import { useEffect, useMemo, useState } from "react";
import { api, ApiFailure } from "../api.js";
import { filterLog, maskedTotal, paginate, type LogStatusFilter } from "../lib/tables.js";
import { countsSummary, placeholderSegments } from "../lib/text.js";
import type { LogEntry } from "../types.js";
import { useToast } from "./Toast.js";
import { Drawer, EmptyState, Pagination, SearchBox, SkeletonRows } from "./ui.js";

const STATUS: Record<LogEntry["status"], { label: string; tone: string }> = {
  sent: { label: "Enviado", tone: "ok" },
  pending: { label: "Sin resultado apuntado", tone: "warn" },
  error: { label: "Error de la IA", tone: "warn" },
  blocked: { label: "Bloqueado", tone: "blocked" },
};

const REASONS: Record<string, string> = {
  protection_failed: "No se pudo comprobar que todo estuviera tapado; no salió nada.",
  preview_mismatch: "El texto había cambiado desde la vista previa; no salió nada.",
  not_configured: "Faltaba la clave de Anthropic; no salió nada.",
  invalid_request: "La petición no era válida; no salió nada.",
  model_failed: "Salió tapado, pero Anthropic devolvió un error.",
  restore_failed: "La respuesta llegó, pero no se pudieron devolver los datos.",
  log_failed: "No se pudo apuntar antes de enviar; no salió nada.",
};

const PAGE_SIZE = 20;
const dateTime = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });

export const LogScreen = ({ onAuthError }: { onAuthError: (e: unknown) => void }) => {
  const toast = useToast();
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<LogStatusFilter>("all");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<LogEntry | null>(null);

  useEffect(() => {
    api
      .request<{ entries: LogEntry[] }>("GET", "/api/log")
      .then((r) => setEntries(r.entries))
      .catch((e: unknown) => {
        onAuthError(e);
        toast("error", e instanceof ApiFailure ? e.message : "No se ha podido cargar el historial.");
        setEntries([]);
      });
  }, [onAuthError, toast]);

  const filtered = useMemo(() => (entries === null ? [] : filterLog(entries, query, status)), [entries, query, status]);
  const current = paginate(filtered, page, PAGE_SIZE);
  useEffect(() => setPage(1), [query, status]);

  return (
    <div className="page">
      <section className="table-card" aria-labelledby="log-title">
        <div className="table-card__head">
          <h2 id="log-title" className="card__title">
            Envíos
            {entries !== null && <span className="count">{entries.length.toLocaleString("es-ES")}</span>}
          </h2>
          <p className="small muted">Se apunta antes de salir y se completa con el resultado. El original no se guarda nunca.</p>
        </div>
        <div className="toolbar">
          <SearchBox value={query} onChange={setQuery} label="Buscar en el historial" placeholder="Buscar por modelo o en el texto tapado" />
          <label className="field field--inline">
            <span className="field__label">Resultado</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as LogStatusFilter)}>
              <option value="all">Todos</option>
              <option value="sent">Enviado</option>
              <option value="error">Error de la IA</option>
              <option value="pending">Sin resultado apuntado</option>
              <option value="blocked">Bloqueado</option>
            </select>
          </label>
        </div>

        {entries !== null && entries.length === 0 ? (
          <div className="table-card__empty">
            <EmptyState icon="inbox" title="Todavía no se ha enviado nada">
              Cada envío a la IA quedará apuntado aquí, con los datos tapados.
            </EmptyState>
          </div>
        ) : entries !== null && filtered.length === 0 ? (
          <div className="table-card__empty">
            <EmptyState icon="search" title="Ningún envío coincide">
              Prueba con otra búsqueda o con otro resultado.
            </EmptyState>
          </div>
        ) : (
          <div className="table-scroll" tabIndex={0} aria-label="Historial de envíos">
            <table className="table table--sticky">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Modelo</th>
                  <th scope="col" className="table__num">
                    Datos tapados
                  </th>
                  <th scope="col">Resultado</th>
                  <th scope="col" className="table__actions">
                    <span className="visually-hidden">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries === null ? (
                  <SkeletonRows rows={5} cols={5} />
                ) : (
                  current.items.map((e) => (
                    <tr key={e.id}>
                      <td data-label="Fecha" className="table__primary">
                        <time dateTime={e.at}>{dateTime(e.at)}</time>
                      </td>
                      <td data-label="Modelo" className="mono">
                        {e.model ?? "—"}
                      </td>
                      <td data-label="Datos tapados" className="table__num">
                        {e.status === "blocked" ? "—" : maskedTotal(e).toLocaleString("es-ES")}
                      </td>
                      <td data-label="Resultado">
                        <span className={`badge badge--${STATUS[e.status].tone}`}>{STATUS[e.status].label}</span>
                      </td>
                      <td className="table__actions">
                        <button type="button" className="button button--small" onClick={() => setOpen(e)}>
                          Ver detalle
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
        {entries !== null && filtered.length > 0 && <Pagination page={current} onPage={setPage} noun={["envío", "envíos"]} />}
      </section>

      <Drawer open={open !== null} title="Detalle del envío" onClose={() => setOpen(null)}>
        {open !== null && (
          <div className="detail">
            <dl className="detail__list">
              <div>
                <dt>Fecha</dt>
                <dd>{dateTime(open.at)}</dd>
              </div>
              <div>
                <dt>Modelo</dt>
                <dd className="mono">{open.model ?? "—"}</dd>
              </div>
              <div>
                <dt>Resultado</dt>
                <dd>
                  <span className={`badge badge--${STATUS[open.status].tone}`}>{STATUS[open.status].label}</span>
                </dd>
              </div>
              {open.reason !== undefined && (
                <div>
                  <dt>Motivo</dt>
                  <dd>
                    {REASONS[open.reason] ?? open.reason}
                    {open.httpStatus !== undefined ? ` (código ${open.httpStatus})` : ""}
                  </dd>
                </div>
              )}
            </dl>
            {open.counts !== undefined && countsSummary(open.counts).length > 0 && (
              <ul className="summary__list" aria-label="Datos tapados por tipo">
                {countsSummary(open.counts).map((s) => (
                  <li key={s.category} className={`pill cat-${s.category}`}>
                    <strong>{s.count}</strong> {s.label}
                  </li>
                ))}
              </ul>
            )}
            <div className="detail__text">
              <p className="field__label">Lo que salió, tal cual (con los datos tapados)</p>
              {open.prompt !== undefined && open.prompt !== "" ? (
                <pre className="doc doc--compact">
                  {placeholderSegments(open.prompt).map((seg, i) =>
                    seg.category === undefined ? (
                      <span key={i}>{seg.text}</span>
                    ) : (
                      <span key={i} className={`ph cat-${seg.category}`}>
                        {seg.text}
                      </span>
                    ),
                  )}
                </pre>
              ) : (
                <EmptyState icon="lock" title="No salió nada">
                  Este envío se bloqueó antes de salir: no hay texto que enseñar.
                </EmptyState>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
