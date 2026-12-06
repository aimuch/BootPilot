import { useState } from "react";
import {
  CheckCircle2,
  Download,
  FileJson2,
  FileUp,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import type { Dictionary } from "../i18n";
import type { BackupDiff, BackupPayload, RestoreResult } from "../types";

interface BackupViewProps {
  t: Dictionary;
  busy: boolean;
  onExport: () => Promise<BackupPayload | null>;
  onDiff: (payload: BackupPayload) => Promise<BackupDiff>;
  onRestore: (payload: BackupPayload, dryRun: boolean) => Promise<RestoreResult>;
}

export function BackupView({ t, busy, onExport, onDiff, onRestore }: BackupViewProps) {
  const [loadedPayload, setLoadedPayload] = useState<BackupPayload | null>(null);
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [diff, setDiff] = useState<BackupDiff | null>(null);
  const [restoreResult, setRestoreResult] = useState<RestoreResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    setRestoreResult(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      setLoadedPayload(parsed);
      setLoadedFileName(file.name);
      const d = await onDiff(parsed);
      setDiff(d);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const runRestore = async (dryRun: boolean) => {
    if (!loadedPayload) return;
    setErrorMsg(null);
    try {
      const res = await onRestore(loadedPayload, dryRun);
      setRestoreResult(res);
      const refreshedDiff = await onDiff(loadedPayload);
      setDiff(refreshedDiff);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="bp-animate-in space-y-6">
      <div>
        <h1 className="bp-text text-2xl font-bold tracking-tight">{t.backupTitle}</h1>
        <p className="bp-text-muted mt-1 text-sm">{t.backupDesc}</p>
      </div>

      {/* 2-Step Action Cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="bp-card flex flex-col justify-between rounded-2xl p-5.5">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="bp-accent-pill flex h-6 w-6 items-center justify-center rounded-lg font-mono text-xs font-bold">
                01
              </span>
              <span className="bp-text text-[15px] font-semibold">{t.backupStep1Title}</span>
            </div>
            <p className="bp-text-muted mt-2.5 text-xs leading-relaxed">{t.backupStep1Desc}</p>
          </div>
          <div className="mt-5">
            <button
              type="button"
              disabled={busy}
              onClick={onExport}
              className="bp-accent-btn inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-45"
            >
              <Download className="h-4 w-4" />
              {t.btnExportJson}
            </button>
          </div>
        </div>

        <div className="bp-card flex flex-col justify-between rounded-2xl p-5.5">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="bp-badge-violet flex h-6 w-6 items-center justify-center rounded-lg font-mono text-xs font-bold">
                02
              </span>
              <span className="bp-text text-[15px] font-semibold">{t.backupStep2Title}</span>
            </div>
            <p className="bp-text-muted mt-2.5 text-xs leading-relaxed">
              {t.backupStep2DescPrefix}{" "}
              <code className="bp-chip rounded px-1 py-0.5 font-mono text-[11px]">
                bootpilot-nvram-*.json
              </code>{" "}
              {t.backupStep2DescSuffix}
            </p>
          </div>
          <div className="mt-5">
            <label className="bp-btn-ghost flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-dashed px-4 py-2.5 text-sm font-medium">
              <FileUp className="bp-accent-text h-4 w-4" />
              <span className="truncate">
                {loadedFileName ? `${t.loadedBackupPrefix}${loadedFileName}` : t.btnChooseBackup}
              </span>
              <input type="file" accept=".json" className="hidden" onChange={handleFileChange} />
            </label>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="bp-badge-rose flex items-center gap-2.5 rounded-xl p-3.5 text-sm">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loadedPayload && diff && (
        <div className="bp-card space-y-5 rounded-2xl p-5.5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="bp-accent-pill flex h-10 w-10 items-center justify-center rounded-xl">
                <FileJson2 className="h-5 w-5" />
              </div>
              <div>
                <div className="bp-text text-sm font-semibold">{t.diffResultTitle}</div>
                <div className="bp-text-muted mt-0.5 font-mono text-[11px]">
                  {t.diffBackupTime}
                  {loadedPayload.created_at} · {t.diffSourceOs}
                  {loadedPayload.host_os}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => runRestore(true)}
                className="bp-btn-ghost rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-45"
              >
                {t.btnDryRun}
              </button>
              <button
                type="button"
                disabled={busy || (diff.missing_entries.length === 0 && !diff.order_changed)}
                onClick={() => runRestore(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-amber-500/20 transition hover:from-amber-400 hover:to-orange-500 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t.btnRestoreNvram}
              </button>
            </div>
          </div>

          {/* Diff summary stats */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bp-inset rounded-xl p-3">
              <div className="bp-text-muted text-[11px]">{t.diffMissing}</div>
              <div className="mt-1 font-mono text-lg font-bold text-amber-500 tabular-nums">
                {diff.missing_entries.length}
              </div>
            </div>
            <div className="bp-inset rounded-xl p-3">
              <div className="bp-text-muted text-[11px]">{t.diffExisting}</div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-500 tabular-nums">
                {diff.existing_entries.length}
              </div>
            </div>
            <div className="bp-inset rounded-xl p-3">
              <div className="bp-text-muted text-[11px]">{t.diffOrderChange}</div>
              <div className="bp-text mt-1 text-base font-bold">
                {diff.order_changed ? t.diffNeedUpdate : t.diffIdentical}
              </div>
            </div>
          </div>

          {diff.missing_entries.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-amber-500">{t.diffPendingList}</div>
              {diff.missing_entries.map((entry) => (
                <div
                  key={entry.id}
                  className="bp-inset bp-text-secondary flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 font-mono text-xs"
                >
                  <div>
                    <span className="text-amber-500">Boot{entry.id}</span>
                    <span className="bp-text-faint mx-2">|</span>
                    <span className="bp-text font-sans font-medium">{entry.label}</span>
                  </div>
                  <span className="bp-text-muted truncate">{entry.efi_path ?? "-"}</span>
                </div>
              ))}
            </div>
          )}

          {restoreResult && (
            <div className="bp-badge-emerald rounded-xl p-3.5 text-xs">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                <span>{restoreResult.dry_run ? t.restoreDryTitle : t.restoreDoneTitle}</span>
              </div>
              <div className="mt-1.5 opacity-90">
                {t.restoreRestored}
                {restoreResult.restored_ids.join(", ") || t.noneText} · {t.restoreSkipped}
                {restoreResult.skipped_ids.join(", ") || t.noneText} · {t.restoreOrderUpdated}
                {restoreResult.order_updated ? t.yesText : t.noText}
              </div>
              {restoreResult.warnings.length > 0 && (
                <div className="mt-1.5 text-amber-500">
                  {t.restoreWarnings}
                  {restoreResult.warnings.join("; ")}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
