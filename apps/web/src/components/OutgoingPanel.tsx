import { useEffect, useMemo, useState } from "react";
import { categoryLabel, countsSummary, placeholderSegments } from "../lib/text.js";
import type { Preview } from "../types.js";
import { Icon } from "./Icon.js";

/*
 * Lo que sale a la IA, exactamente. El único movimiento de la aplicación está
 * aquí: al pulsar «Ver lo que sale», cada dato se convierte en su marcador.
 * Con «reducir movimiento» activado en el sistema, se ve directamente el
 * resultado.
 */

const MORPH_MS = 1800;
const prefersReducedMotion = () =>
  typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const OutgoingPanel = ({ preview, busy, morph }: { preview: Preview | null; busy: boolean; morph: number }) => {
  const [morphing, setMorphing] = useState(false);

  useEffect(() => {
    if (morph === 0 || prefersReducedMotion()) return;
    setMorphing(true);
    const timer = window.setTimeout(() => setMorphing(false), MORPH_MS);
    return () => window.clearTimeout(timer);
  }, [morph]);

  // De cada marcador, el dato que tapa: es lo que se ve un instante antes de convertirse.
  const originals = useMemo(() => new Map(preview?.marks.map((m) => [m.placeholder, m.value]) ?? []), [preview]);
  const summary = countsSummary(preview?.counts ?? {});
  const total = summary.reduce((n, s) => n + s.count, 0);
  let order = 0;

  return (
    <section className="panel panel--outgoing" aria-labelledby="panel-outgoing">
      <header className="panel__head">
        <h2 id="panel-outgoing" className="panel__title">
          <span className="panel__step" aria-hidden="true">2</span> Lo que sale a la IA
        </h2>
        {preview !== null && (
          <div className="panel__actions">
            <span className="badge badge--neutral">{total === 1 ? "1 dato tapado" : `${total.toLocaleString("es-ES")} datos tapados`}</span>
          </div>
        )}
      </header>
      <div className="panel__body">
        {preview === null ? (
          <div className="empty" aria-busy={busy}>
            <Icon name="eye" size={24} />
            <p className="empty__title">{busy ? "Buscando datos…" : "Todavía no hay vista previa"}</p>
            <p>Aquí verás el texto exacto que saldría, con los datos tapados. Todavía no ha salido nada.</p>
          </div>
        ) : (
          <>
            <div className="summary" aria-live="polite">
              {total === 0 && <p className="summary__total">No hay datos que tapar.</p>}
              {summary.length > 0 && (
                <ul className="summary__list">
                  {summary.map((s) => (
                    <li key={s.category} className={`pill cat-${s.category}`}>
                      <strong>{s.count}</strong> {s.label}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className={`doc doc--outgoing${busy ? " doc--stale" : ""}`} aria-busy={busy}>
              {placeholderSegments(preview.masked).map((seg, i) => {
                if (seg.category === undefined) return <span key={i}>{seg.text}</span>;
                const original = originals.get(seg.text);
                const label = categoryLabel(seg.category, 1);
                if (morphing && original !== undefined) {
                  const delay = 240 + Math.min(order++, 24) * 35;
                  return (
                    <span key={i} className={`ph cat-${seg.category} morph`} style={{ animationDelay: `${delay}ms` }} title={label}>
                      <span className="morph__from" aria-hidden="true" style={{ animationDelay: `${delay}ms` }}>
                        {original}
                      </span>
                      <span className="morph__to" style={{ animationDelay: `${delay}ms` }}>
                        {seg.text}
                      </span>
                    </span>
                  );
                }
                return (
                  <span key={i} className={`ph cat-${seg.category}`} title={label}>
                    {seg.text}
                  </span>
                );
              })}
            </div>
            {preview.maskedInstruction.trim() !== "" && (
              <div className="instruction-out">
                <p className="small muted">La instrucción, tal como sale:</p>
                <p className="doc doc--compact">
                  {placeholderSegments(preview.maskedInstruction).map((seg, i) =>
                    seg.category === undefined ? (
                      <span key={i}>{seg.text}</span>
                    ) : (
                      <span key={i} className={`ph cat-${seg.category}`}>
                        {seg.text}
                      </span>
                    ),
                  )}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
