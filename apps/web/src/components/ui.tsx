import { useEffect, useRef, type ReactNode } from "react";
import type { Page } from "../lib/tables.js";
import { Icon, type IconName } from "./Icon.js";

/* Piezas comunes de las tablas: búsqueda, estado vacío, páginas, confirmación y cajón. */

export const SearchBox = ({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder: string }) => (
  <label className="search">
    <span className="visually-hidden">{label}</span>
    <Icon name="search" size={16} />
    <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
  </label>
);

export const EmptyState = ({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) => (
  <div className="empty">
    <Icon name={icon} size={24} />
    <p className="empty__title">{title}</p>
    {children !== undefined && <p>{children}</p>}
  </div>
);

export const Pagination = <T,>({ page, onPage, noun }: { page: Page<T>; onPage: (n: number) => void; noun: [string, string] }) => (
  <div className="pagination">
    <p className="pagination__count">
      {page.total === 0
        ? `0 ${noun[1]}`
        : `${page.from.toLocaleString("es-ES")}–${page.to.toLocaleString("es-ES")} de ${page.total.toLocaleString("es-ES")} ${page.total === 1 ? noun[0] : noun[1]}`}
    </p>
    <div className="pagination__controls">
      <button type="button" className="icon-button" onClick={() => onPage(page.page - 1)} disabled={page.page <= 1} aria-label="Página anterior">
        <Icon name="chevronLeft" size={16} />
      </button>
      <span className="pagination__page" aria-live="polite">
        Página {page.page} de {page.pages}
      </span>
      <button type="button" className="icon-button" onClick={() => onPage(page.page + 1)} disabled={page.page >= page.pages} aria-label="Página siguiente">
        <Icon name="chevronRight" size={16} />
      </button>
    </div>
  </div>
);

/** Abre o cierra un <dialog> según `open` (con foco atrapado y Esc, de serie). */
const useDialog = (open: boolean) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return ref;
};

export const ConfirmDialog = (props: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}) => {
  const ref = useDialog(props.open);
  return (
    <dialog ref={ref} className="modal" aria-labelledby="confirm-title" onClose={props.onCancel}>
      <div className="modal__panel">
        <h2 id="confirm-title" className="modal__title">
          {props.title}
        </h2>
        <div className="muted">{props.children}</div>
        <div className="modal__actions">
          <button type="button" className="button" onClick={props.onCancel} autoFocus>
            Cancelar
          </button>
          <button type="button" className="button button--danger-solid" onClick={props.onConfirm} disabled={props.busy} aria-busy={props.busy}>
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
};

export const Drawer = (props: { open: boolean; title: string; onClose: () => void; children: ReactNode }) => {
  const ref = useDialog(props.open);
  return (
    <dialog
      ref={ref}
      className="drawer drawer--right"
      aria-labelledby="drawer-title"
      onClose={props.onClose}
      onClick={(e) => e.target === ref.current && props.onClose()}
    >
      <div className="drawer__panel">
        <header className="drawer__head">
          <h2 id="drawer-title" className="drawer__title">
            {props.title}
          </h2>
          <button type="button" className="icon-button" onClick={props.onClose} aria-label="Cerrar el detalle">
            <Icon name="close" />
          </button>
        </header>
        <div className="drawer__body">{props.children}</div>
      </div>
    </dialog>
  );
};

/** Filas de relleno con el alto de las de verdad: la tabla no salta al cargar. */
export const SkeletonRows = ({ rows, cols }: { rows: number; cols: number }) => (
  <>
    {Array.from({ length: rows }, (_, r) => (
      <tr key={r} aria-hidden="true">
        {Array.from({ length: cols }, (_, c) => (
          <td key={c}>
            <span className="skeleton skeleton--cell" />
          </td>
        ))}
      </tr>
    ))}
  </>
);
