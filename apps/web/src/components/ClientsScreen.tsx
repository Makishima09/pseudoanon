import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiFailure } from "../api.js";
import type { Client } from "../types.js";
import { Notice } from "./Notice.js";

/** Un CSV de Excel puede venir en UTF-8 o en Windows-1252. */
const readCsv = async (file: File): Promise<string> => {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
};

const normal = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const ClientsScreen = ({ onAuthError }: { onAuthError: (e: unknown) => void }) => {
  const [clients, setClients] = useState<Client[] | null>(null);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setClients((await api.request<{ clients: Client[] }>("GET", "/api/clients")).clients);
    } catch (e) {
      onAuthError(e);
      setMessage({ tone: "error", text: e instanceof ApiFailure ? e.message : "No se ha podido cargar el registro." });
    }
  }, [onAuthError]);

  useEffect(() => {
    void load();
  }, [load]);

  const importFile = async (file: File) => {
    setBusy(true);
    setMessage(null);
    try {
      const csv = await readCsv(file);
      const r = await api.request<{ added: number; duplicated: number; skipped: number; total: number }>("POST", "/api/clients/import", { csv });
      const parts = [`${r.added} ${r.added === 1 ? "cliente añadido" : "clientes añadidos"}`];
      if (r.duplicated > 0) parts.push(`${r.duplicated} ya estaban`);
      if (r.skipped > 0) parts.push(`${r.skipped} ${r.skipped === 1 ? "fila sin nombre ni NIF" : "filas sin nombre ni NIF"}`);
      setMessage({ tone: "success", text: `${parts.join(", ")}. Total en el registro: ${r.total}.` });
      await load();
    } catch (e) {
      onAuthError(e);
      setMessage({ tone: "error", text: e instanceof ApiFailure ? e.message : "No se ha podido importar el CSV." });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (client: Client) => {
    try {
      await api.request("DELETE", `/api/clients/${encodeURIComponent(client.id)}`);
      setMessage({ tone: "success", text: `«${client.name || client.taxId}» ya no está en el registro.` });
      await load();
    } catch (e) {
      onAuthError(e);
      setMessage({ tone: "error", text: e instanceof ApiFailure ? e.message : "No se ha podido borrar." });
    }
  };

  const removeAll = async () => {
    if (!window.confirm("¿Borrar todos los clientes del registro? Dejarán de taparse por su nombre, aunque los DNI, NIF, IBAN y teléfonos válidos se siguen tapando siempre.")) return;
    try {
      await api.request("DELETE", "/api/clients");
      setMessage({ tone: "success", text: "El registro está vacío." });
      await load();
    } catch (e) {
      onAuthError(e);
      setMessage({ tone: "error", text: e instanceof ApiFailure ? e.message : "No se ha podido borrar." });
    }
  };

  const visible = useMemo(() => {
    const q = normal(query.trim());
    if (clients === null || q === "") return clients ?? [];
    return clients.filter((c) => normal([c.name, c.taxId, c.email, c.phone, ...c.aliases].join(" ")).includes(q));
  }, [clients, query]);

  return (
    <div className="page">
      <h1 className="page__title">Clientes</h1>
      <p className="page__lead">
        Lo que está aquí se tapa siempre, aunque el detector no lo reconozca: el nombre o la razón social, sus alias, el NIF, el
        correo y el teléfono. Se guarda solo en este equipo.
      </p>

      <section className="card" aria-labelledby="import-title">
        <h2 id="import-title" className="card__title">Importar un CSV</h2>
        <p className="small muted">
          La primera fila son los nombres de las columnas: <strong>nombre</strong> (o razón social), y si los hay <strong>NIF</strong>,{" "}
          <strong>correo</strong>, <strong>teléfono</strong> y <strong>alias</strong> (varios, separados por «|»). Vale con comas o con
          punto y coma, como lo guarda Excel.
        </p>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          className="visually-hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file !== undefined) void importFile(file);
            e.target.value = "";
          }}
        />
        <button type="button" className="button button--primary" onClick={() => fileInput.current?.click()} disabled={busy}>
          {busy ? "Importando…" : "Elegir CSV"}
        </button>
      </section>

      {message !== null && <Notice tone={message.tone}>{message.text}</Notice>}

      <section className="card" aria-labelledby="list-title">
        <div className="card__head">
          <h2 id="list-title" className="card__title">
            En el registro{clients !== null ? ` (${clients.length})` : ""}
          </h2>
          {clients !== null && clients.length > 0 && (
            <button type="button" className="button button--danger" onClick={() => void removeAll()}>
              Borrar todos
            </button>
          )}
        </div>
        {clients === null ? (
          <p className="muted">Cargando…</p>
        ) : clients.length === 0 ? (
          <p className="empty">Todavía no hay clientes. Importa un CSV para empezar.</p>
        ) : (
          <>
            <label className="field field--inline">
              <span className="field__label">Buscar</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Nombre</th>
                    <th scope="col">NIF/CIF</th>
                    <th scope="col">Correo</th>
                    <th scope="col">Teléfono</th>
                    <th scope="col">Alias</th>
                    <th scope="col">
                      <span className="visually-hidden">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.slice(0, 500).map((c) => (
                    <tr key={c.id}>
                      <td data-label="Nombre">{c.name || "—"}</td>
                      <td data-label="NIF/CIF">{c.taxId || "—"}</td>
                      <td data-label="Correo">{c.email || "—"}</td>
                      <td data-label="Teléfono">{c.phone || "—"}</td>
                      <td data-label="Alias">{c.aliases.join(", ") || "—"}</td>
                      <td>
                        <button type="button" className="button button--quiet" onClick={() => void remove(c)} aria-label={`Borrar ${c.name || c.taxId}`}>
                          Borrar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {visible.length > 500 && <p className="small muted">Se muestran los 500 primeros; usa la búsqueda.</p>}
          </>
        )}
      </section>
    </div>
  );
};
