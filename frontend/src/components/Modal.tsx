"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

interface Props {
  title: string;
  children: React.ReactNode;
  close: () => void;
  className?: string;
  hiddenTitle?: boolean;
  busy?: boolean;
}

export default function Modal({ title, children, close, className = "", hiddenTitle, busy }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const field = dialog.querySelector<HTMLInputElement>("[data-focus]");
    field?.focus();
    field?.select();
    return () => dialog.close();
  }, []);
  return <dialog aria-label={title} ref={ref} className={"modal " + className}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}
    onClick={event => { if (!busy && event.target === event.currentTarget) close(); }}>
    <div className="modal-body">
      {!hiddenTitle && <div className="modal-title"><h2>{title}</h2>
        <button type="button" className="icon" disabled={busy} aria-label="Close" onClick={close}><X /></button>
      </div>}
      {children}
    </div>
  </dialog>;
}

export function Alert({ children }: { children: React.ReactNode }) {
  return children ? <p role="alert" className="alert">{children}</p> : null;
}
