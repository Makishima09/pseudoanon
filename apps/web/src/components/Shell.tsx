import { useEffect, useRef, type ReactNode } from "react";
import { environmentItems, SCREENS, type ScreenId, type ScreenInfo } from "../lib/shell.js";
import { BrandMark, Icon } from "./Icon.js";

/*
 * El marco: barra lateral fija con la marca, el menú y el entorno, y barra
 * superior con el título y la miga de pan. Por debajo de 1100 px la barra
 * lateral se queda en iconos; en el móvil se abre como un cajón.
 */

type Env = { mode: "local" | "lan"; model: string | null; hasApiKey: boolean | null };

const Brand = () => (
  <div className="brand">
    <BrandMark />
    <div className="brand__text">
      <p className="brand__name">pseudoanon</p>
      <p className="brand__tag">Protección de datos para IA</p>
    </div>
  </div>
);

const Nav = ({ current, onNavigate }: { current: ScreenId; onNavigate: (id: ScreenId) => void }) => (
  <nav aria-label="Secciones" className="nav">
    <ul>
      {SCREENS.map((s) => (
        <li key={s.id}>
          <button
            type="button"
            className="nav__item"
            aria-current={current === s.id ? "page" : undefined}
            onClick={() => onNavigate(s.id)}
            title={s.label}
          >
            <Icon name={s.icon} />
            <span className="nav__label">{s.label}</span>
          </button>
        </li>
      ))}
    </ul>
  </nav>
);

const Environment = ({ env }: { env: Env }) => (
  <section className="env" aria-label="Entorno">
    <p className="env__title">Entorno</p>
    <ul>
      {environmentItems(env).map((item) => (
        <li key={item.label} className="env__item" title={`${item.label}: ${item.value}`}>
          <span className={`dot dot--${item.state}`} aria-hidden="true" />
          <span className="env__text">
            <span className="env__label">{item.label}</span>
            <span className="env__value">{item.value}</span>
          </span>
        </li>
      ))}
    </ul>
  </section>
);

export const Sidebar = (props: { current: ScreenId; onNavigate: (id: ScreenId) => void; env: Env }) => (
  <aside className="sidebar">
    <Brand />
    <Nav current={props.current} onNavigate={props.onNavigate} />
    <Environment env={props.env} />
  </aside>
);

/** En el móvil: el mismo contenido en un cajón modal (foco atrapado y Esc para cerrar, de serie en <dialog>). */
export const MobileNav = (props: { open: boolean; onClose: () => void; current: ScreenId; onNavigate: (id: ScreenId) => void; env: Env }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (props.open && !dialog.open) dialog.showModal();
    if (!props.open && dialog.open) dialog.close();
  }, [props.open]);
  return (
    <dialog ref={ref} className="drawer drawer--left" aria-label="Menú" onClose={props.onClose} onClick={(e) => e.target === ref.current && props.onClose()}>
      <div className="drawer__panel sidebar sidebar--drawer">
        <div className="drawer__close">
          <button type="button" className="icon-button" onClick={props.onClose} aria-label="Cerrar el menú">
            <Icon name="close" />
          </button>
        </div>
        <Brand />
        <Nav
          current={props.current}
          onNavigate={(id) => {
            props.onNavigate(id);
            props.onClose();
          }}
        />
        <Environment env={props.env} />
      </div>
    </dialog>
  );
};

export const Topbar = ({ screen, onMenu, actions }: { screen: ScreenInfo; onMenu: () => void; actions?: ReactNode }) => (
  <header className="topbar">
    <button type="button" className="icon-button topbar__menu" onClick={onMenu} aria-label="Abrir el menú">
      <Icon name="menu" />
    </button>
    <div className="topbar__titles">
      <nav aria-label="Miga de pan">
        <ol className="breadcrumb">
          {screen.breadcrumb.map((part, i) => (
            <li key={part} aria-current={i === screen.breadcrumb.length - 1 ? "page" : undefined}>
              {part}
            </li>
          ))}
        </ol>
      </nav>
      <h1 className="topbar__title">{screen.label}</h1>
    </div>
    {actions !== undefined && <div className="topbar__actions">{actions}</div>}
  </header>
);
