import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import type { Application } from "../lib/cartilla";
import { expiryStatus } from "../lib/vigencia";

const dateFormat = new Intl.DateTimeFormat("es-MX", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

export function formattedDate(date: string) {
  return dateFormat.format(new Date(date + "T00:00:00Z"));
}

// dismissOnBackdrop queda apagado en los formularios: un toque fuera no debe borrar lo capturado.
export function Modal({ title, note, onClose, dismissOnBackdrop = false, children }: {
  title: string; note?: ReactNode; onClose: () => void; dismissOnBackdrop?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="modal-title" onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (dismissOnBackdrop && event.target === event.currentTarget) onClose(); }}>
      <div className="modal-content">
        <div className="modal-heading">
          <div>
            <h2 id="modal-title">{title}</h2>
            {note && <p className="modal-note">{note}</p>}
          </div>
          <button className="icon-button" type="button" aria-label="Cerrar" onClick={onClose}><X size={21}/></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

// La región existe siempre para que los lectores de pantalla anuncien cada aviso.
export function Toast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => dismiss.current(), 7000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <div className="toast-region" role="status">
      {message && <div className="toast"><span>{message}</span><button type="button" aria-label="Cerrar aviso" onClick={onDismiss}><X size={18}/></button></div>}
    </div>
  );
}

export function ListSkeleton({ label }: { label: string }) {
  return (
    <div className="skeleton-list" role="status">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map(item => <div className="skeleton" key={item}/>)}
    </div>
  );
}

const statusLabels = { current: "Vigente", soon: "Por vencer", expired: "Vencida" } as const;

export function ValidityBadge({ record, today }: { record: Application; today: string }) {
  if (record.date > today || !record.nextDate) {
    return <span className="validity-info"><span className="missing">{record.date > today ? "Aplicación futura" : "Sin vigencia registrada"}</span></span>;
  }
  const status = expiryStatus(record.nextDate, today);
  return (
    <span className="validity-info">
      <span className={`validity-badge ${status}`}>{statusLabels[status]}</span>
      <span className="validity-date">{status === "expired" ? "Venció el" : "Vence el"} <time dateTime={record.nextDate}>{formattedDate(record.nextDate)}</time></span>
    </span>
  );
}

export function DogProfile({ name, size }: { name: string; size: string }) {
  return (
    <div className="dog-profile">
      <span className="dog-avatar" aria-hidden="true">{Array.from(name.trim())[0]?.toUpperCase()}</span>
      <div><h3>{name}</h3><span>{size}</span></div>
    </div>
  );
}
