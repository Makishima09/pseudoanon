import type { Kpis, StepState } from "../lib/workspace.js";
import { legendItems } from "../lib/workspace.js";
import { Icon, type IconName } from "./Icon.js";

/* La cabecera del área de trabajo: contadores, pasos y leyenda de tipos. */

const KPI: { key: keyof Kpis; label: string; icon: IconName; help: string }[] = [
  { key: "detected", label: "Datos detectados", icon: "eye", help: "Incluye los dejados a la vista" },
  { key: "masked", label: "Datos tapados", icon: "lock", help: "Lo que sale a la IA como marcador" },
  { key: "clients", label: "Clientes en registro", icon: "users", help: "Se tapan siempre" },
  { key: "sentToday", label: "Envíos hoy", icon: "history", help: "Peticiones que han salido hoy hacia la IA" },
];

const format = (n: number) => n.toLocaleString("es-ES");

export const KpiStrip = ({ kpis }: { kpis: Kpis }) => (
  <ul className="kpis" aria-label="Resumen">
    {KPI.map((k) => {
      const value = kpis[k.key];
      return (
        <li key={k.key} className="kpi">
          <div className="kpi__head">
            <span className="kpi__label">{k.label}</span>
            <Icon name={k.icon} size={16} />
          </div>
          {/* Mismo alto con y sin dato: la página no salta al cargar. */}
          <p className="kpi__value" aria-live="polite">
            {value !== null ? (
              format(value)
            ) : k.key === "detected" || k.key === "masked" ? (
              // Sin vista previa todavía: no está cargando, es que no hay documento.
              <span className="kpi__empty" aria-label="Sin vista previa">—</span>
            ) : (
              <span className="skeleton kpi__skeleton" aria-label="Cargando" />
            )}
          </p>
          <p className="kpi__help">{k.help}</p>
        </li>
      );
    })}
  </ul>
);

const STATE_TEXT: Record<StepState, string> = { done: "hecho", current: "en curso", upcoming: "pendiente" };

export const Stepper = ({ steps }: { steps: { label: string; state: StepState }[] }) => (
  <ol className="stepper" aria-label="Pasos">
    {steps.map((s, i) => (
      <li key={s.label} className={`stepper__step stepper__step--${s.state}`} aria-current={s.state === "current" ? "step" : undefined}>
        <span className="stepper__index" aria-hidden="true">
          {s.state === "done" ? <Icon name="check" size={14} /> : i + 1}
        </span>
        <span className="stepper__label">
          {s.label}
          <span className="visually-hidden"> ({STATE_TEXT[s.state]})</span>
        </span>
        {i < steps.length - 1 && <span className="stepper__line" aria-hidden="true" />}
      </li>
    ))}
  </ol>
);

export const Legend = () => (
  <ul className="legend" aria-label="Tipos de dato">
    {legendItems().map((item) => (
      <li key={item.category} className={`legend__item cat-${item.category}`}>
        <span className="legend__swatch" aria-hidden="true" />
        {item.label}
      </li>
    ))}
  </ul>
);
