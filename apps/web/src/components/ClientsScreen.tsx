import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiFailure } from "../api.js";
import { clientKind, filterClients, paginate, type ClientKindFilter } from "../lib/tables.js";
import type { Client } from "../types.js";
import { Icon } from "./Icon.js";
import { useToast } from "./Toast.js";
import { ConfirmDialog, EmptyState, Pagination, SearchBox, SkeletonRows } from "./ui.js";

/** Un CSV de Excel puede venir en UTF-8 o en Windows-1252. */
const readCsv = async (file: File): Promise<string> => {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
};

const PAGE_SIZE = 25;
const KIND_LABEL = { person: "Persona", organization: "Empresa", unknown: "Sin determinar" } as const;

type Pending = { type: "one"; client: Client } | { type: "all" } | null;

export const ClientsScreen = ({ onAuthError }: { onAuthError: (e: unknown) => void }) => {
  const toast = useToast();
  const [clients, setClients] = useState<Client[] | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<ClientKindFilter>("all");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setClients((await api.request<{ clients: Client[] }>("GET", "/api/clients")).clients);
    } catch (e) {
      onAuthError(e);
      toast("error", e instanceof ApiFailure ? e.message : "No se ha podido cargar el registro.");
    }
  }, [onAuthError, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const importFile = async (file: File) => {
    setBusy(true);
    try {
      const csv = await readCsv(file);
      const r = await api.request<{ added: number; duplicated: number; skipped: number; total: number }>("POST", "/api/clients/import", { csv });
      const parts = [`${r.added} ${r.added === 1 ? "cliente añadido" : "clientes añadidos"}`];
      if (r.duplicated > 0) parts.push(`${r.duplicated} ya estaban`);
      if (r.skipped > 0) parts.push(`${r.skipped} ${r.skipped === 1 ? "fila vacía" : "filas vacías"}`);
      toast("success", `${parts.join(", ")}. En el registro: ${r.total}.`);
      await load();
    } catch (e) {
      onAuthError(e);
      toast("error", e instanceof ApiFailure ? e.message : "No se ha podido importar el CSV.");
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (pending === null) return;
    setBusy(true);
    try {
      if (pending.type === "one") {
        await api.request("DELETE", `/api/clients/${encodeURIComponent(pending.client.id)}`);
        toast("success", `«${pending.client.name || pending.client.taxId}» ya no está en el registro.`);
      } else {
        await api.request("DELETE", "/api/clients");
        toast("success", "El registro de clientes está vacío.");
      }
      setPending(null);
      await load();
    } catch (e) {
      onAuthError(e);
      toast("error", e instanceof ApiFailure ? e.message : "No se ha podido borrar.");
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => (clients === null ? [] : filterClients(clients, query, kind)), [clients, query, kind]);
  const current = paginate(filtered, page, PAGE_SIZE);
  useEffect(() => setPage(1), [query, kind]);

  return (
    <div className="page">
      <section className="table-card" aria-labelledby="clients-title">
        <div className="table-card__head">
          <h2 id="clients-title" className="card__title">
            Registro de clientes
            {clients !== null && <span className="count">{clients.length.toLocaleString("es-ES")}</span>}
          </h2>
          <div className="panel__actions">
            {clients !== null && clients.length > 0 && (
              <button type="button" className="button button--danger" onClick={() => setPending({ type: "all" })}>
                Borrar todos
              </button>
            )}
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              className="visually-hidden"
              tabIndex={-1}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file !== undefined) void importFile(file);
                e.target.value = "";
              }}
            />
            <button type="button" className="button button--primary" onClick={() => fileInput.current?.click()} disabled={busy} aria-busy={busy}>
              <Icon name="upload" size={16} />
              Importar CSV
            </button>
          </div>
        </div>
        <div className="toolbar">
          <SearchBox value={query} onChange={setQuery} label="Buscar clientes" placeholder="Buscar por nombre, NIF, correo, teléfono o alias" />
          <label className="field field--inline">
            <span className="field__label">Tipo</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as ClientKindFilter)}>
              <option value="all">Todos</option>
              <option value="person">Personas</option>
              <option value="organization">Empresas</option>
              <option value="unknown">Sin determinar</option>
            </select>
          </label>
        </div>
        <details className="help">
          <summary>Cómo debe ser el CSV</summary>
          <p>
            La primera fila son los nombres de las columnas: <strong>nombre</strong> (o razón social) y, si los hay, <strong>NIF</strong>,{" "}
            <strong>correo</strong>, <strong>teléfono</strong> y <strong>alias</strong> (varios, separados por «|»). Vale con comas o con
            punto y coma, como lo guarda Excel.
          </p>
        </details>

        {clients !== null && clients.length === 0 ? (
          <div className="table-card__empty">
            <EmptyState icon="users" title="Todavía no hay clientes">
              Importa un CSV o guarda un nombre desde el área de trabajo: lo que esté aquí se tapa siempre.
            </EmptyState>
          </div>
        ) : clients !== null && filtered.length === 0 ? (
          <div className="table-card__empty">
            <EmptyState icon="search" title="Ningún cliente coincide">
              Prueba con otra búsqueda o con otro tipo.
            </EmptyState>
          </div>
        ) : (
          <div className="table-scroll" tabIndex={0} aria-label="Clientes">
            <table className="table table--sticky">
              <thead>
                <tr>
                  <th scope="col">Nombre</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">NIF/CIF</th>
                  <th scope="col">Correo</th>
                  <th scope="col">Teléfono</th>
                  <th scope="col">Alias</th>
                  <th scope="col" className="table__actions">
                    <span className="visually-hidden">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {clients === null ? (
                  <SkeletonRows rows={6} cols={7} />
                ) : (
                  current.items.map((c) => {
                    const k = clientKind(c);
                    return (
                      <tr key={c.id}>
                        <td data-label="Nombre" className="table__primary">
                          {c.name || "—"}
                        </td>
                        <td data-label="Tipo">
                          <span className={`badge badge--${k === "organization" ? "info" : k === "person" ? "neutral" : "muted"}`}>{KIND_LABEL[k]}</span>
                        </td>
                        <td data-label="NIF/CIF" className="mono">
                          {c.taxId || "—"}
                        </td>
                        <td data-label="Correo">{c.email || "—"}</td>
                        <td data-label="Teléfono" className="mono">
                          {c.phone || "—"}
                        </td>
                        <td data-label="Alias">{c.aliases.join(", ") || "—"}</td>
                        <td className="table__actions">
                          <button
                            type="button"
                            className="icon-button icon-button--small icon-button--danger"
                            onClick={() => setPending({ type: "one", client: c })}
                            aria-label={`Borrar ${c.name || c.taxId}`}
                            title="Borrar"
                          >
                            <Icon name="trash" size={16} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
        {clients !== null && filtered.length > 0 && <Pagination page={current} onPage={setPage} noun={["cliente", "clientes"]} />}
      </section>

      <ConfirmDialog
        open={pending !== null}
        title={pending?.type === "all" ? "¿Borrar todos los clientes?" : "¿Borrar este cliente?"}
        confirmLabel={pending?.type === "all" ? "Borrar todos" : "Borrar"}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPending(null)}
        busy={busy}
      >
        {pending?.type === "one" ? (
          <p>
            «{pending.client.name || pending.client.taxId}» dejará de taparse por su nombre. Los DNI, NIF, IBAN y teléfonos válidos se siguen
            tapando siempre.
          </p>
        ) : (
          <p>Dejarán de taparse por su nombre. Los DNI, NIF, IBAN y teléfonos válidos se siguen tapando siempre. No se puede deshacer.</p>
        )}
      </ConfirmDialog>
    </div>
  );
};
