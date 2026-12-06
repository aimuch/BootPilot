import { useEffect } from "react";
import { AlertTriangle, Power, X } from "lucide-react";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="bp-card bp-animate-in relative w-full max-w-md overflow-hidden rounded-2xl p-6 shadow-2xl">
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${
            danger
              ? "from-rose-500 via-orange-500 to-transparent"
              : "from-sky-400 via-blue-500 to-transparent"
          }`}
        />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ${
                danger
                  ? "bg-rose-500/15 text-rose-300 ring-rose-400/25"
                  : "bg-sky-500/15 text-sky-300 ring-sky-400/25"
              }`}
            >
              {danger ? <AlertTriangle className="h-5 w-5" /> : <Power className="h-5 w-5" />}
            </div>
            <h3 className="text-base font-bold tracking-tight text-white">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-300">{description}</p>

        <div className="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-45"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`rounded-xl px-4.5 py-2 text-sm font-semibold text-white shadow-lg transition disabled:opacity-45 ${
              danger
                ? "bg-gradient-to-r from-rose-600 to-red-600 shadow-rose-600/25 hover:from-rose-500 hover:to-red-500"
                : "bg-gradient-to-r from-sky-500 to-blue-600 shadow-sky-500/25 hover:from-sky-400 hover:to-blue-500"
            }`}
          >
            {busy ? "执行中..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
