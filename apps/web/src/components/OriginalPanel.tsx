import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { selectionMark, suggestManualKind } from "../lib/text.js";
import type { ManualKind, ManualMark, Mark, Preview } from "../types.js";
import { Icon } from "./Icon.js";
import { MarkedDocument } from "./MarkedDocument.js";
import { Notice } from "./Notice.js";

type Props = {
  view: "edit" | "review";
  draft: string;
  fileName: string | null;
  onDraftChange: (text: string) => void;
  onUpload: (file: File) => void;
  uploadBusy: boolean;
  uploadError: string | null;
  preview: Preview | null;
  busy: boolean;
  error: string | null;
  manual: ManualMark[];
  ignored: string[];
  onSubmit: () => void;
  onEdit: () => void;
  onToggleMark: (mark: Mark) => void;
  onAddManual: (value: string, kind: ManualKind) => void;
  /** Tapa y guarda en el registro de clientes, para que se tape siempre. */
  onSaveToRegistry: (value: string, kind: ManualKind) => void;
  registryBusy: boolean;
  registryMessage: { tone: "success" | "error"; text: string } | null;
  onRemoveManual: (value: string) => void;
  onRestoreIgnored: (value: string) => void;
  /** Qué tiene que hacer la IA: se escribe aquí, en las dos vistas. */
  instruction: string;
  onInstructionChange: (value: string) => void;
};

const KINDS: { value: ManualKind; label: string }[] = [
  { value: "person", label: "Persona" },
  { value: "organization", label: "Empresa" },
  { value: "address", label: "Dirección" },
  { value: "other", label: "Otro dato" },
];

const SUGGESTIONS = [
  "Resume el documento en cinco puntos.",
  "Redacta una respuesta formal para el cliente.",
  "Revisa el documento y señala errores o cláusulas dudosas.",
  "Saca las fechas y los plazos importantes.",
];

/** La instrucción para la IA, con las habituales a un clic. Va junto al documento para que se vea. */
const InstructionField = (props: { value: string; onChange: (value: string) => void }) => (
  <>
    <label className="field">
      <span className="field__label">Qué quieres que haga la IA</span>
      <textarea
        className="field__textarea field__textarea--short"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder="Resume, redacta, revisa…"
        rows={3}
        maxLength={4000}
      />
    </label>
    <div className="suggestions" role="group" aria-label="Instrucciones habituales">
      {SUGGESTIONS.map((s) => (
        <button key={s} type="button" className="chip" onClick={() => props.onChange(s)}>
          {s}
        </button>
      ))}
    </div>
  </>
);

