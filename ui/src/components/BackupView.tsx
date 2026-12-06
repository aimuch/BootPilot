import { useState } from "react";
import { Download, FileUp, RotateCcw, ShieldAlert } from "lucide-react";
import type { BackupDiff, BackupPayload, RestoreResult } from "../types";

interface BackupViewProps {
  busy: boolean;
  onExport: () => Promise<BackupPayload | null>;
  onDiff: (payload: BackupPayload) => Promise<BackupDiff>;
  onRestore: (payload: BackupPayload, dryRun: boolean) => Promise<RestoreResult>;
}

export function BackupView({ busy, onExport, onDiff, onRestore }: BackupViewProps) {
  const [loadedPayload, setLoadedPayload] = useState<BackupPayload | null>(null);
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
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100">主板 NVRAM 启动项备份与恢复</h1>
        <p className="mt-1 text-sm text-slate-400">
          升级主板 BIOS 或清空 CMOS 导致引导项丢失时，可从 JSON 备份一键比对并重建缺失条目。
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="text-sm font-semibold text-slate-100">1. 导出当前主板 UEFI 备份</div>
          <p className="mt-1 text-xs text-slate-400">
            包含 BootOrder、Timeout、各条目 PARTUUID、EFI 路径及完整二进制 LoadOption 载荷。
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={onExport}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            导出 JSON 备份
          </button>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="text-sm font-semibold text-slate-100">2. 加载备份并与当前主板对比</div>
          <p className="mt-1 text-xs text-slate-400">
            选择之前导出的 `bootpilot-nvram-*.json` 文件检查差异。
          </p>
          <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700">
            <FileUp className="h-4 w-4 text-sky-400" />
            选择备份文件
            <input type="file" accept=".json" className="hidden" onChange={handleFileChange} />
          </label>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loadedPayload && diff && (
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-slate-100">
                备份对比结果（备份时间：{loadedPayload.created_at}）
              </div>
              <div className="mt-1 text-xs text-slate-400">
                缺失条目: {diff.missing_entries.length} | 已存在条目: {diff.existing_entries.length} | BootOrder 变化:{" "}
                {diff.order_changed ? "是" : "否"}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => runRestore(true)}
                className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                演练预演 (Dry Run)
              </button>
              <button
                type="button"
                disabled={busy || (diff.missing_entries.length === 0 && !diff.order_changed)}
                onClick={() => runRestore(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复到主板 NVRAM
              </button>
            </div>
          </div>

          {diff.missing_entries.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-amber-300">待重建条目：</div>
              {diff.missing_entries.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg bg-slate-950/70 px-3 py-2 font-mono text-xs text-slate-300"
                >
                  Boot{entry.id} | {entry.label} | {entry.efi_path ?? "-"}
                </div>
              ))}
            </div>
          )}

          {restoreResult && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              {restoreResult.dry_run ? "[预演] " : ""}
              已恢复: {restoreResult.restored_ids.join(", ") || "无"} | 已跳过:{" "}
              {restoreResult.skipped_ids.join(", ") || "无"} | 顺序已更新:{" "}
              {restoreResult.order_updated ? "是" : "否"}
              {restoreResult.warnings.length > 0 && (
                <div className="mt-1 text-amber-300">警告: {restoreResult.warnings.join("；")}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
