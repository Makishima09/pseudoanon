import { useState } from "react";
import { categoryLabel, segmentByMarks } from "../lib/text.js";
import type { SendResult } from "../types.js";
import { Icon } from "./Icon.js";
import { Notice } from "./Notice.js";

type Props = {
  instruction: string;
  onInstructionChange: (value: string) => void;
  /** Hay una vista previa al día: lo que se enviaría es lo que se ve. */
  ready: boolean;
  reviewing: boolean;
  hasApiKey: boolean;
  goToSettings: () => void;
  busy: boolean;
  error: string | null;
  result: SendResult | null;
  onSend: () => void;
};

const SUGGESTIONS = [
  "Resume el documento en cinco puntos.",
  "Redacta una respuesta formal para el cliente.",
  "Revisa el documento y señala errores o cláusulas dudosas.",
  "Saca las fechas y los plazos importantes.",
];

export const ResponsePanel = (props: Props) => {
  const [copied, setCopied] = useState(false);
  const canSend = props.ready && props.hasApiKey && props.instruction.trim() !== "" && !props.busy;

  const copy = async () => {
    if (props.result === null) return;
    try {
      await navigator.clipboard.writeText(props.result.answer);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="panel panel--wide" aria-labelledby="panel-response">
      <header className="panel__head">
        <h2 id="panel-response" className="panel__title">
          <span className="panel__step" aria-hidden="true">3</span> Respuesta
        </h2>
        {props.result !== null && (
          <div className="panel__actions">
            <button type="button" className="button button--small" onClick={() => void copy()}>
              <Icon name={copied ? "check" : "copy"} size={16} />
              {copied ? "Copiada" : "Copiar respuesta"}
            </button>
          </div>
        )}
      </header>
      <div className="panel__body">
        <label className="field">
          <span className="field__label">Qué quieres que haga la IA</span>
          <textarea
            className="field__textarea field__textarea--short"
            value={props.instruction}
            onChange={(e) => props.onInstructionChange(e.target.value)}
            placeholder="Resume, redacta, revisa…"
            rows={3}
            maxLength={4000}
          />
        </label>
        <div className="suggestions" role="group" aria-label="Instrucciones habituales">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="chip" onClick={() => props.onInstructionChange(s)}>
              {s}
            </button>
          ))}
        </div>

        {!props.hasApiKey && (
          <Notice tone="info" title="Falta la clave de Anthropic">
            Puedes ver lo que sale sin ella. Para enviar, ponla en{" "}
            <button type="button" className="link" onClick={props.goToSettings}>
              Ajustes
            </button>
            .
          </Notice>
        )}

        <div className="row">
          <button type="button" className="button button--primary" onClick={props.onSend} disabled={!canSend} aria-describedby="send-hint" aria-busy={props.busy}>
            <Icon name="arrowRight" size={16} />
            {props.busy ? "Esperando a la IA…" : "Enviar a la IA"}
          </button>
          <span id="send-hint" className="small muted">
            {!props.reviewing
              ? "Primero, «Ver lo que sale»."
              : !props.ready
                ? "Actualizando lo que sale…"
                : "Sale exactamente el texto de la parte 2."}
          </span>
        </div>

        {props.error !== null && (
          <Notice tone="error" title="No ha salido bien">
            {props.error}
          </Notice>
        )}

        {props.result !== null && (
          <div className="answer" aria-live="polite">
            <div className="answer__head">
              <p className="small muted">
                Respuesta de {props.result.model}, con los datos de vuelta en su sitio
                {props.result.restoredMarks.length > 0 ? ` (${props.result.restoredMarks.length} restaurados, resaltados)` : ""}.
              </p>
            </div>
            {props.result.unresolved.length > 0 && (
              <Notice tone="warning" title="La IA ha escrito marcadores que no son de este documento">
                Se dejan tal cual: {props.result.unresolved.join(", ")}.
              </Notice>
            )}
            {props.result.stopReason === "max_tokens" && (
              <Notice tone="warning">La respuesta se ha cortado por larga.</Notice>
            )}
            <div className="doc doc--answer">
              {segmentByMarks(props.result.answer, props.result.restoredMarks).map((seg, i) =>
                seg.mark === undefined ? (
                  <span key={i}>{seg.text}</span>
                ) : (
                  <mark key={i} className={`hl hl--restored cat-${seg.mark.category}`} title={`Restaurado: ${categoryLabel(seg.mark.category, 1)}`}>
                    {seg.text}
                  </mark>
                ),
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
