import { useEffect } from "react";
import { AlertTriangle, Power, X } from "lucide-react";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  busyLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  busyLabel,
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open || busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
      style={{ backgroundColor: "var(--bp-backdrop)" }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="bp-card bp-animate-in relative w-full max-w-md overflow-hidden rounded-2xl p-6 shadow-2xl">
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] ${
            danger
              ? "bg-gradient-to-r from-rose-500 via-orange-500 to-transparent"
              : "bp-accent-btn"
          }`}
        />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                danger ? "bp-badge-rose" : "bp-accent-pill"
              }`}
            >
              {danger ? <AlertTriangle className="h-5 w-5" /> : <Power className="h-5 w-5" />}
            </div>
            <h3 className="bp-text text-base font-bold tracking-tight">{title}</h3>
          </div>
          <button
            type="button"
            data-testid="btn-close-modal"
            onClick={onCancel}
            disabled={busy}
            className="bp-text-muted rounded-lg p-1.5 transition hover:bg-[var(--bp-hover-bg)] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="bp-text-secondary mt-4 text-sm leading-relaxed">{description}</p>

        <div className="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            data-testid="btn-cancel-modal"
            onClick={onCancel}
            disabled={busy}
            className="bp-btn-ghost rounded-xl px-4 py-2 text-sm font-medium disabled:opacity-45"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            data-testid="btn-confirm-modal"
            onClick={onConfirm}
            disabled={busy}
            className={`rounded-xl px-4.5 py-2 text-sm font-semibold text-white shadow-lg transition disabled:opacity-45 ${
              danger
                ? "bg-gradient-to-r from-rose-600 to-red-600 shadow-rose-600/25 hover:from-rose-500 hover:to-red-500"
                : "bp-accent-btn"
            }`}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