export const OriginalPanel = (props: Props) => {
  const { view, draft, preview } = props;
  const fileInput = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<string | undefined>(undefined);
  const [kind, setKind] = useState<ManualKind>("person");
  const [typed, setTyped] = useState("");

  const captureSelection = () => {
    const sel = window.getSelection();
    const node = textRef.current;
    if (sel === null || node === null || sel.rangeCount === 0 || !node.contains(sel.anchorNode) || !node.contains(sel.focusNode)) {
      setSelection(undefined);
      return;
    }
    const value = selectionMark(sel.toString());
    setSelection(value);
    // Se propone el tipo: «Empresa» si lo parece; si no, «Persona». Se puede cambiar.
    if (value !== undefined) setKind(suggestManualKind(value));
  };

  const addSelection = () => {
    if (selection === undefined) return;
    props.onAddManual(selection, kind);
    setSelection(undefined);
    window.getSelection()?.removeAllRanges();
  };

  const saveSelection = () => {
    if (selection === undefined) return;
    props.onSaveToRegistry(selection, kind);
    setSelection(undefined);
    window.getSelection()?.removeAllRanges();
  };

  const saveTyped = () => {
    const value = selectionMark(typed);
    if (value === undefined) return;
    props.onSaveToRegistry(value, kind);
    setTyped("");
  };

  const addTyped = (event: FormEvent) => {
    event.preventDefault();
    const value = selectionMark(typed);
    if (value === undefined) return;
    props.onAddManual(value, kind);
    setTyped("");
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file !== undefined) props.onUpload(file);
  };

  return (
    <section className="panel" aria-labelledby="panel-original">
      <header className="panel__head">
        <h2 id="panel-original" className="panel__title">
          <span className="panel__step" aria-hidden="true">1</span> Original
        </h2>
        <div className="panel__actions">
          {view === "review" ? (
            <button type="button" className="button button--small" onClick={props.onEdit}>
              Editar texto
            </button>
          ) : (
            <button
              type="button"
              className="button button--small"
              onClick={() => fileInput.current?.click()}
              disabled={props.uploadBusy}
              aria-busy={props.uploadBusy}
            >
              <Icon name="upload" size={16} />
              {props.uploadBusy ? "Leyendo…" : "Subir documento"}
            </button>
          )}
        </div>
      </header>

      {view === "edit" ? (
        <div className="panel__body" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
          <label className="field">
            <span className="field__label">Pega el texto o sube un documento</span>
            <textarea
              className="field__textarea"
              value={draft}
              onChange={(e) => props.onDraftChange(e.target.value)}
              placeholder="Por ejemplo: el cuerpo de un contrato, una nómina o un informe."
              rows={14}
              spellCheck={false}
            />
          </label>
          <div className="row">
            <input
              ref={fileInput}
              type="file"
              accept=".txt,.pdf,.docx,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="visually-hidden"
              id="upload"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file !== undefined) props.onUpload(file);
                e.target.value = "";
              }}
            />
            {props.fileName !== null ? (
              <span className="file-chip">
                <Icon name="file" size={16} />
                {props.fileName}
              </span>
            ) : (
              <span className="muted small">Admite .txt, .pdf y .docx. También puedes arrastrarlo aquí.</span>
            )}
          </div>
          <InstructionField value={props.instruction} onChange={props.onInstructionChange} />
          <div className="row">
            <span className="spacer" />
            <button type="button" className="button button--primary" onClick={props.onSubmit} disabled={draft.trim() === "" || props.busy}>
              {props.busy ? "Buscando datos…" : "Ver lo que sale"}
            </button>
          </div>
          <p className="hint">
            <Icon name="lock" size={14} />
            El documento se lee en este equipo. Nada sale hasta que pulses «Enviar a la IA».
          </p>
          {props.uploadError !== null && <Notice tone="error">{props.uploadError}</Notice>}
          {props.error !== null && (
            <Notice tone="error" title="No se ha podido preparar la vista previa">
              {props.error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="panel__body">
          <p className="muted small">
            Cada color es un tipo de dato. Pasa por encima o pulsa un dato para ver cómo se encontró; selecciona una palabra para taparla.
          </p>
          <MarkedDocument
            text={draft}
            marks={preview?.marks ?? []}
            busy={props.busy}
            onUnmark={props.onToggleMark}
            onSelection={captureSelection}
            textRef={textRef}
          />

          <div className="marker" role="group" aria-label="Tapar a mano">
            <label className="field field--inline">
              <span className="field__label">Tipo</span>
              <select value={kind} onChange={(e) => setKind(e.target.value as ManualKind)}>
                {KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            {selection !== undefined ? (
              <>
                <button type="button" className="button" onClick={addSelection}>
                  Tapar «{selection.length > 40 ? `${selection.slice(0, 40)}…` : selection}»
                </button>
                <button type="button" className="button button--quiet" onClick={saveSelection} disabled={props.registryBusy}>
                  Guardar en el registro
                </button>
              </>
            ) : (
              <form className="marker__form" onSubmit={addTyped}>
                <label className="field field--inline field--grow">
                  <span className="field__label">Tapar también</span>
                  <input
                    value={typed}
                    onChange={(e) => {
                      setTyped(e.target.value);
                      if (e.target.value.trim() !== "") setKind(suggestManualKind(e.target.value));
                    }}
                    placeholder="Una palabra o un nombre"
                    maxLength={200}
                  />
                </label>
                <button type="submit" className="button" disabled={selectionMark(typed) === undefined}>
                  Tapar
                </button>
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={saveTyped}
                  disabled={selectionMark(typed) === undefined || props.registryBusy}
                  title="Lo tapa ahora y lo guarda en el registro de clientes, para que se tape siempre"
                >
                  Guardar en el registro
                </button>
              </form>
            )}
          </div>
          {props.registryMessage !== null && <Notice tone={props.registryMessage.tone}>{props.registryMessage.text}</Notice>}

          {(props.manual.length > 0 || props.ignored.length > 0) && (
            <div className="chips">
              {props.manual.length > 0 && (
                <div className="chips__group">
                  <span className="small muted">Tapado a mano:</span>
                  {props.manual.map((m) => (
                    <button key={m.value} type="button" className="chip" onClick={() => props.onRemoveManual(m.value)} aria-label={`Quitar la marca de ${m.value}`}>
                      {m.value} <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              )}
              {props.ignored.length > 0 && (
                <div className="chips__group">
                  <span className="small muted">Dejado a la vista:</span>
                  {props.ignored.map((v) => (
                    <button key={v} type="button" className="chip chip--dashed" onClick={() => props.onRestoreIgnored(v)} aria-label={`Volver a tapar ${v}`}>
                      {v} <span aria-hidden="true">↺</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <InstructionField value={props.instruction} onChange={props.onInstructionChange} />
          {props.error !== null && (
            <Notice tone="error" title="No se ha podido preparar la vista previa">
              {props.error}
            </Notice>
          )}
        </div>
      )}
    </section>
  );
};
