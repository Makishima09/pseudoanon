import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { methodLabel } from "../lib/detection.js";
import { categoryLabel, segmentByMarks } from "../lib/text.js";
import type { Mark } from "../types.js";
import { Icon } from "./Icon.js";

/*
 * El original con lo detectado. Cada dato es un botón: al pasar por encima,
 * al llegar con el teclado o al pulsarlo, una ventanita dice el tipo, el
 * marcador, cómo se encontró y, si se puede, ofrece dejarlo a la vista.
 * Pulsar (o Intro) la fija y lleva el foco dentro; Esc la cierra y devuelve
 * el foco al dato. Sin movimiento: aparece y desaparece.
 */

type Active = { index: number; pinned: boolean; top: number; left: number; above: boolean };

const POPOVER_WIDTH = 300;

export const MarkedDocument = (props: {
  text: string;
  marks: readonly Mark[];
  busy: boolean;
  onUnmark: (mark: Mark) => void;
  onSelection: () => void;
  textRef: React.RefObject<HTMLDivElement | null>;
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<number, HTMLButtonElement>());
  const hideTimer = useRef<number | undefined>(undefined);
  const [active, setActive] = useState<Active | null>(null);
  const segments = segmentByMarks(props.text, props.marks);

  const place = useCallback((index: number, pinned: boolean) => {
    const button = buttons.current.get(index);
    const wrap = wrapRef.current;
    if (button === undefined || wrap === null) return;
    const b = button.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    const left = Math.max(0, Math.min(b.left - w.left, w.width - Math.min(POPOVER_WIDTH, w.width)));
    // Debajo del dato; si no cabe en la ventana, encima.
    const above = b.bottom + 180 > window.innerHeight && b.top > 200;
    window.clearTimeout(hideTimer.current);
    setActive({ index, pinned, left, top: above ? b.top - w.top - 6 : b.bottom - w.top + 6, above });
  }, []);

  const hideSoon = () => {
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setActive((a) => (a !== null && a.pinned ? a : null)), 150);
  };
  const close = (returnFocus: boolean) => {
    const index = active?.index;
    setActive(null);
    if (returnFocus && index !== undefined) buttons.current.get(index)?.focus();
  };

  // Fijada: el foco entra en la ventanita.
  useLayoutEffect(() => {
    if (active?.pinned === true) (popRef.current?.querySelector<HTMLElement>("button") ?? popRef.current)?.focus();
  }, [active?.pinned, active?.index]);
  useEffect(() => () => window.clearTimeout(hideTimer.current), []);
  // Si cambian las marcas (otra vista previa), la ventanita ya no vale.
  useEffect(() => setActive(null), [props.marks]);

  const onPopoverKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    }
  };

  const activeSeg = active === null ? undefined : segments[active.index];
  const mark = activeSeg?.mark;
  const popId = "mark-popover";

  return (
    <div className="doc-wrap" ref={wrapRef}>
      <div ref={props.textRef} className="doc" onMouseUp={props.onSelection} onKeyUp={props.onSelection} aria-busy={props.busy}>
        {segments.map((seg, i) => {
          const m = seg.mark;
          if (m === undefined) return <span key={i}>{seg.text}</span>;
          const open = active?.index === i;
          return (
            <button
              key={i}
              ref={(el) => {
                if (el === null) buttons.current.delete(i);
                else buttons.current.set(i, el);
              }}
              type="button"
              className={`hl cat-${m.category} hl--button${open ? " hl--active" : ""}`}
              aria-label={`${seg.text}: ${categoryLabel(m.category, 1)}, ${methodLabel(m.method)}. ${m.reason}.`}
              aria-haspopup="dialog"
              aria-expanded={open && active?.pinned === true}
              aria-controls={open ? popId : undefined}
              onMouseEnter={() => (active?.pinned === true ? undefined : place(i, false))}
              onMouseLeave={() => (active?.pinned === true ? undefined : hideSoon())}
              onFocus={() => (active?.pinned === true && active.index === i ? undefined : place(i, false))}
              onBlur={() => (active?.pinned === true ? undefined : hideSoon())}
              onClick={() => (open && active?.pinned === true ? close(false) : place(i, true))}
              onKeyDown={(e) => {
                if (e.key === "Escape" && active !== null) {
                  e.preventDefault();
                  setActive(null);
                }
              }}
            >
              {seg.text}
            </button>
          );
        })}
      </div>

      {active !== null && mark !== undefined && (
        <div
          ref={popRef}
          id={popId}
          role="dialog"
          aria-label={`Dato tapado: ${mark.value}`}
          tabIndex={-1}
          className={`popover${active.above ? " popover--above" : ""}`}
          style={{ left: active.left, top: active.top, width: POPOVER_WIDTH }}
          onMouseEnter={() => window.clearTimeout(hideTimer.current)}
          onMouseLeave={() => (active.pinned ? undefined : hideSoon())}
          onKeyDown={onPopoverKey}
          onBlur={(e) => {
            if (active.pinned && !e.currentTarget.contains(e.relatedTarget as Node | null) && !(e.relatedTarget instanceof HTMLButtonElement && e.relatedTarget.classList.contains("hl")))
              setActive(null);
          }}
        >
          <div className="popover__head">
            <span className={`pill cat-${mark.category}`}>{categoryLabel(mark.category, 1)}</span>
            <code className="popover__ph">{mark.placeholder}</code>
          </div>
          <dl className="popover__list">
            <div>
              <dt>Cómo se encontró</dt>
              <dd>
                <span className={`method method--${mark.method}`}>{methodLabel(mark.method)}</span>
              </dd>
            </div>
            <div>
              <dt>Motivo</dt>
              <dd>{mark.reason}</dd>
            </div>
          </dl>
          {mark.removable ? (
            <div className="popover__actions">
              <button
                type="button"
                className="button button--small"
                onClick={() => {
                  setActive(null);
                  props.onUnmark(mark);
                }}
              >
                <Icon name="eye" size={16} />
                {mark.method === "manual" ? "Quitar la marca" : "Dejar a la vista"}
              </button>
            </div>
          ) : (
            <p className="popover__note">
              <Icon name="lock" size={14} />
              {mark.method === "registry" ? "Está en el registro: se tapa siempre." : "Identificador: se tapa siempre."}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
