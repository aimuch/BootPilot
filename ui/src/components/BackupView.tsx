import { useState } from "react";
import {
  CheckCircle2,
  Download,
  FileJson2,
  FileUp,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import type { BackupDiff, BackupPayload, RestoreResult } from "../types";

interface BackupViewProps {
  busy: boolean;
  onExport: () => Promise<BackupPayload | null>;
  onDiff: (payload: BackupPayload) => Promise<BackupDiff>;
  onRestore: (payload: BackupPayload, dryRun: boolean) => Promise<RestoreResult>;
}

export function BackupView({ busy, onExport, onDiff, onRestore }: BackupViewProps) {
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
        <h1 className="text-2xl font-bold tracking-tight text-white">主板 NVRAM 备份与恢复</h1>
        <p className="mt-1 text-sm text-slate-400">
          升级主板 BIOS 或清空 CMOS 导致引导项丢失时，可从 JSON 快照一键比对并重建缺失条目。
        </p>
      </div>

      {/* 2-Step Action Cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="bp-card flex flex-col justify-between rounded-2xl p-5.5">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-sky-500/15 font-mono text-xs font-bold text-sky-300 ring-1 ring-sky-400/30">
                01
              </span>
              <span className="text-[15px] font-semibold text-white">导出当前主板 UEFI 快照</span>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
              保存 <code className="text-slate-300">BootOrder</code>、<code className="text-slate-300">Timeout</code>、PARTUUID、EFI 路径及完整二进制 LoadOption 载荷。
            </p>
          </div>
          <div className="mt-5">
            <button
              type="button"
              disabled={busy}
              onClick={onExport}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-500/20 transition hover:from-sky-400 hover:to-blue-500 disabled:opacity-45"
            >
              <Download className="h-4 w-4" />
              导出 JSON 备份文件
            </button>
          </div>
        </div>

        <div className="bp-card flex flex-col justify-between rounded-2xl p-5.5">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-500/15 font-mono text-xs font-bold text-indigo-300 ring-1 ring-indigo-400/30">
                02
              </span>
              <span className="text-[15px] font-semibold text-white">加载备份并对比差异</span>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
              选择之前导出的{" "}
              <code className="rounded bg-white/[0.06] px-1 py-0.5 font-mono text-[11px] text-slate-200">
                bootpilot-nvram-*.json
              </code>{" "}
              文件，自动与当前主板 NVRAM 比对。
            </p>
          </div>
          <div className="mt-5">
            <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.03] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-sky-400/40 hover:bg-sky-500/[0.06]">
              <FileUp className="h-4 w-4 text-sky-400" />
              <span className="truncate">
                {loadedFileName ? `已加载：${loadedFileName}` : "选择本地 JSON 备份"}
              </span>
              <input type="file" accept=".json" className="hidden" onChange={handleFileChange} />
            </label>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3.5 text-sm text-rose-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loadedPayload && diff && (
        <div className="bp-card space-y-5 rounded-2xl p-5.5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/25">
                <FileJson2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">备份差异比对结果</div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                  备份时间：{loadedPayload.created_at} · 来源系统：{loadedPayload.host_os}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => runRestore(true)}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.09] disabled:opacity-45"
              >
                预演恢复 (Dry Run)
              </button>
              <button
                type="button"
                disabled={busy || (diff.missing_entries.length === 0 && !diff.order_changed)}
                onClick={() => runRestore(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-amber-500/20 transition hover:from-amber-400 hover:to-orange-500 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复到主板 NVRAM
              </button>
            </div>
          </div>

          {/* Diff summary stats */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bp-inset rounded-xl p-3">
              <div className="text-[11px] text-slate-400">待重建条目</div>
              <div className="mt-1 font-mono text-lg font-bold text-amber-300 tabular-nums">
                {diff.missing_entries.length}
              </div>
            </div>
            <div className="bp-inset rounded-xl p-3">
              <div className="text-[11px] text-slate-400">已存在条目</div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-300 tabular-nums">
                {diff.existing_entries.length}
              </div>
            </div>
            <div className="bp-inset rounded-xl p-3">
              <div className="text-[11px] text-slate-400">BootOrder 变化</div>
              <div className="mt-1 text-base font-bold text-slate-100">
                {diff.order_changed ? "需要更新" : "完全一致"}
              </div>
            </div>
          </div>

          {diff.missing_entries.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-amber-300">待重建条目列表</div>
              {diff.missing_entries.map((entry) => (
                <div
                  key={entry.id}
                  className="bp-inset flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 font-mono text-xs text-slate-200"
                >
                  <div>
                    <span className="text-amber-300">Boot{entry.id}</span>
                    <span className="mx-2 text-slate-600">|</span>
                    <span className="font-sans font-medium text-white">{entry.label}</span>
                  </div>
                  <span className="truncate text-slate-400">{entry.efi_path ?? "-"}</span>
                </div>
              ))}
            </div>
          )}

          {restoreResult && (
            <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3.5 text-xs text-emerald-100">
              <div className="flex items-center gap-2 font-semibold text-emerald-200">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span>{restoreResult.dry_run ? "演练结果（未实际写入硬件）" : "恢复执行完成"}</span>
              </div>
              <div className="mt-1.5 text-emerald-100/90">
                已恢复：{restoreResult.restored_ids.join(", ") || "无"} · 已跳过：
                {restoreResult.skipped_ids.join(", ") || "无"} · 顺序已更新：
                {restoreResult.order_updated ? "是" : "否"}
              </div>
              {restoreResult.warnings.length > 0 && (
                <div className="mt-1.5 text-amber-300">
                  警告：{restoreResult.warnings.join("；")}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
