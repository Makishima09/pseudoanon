import { useState } from "react";
import { answerBlocks, answerHtml, answerPlainText, type AnswerPiece, type CellAlign } from "../lib/answer.js";
import { categoryLabel, segmentByMarks } from "../lib/text.js";
import { sendHint } from "../lib/workspace.js";
import type { RestoredMark, SendResult } from "../types.js";
import { Icon } from "./Icon.js";
import { Notice } from "./Notice.js";

type Props = {
  /** La instrucción se escribe en la parte 1; aquí solo decide si se puede enviar. */
  instruction: string;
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

/** Copia con formato (HTML, para Outlook o Gmail) y en texto; si el navegador no lo deja, solo el texto. */
const writeClipboard = async (html: string, plain: string) => {
  if (typeof ClipboardItem !== "undefined" && typeof navigator.clipboard.write === "function") {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        }),
      ]);
      return;
    } catch {
      // Sigue con solo el texto.
    }
  }
  await navigator.clipboard.writeText(plain);
};

/** Los trozos de una línea o una celda: negrita y datos restaurados resaltados. */
const Pieces = ({ pieces }: { pieces: AnswerPiece<RestoredMark>[] }) => (
  <>
    {pieces.map((piece, i) => {
      if (piece.mark === undefined) return piece.bold ? <strong key={i}>{piece.text}</strong> : <span key={i}>{piece.text}</span>;
      const restored = (
        <mark key={i} className={`hl hl--restored cat-${piece.mark.category}`} title={`Restaurado: ${categoryLabel(piece.mark.category, 1)}`}>
          {piece.text}
        </mark>
      );
      return piece.bold ? <strong key={i}>{restored}</strong> : restored;
    })}
  </>
);

const alignClass = (align: CellAlign | undefined) => (align === "right" ? "align-right" : align === "center" ? "align-center" : undefined);

export const ResponsePanel = (props: Props) => {
  const [copied, setCopied] = useState(false);
  const canSend = props.ready && props.hasApiKey && props.instruction.trim() !== "" && !props.busy;
  // La respuesta llega en Markdown: se pinta y se copia sin sus símbolos.
  const blocks = props.result === null ? [] : answerBlocks(segmentByMarks(props.result.answer, props.result.restoredMarks));

  const copy = async () => {
    if (props.result === null) return;
    try {
      await writeClipboard(answerHtml(blocks), answerPlainText(blocks));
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
            {sendHint({ instruction: props.instruction, reviewing: props.reviewing, ready: props.ready })}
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
              {blocks.map((block, b) =>
                block.kind === "rule" ? (
                  <hr key={b} className="answer-rule" />
                ) : block.kind === "text" ? (
                  <div key={b}>
                    <Pieces pieces={block.pieces} />
                  </div>
                ) : (
                  <table key={b} className="answer-table">
                    <thead>
                      <tr>
                        {block.head.map((cell, c) => (
                          <th key={c} scope="col" className={alignClass(block.align[c])}>
                            <Pieces pieces={cell} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {block.rows.map((row, r) => (
                        <tr key={r}>
                          {row.map((cell, c) => (
                            <td key={c} className={alignClass(block.align[c])}>
                              <Pieces pieces={cell} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ),
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
