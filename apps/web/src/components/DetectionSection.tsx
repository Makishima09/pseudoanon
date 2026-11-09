import { detectionRows, methodLabel, methodSummary, PIPELINE, PIPELINE_NOTE } from "../lib/detection.js";
import { categoryLabel } from "../lib/text.js";
import type { Mark } from "../types.js";
import { Icon } from "./Icon.js";

/*
 * «Cómo se ha detectado»: una fila por dato tapado con su valor (solo se ve
 * aquí, en este equipo), su tipo, su marcador, el método y el motivo, más el
 * recuento por método y el orden del proceso.
 */
export const DetectionSection = ({ marks }: { marks: readonly Mark[] }) => {
  const rows = detectionRows(marks);
  const summary = methodSummary(marks);
  return (
    <section className="panel" aria-labelledby="detection-title">
      <header className="panel__head">
        <h2 id="detection-title" className="panel__title">
          <Icon name="info" size={18} />
          Cómo se ha detectado
        </h2>
        {summary.length > 0 && (
          <ul className="panel__actions method-summary" aria-label="Datos por método">
            {summary.map((s) => (
              <li key={s.method} className={`method method--${s.method}`}>
                {s.text}
              </li>
            ))}
          </ul>
        )}
      </header>
      <div className="panel__body">
        <p className="field__help">{PIPELINE_NOTE}</p>
        {rows.length === 0 ? (
          <p className="muted">No hay datos tapados en este texto.</p>
        ) : (
          <div className="table-scroll table-scroll--flat" tabIndex={0} aria-label="Datos tapados y cómo se encontraron">
            <table className="table table--sticky table--compact">
              <thead>
                <tr>
                  <th scope="col">Dato (solo en este equipo)</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Marcador</th>
                  <th scope="col">Método</th>
                  <th scope="col">Motivo</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.placeholder}>
                    <td data-label="Dato" className="table__primary">
                      {r.value}
                      {r.count > 1 && <span className="count count--inline">×{r.count}</span>}
                    </td>
                    <td data-label="Tipo">
                      <span className={`pill cat-${r.category}`}>{categoryLabel(r.category, 1)}</span>
                    </td>
                    <td data-label="Marcador" className="mono">
                      {r.placeholder}
                    </td>
                    <td data-label="Método">
                      <span className={`method method--${r.method}`}>{methodLabel(r.method)}</span>
                    </td>
                    <td data-label="Motivo">{r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};

/** El proceso en cuatro pasos, discreto, junto a los pasos del flujo. */
export const Pipeline = () => (
  <ol className="pipeline" aria-label="Cómo se buscan los datos">
    {PIPELINE.map((p, i) => (
      <li key={p.title}>
        <span className="pipeline__n" aria-hidden="true">
          {i + 1}
        </span>
        <strong>{p.title}</strong> <span className="muted">{p.text}</span>
      </li>
    ))}
  </ol>
);
