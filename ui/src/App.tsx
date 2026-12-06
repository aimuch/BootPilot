import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import { save } from "@tauri-apps/plugin-dialog";
import { api, isTauriRuntime } from "./api";
import { BackupView } from "./components/BackupView";
import { BootOrderView } from "./components/BootOrderView";
import { ConfirmModal } from "./components/ConfirmModal";
import { QuickSwitchView } from "./components/QuickSwitchView";
import { Sidebar } from "./components/Sidebar";
import { SystemToolsView } from "./components/SystemToolsView";
import type {
  BackupPayload,
  BootEntry,
  DiagnosticReport,
  NavTab,
  RtcMode,
} from "./types";

type ModalAction =
  | { kind: "reboot_to"; entry: BootEntry }
  | { kind: "reboot_firmware" }
  | { kind: "delete"; entry: BootEntry };

function isElevationError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("elevation required") ||
    lower.includes("administrator") ||
    lower.includes("sesystemenvironmentprivilege") ||
    lower.includes("privilege") ||
    lower.includes("root permission")
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("quick");
  const [report, setReport] = useState<DiagnosticReport | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [relaunching, setRelaunching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [modal, setModal] = useState<ModalAction | null>(null);

  const showToast = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const diag = await api.diagnose();
      setReport(diag);
      setLoadError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLoadError(msg);
      // Only show toast if we already had a loaded screen; on initial load the dedicated card handles it cleanly
      setReport((prev) => {
        if (prev) {
          showToast("err", msg);
        }
        return prev;
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleRelaunchElevated = async () => {
    setRelaunching(true);
    try {
      await api.relaunchElevated();
      // In browser preview fallback this resolves and clears mock error; on Windows it exits the old process
      await refresh();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
    } finally {
      setRelaunching(false);
    }
  };

  const runAction = async (fn: () => Promise<void>, successText?: string) => {
    setBusy(true);
    try {
      await fn();
      await refresh();
      if (successText) showToast("ok", successText);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmModal = async () => {
    if (!modal) return;
    const currentModal = modal;
    setModal(null);

    if (currentModal.kind === "reboot_to") {
      await runAction(
        () => api.setBootNext(currentModal.entry.id, true).then(() => undefined),
        `已写入 BootNext=Boot${currentModal.entry.id} (${currentModal.entry.label}) 并触发重启`
      );
    } else if (currentModal.kind === "reboot_firmware") {
      await runAction(
        () => api.rebootToFirmware(),
        "正在重启进入主板 UEFI / BIOS 设置"
      );
    } else if (currentModal.kind === "delete") {
      await runAction(
        () => api.deleteEntry(currentModal.entry.id, false).then(() => undefined),
        `已删除启动项 Boot${currentModal.entry.id}`
      );
    }
  };

  const handleExportBackup = async (): Promise<BackupPayload | null> => {
    setBusy(true);
    try {
      const defaultName = `bootpilot-nvram-${new Date().toISOString().slice(0, 10)}.json`;
      if (isTauriRuntime()) {
        const selectedPath = await save({
          defaultPath: defaultName,
          filters: [{ name: "BootPilot NVRAM Backup", extensions: ["json"] }],
        });
        if (!selectedPath) {
          return null;
        }
        const payload = await api.saveBackupFile(selectedPath);
        showToast("ok", `已导出 ${payload.entries.length} 个 UEFI 启动项至 ${selectedPath}`);
        return payload;
      }

      const payload = await api.exportBackup();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = defaultName;
      a.click();
      URL.revokeObjectURL(url);
      showToast("ok", `已导出 ${payload.entries.length} 个 UEFI 启动项`);
      return payload;
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const elevationBlocked = loadError !== null && isElevationError(loadError);

  return (
    <div className="bp-canvas flex h-screen overflow-hidden text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        report={report}
        loadError={loadError}
        loading={loading}
        onRefresh={() => void refresh()}
      />

      <main className="relative flex-1 overflow-y-auto px-6 py-7 lg:px-10 lg:py-8">
        {/* Floating Toast */}
        {toast && (
          <div className="fixed right-6 top-5 z-40 max-w-md bp-animate-in">
            <div
              className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl ${
                toast.kind === "ok"
                  ? "border-emerald-400/30 bg-[#0b1918]/95 text-emerald-100"
                  : "border-rose-400/30 bg-[#1c0c14]/95 text-rose-100"
              }`}
            >
              {toast.kind === "ok" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              )}
              <span className="flex-1 leading-snug">{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="rounded-md p-0.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {!report ? (
          loading && !loadError ? (
            /* Polished Loading State */
            <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center">
              <div className="bp-card flex w-full flex-col items-center rounded-3xl p-10 text-center">
                <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/30">
                  <Cpu className="h-7 w-7 animate-pulse" />
                </div>
                <h2 className="mt-5 text-base font-semibold text-white">
                  正在读取主板 UEFI NVRAM 状态
                </h2>
                <p className="mt-1.5 text-xs text-slate-400">
                  正在扫描 BootOrder、ESP 分区与系统配置...
                </p>
                <div className="mt-6 h-1.5 w-48 overflow-hidden rounded-full bg-white/[0.06]">
                  <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-sky-400 to-blue-500" />
                </div>
              </div>
            </div>
          ) : (
            /* Dedicated Elevation / Diagnostic Recovery Screen (Never stuck on loading!) */
            <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center">
              <div className="bp-card bp-animate-in relative w-full overflow-hidden rounded-3xl p-8">
                <div
                  className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${
                    elevationBlocked
                      ? "from-amber-400 via-orange-500 to-transparent"
                      : "from-rose-500 via-pink-500 to-transparent"
                  }`}
                />
                <div
                  className={`pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full blur-3xl ${
                    elevationBlocked ? "bg-amber-500/15" : "bg-rose-500/15"
                  }`}
                />

                <div className="relative flex items-start gap-4">
                  <div
                    className={`flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl ring-1 ${
                      elevationBlocked
                        ? "bg-amber-500/15 text-amber-300 ring-amber-400/30"
                        : "bg-rose-500/15 text-rose-300 ring-rose-400/30"
                    }`}
                  >
                    <ShieldAlert className="h-6 w-6" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-slate-300 ring-1 ring-white/10">
                      {elevationBlocked ? "需要系统授权" : "UEFI 读取失败"}
                    </div>
                    <h2 className="mt-2 text-lg font-bold tracking-tight text-white">
                      {elevationBlocked
                        ? "需要管理员权限访问主板 UEFI NVRAM"
                        : "无法读取主板 UEFI 启动信息"}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-slate-300">
                      {elevationBlocked
                        ? "Windows 系统要求拥有管理员权限（SeSystemEnvironmentPrivilege）才能读取或修改主板固件启动项。请点击下方按钮通过 UAC 授权重新启动 BootPilot。"
                        : "未能从主板固件读取启动项。请确认本机以 UEFI 模式启动，Linux 环境下需已安装 efibootmgr。"}
                    </p>
                  </div>
                </div>

                {/* Raw error detail */}
                {loadError && (
                  <div className="bp-inset mt-5 rounded-xl p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                      <Terminal className="h-3.5 w-3.5 text-slate-500" />
                      <span>底层返回详情</span>
                    </div>
                    <div className="mt-1.5 break-words font-mono text-xs leading-relaxed text-rose-300/90">
                      {loadError}
                    </div>
                  </div>
                )}

                {/* Action buttons */}
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  {elevationBlocked && (
                    <button
                      type="button"
                      disabled={relaunching}
                      onClick={() => void handleRelaunchElevated()}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-500/25 transition hover:from-sky-400 hover:to-blue-500 disabled:opacity-50"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      <span>{relaunching ? "正在请求管理员权限..." : "以管理员身份重新启动"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void refresh()}
                    className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition disabled:opacity-50 ${
                      elevationBlocked
                        ? "border border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.09]"
                        : "flex-1 bg-gradient-to-r from-sky-500 to-blue-600 font-semibold text-white shadow-lg shadow-sky-500/25 hover:from-sky-400 hover:to-blue-500"
                    }`}
                  >
                    <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                    <span>{loading ? "重试中..." : "重新读取"}</span>
                  </button>
                </div>

                {elevationBlocked && (
                  <div className="mt-5 border-t border-white/[0.06] pt-4 text-xs leading-relaxed text-slate-400">
                    <span className="font-medium text-slate-300">免 UAC 提示：</span>
                    新版安装包已默认声明管理员启动；若希望登录 Windows 时自动静默驻留托盘，可以管理员身份运行{" "}
                    <code className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-sky-300">
                      register-elevated-task.ps1
                    </code>
                    。
                  </div>
                )}
              </div>
            </div>
          )
        ) : (
          <div className="mx-auto max-w-5xl pb-8">
            {activeTab === "quick" && (
              <QuickSwitchView
                state={report.state}
                busy={busy}
                onRequestRebootTo={(entry) => setModal({ kind: "reboot_to", entry })}
                onSetBootNextOnly={(entry) =>
                  void runAction(
                    () => api.setBootNext(entry.id, false).then(() => undefined),
                    `已将下次启动设为 Boot${entry.id} (${entry.label})`
                  )
                }
                onClearBootNext={() =>
                  void runAction(
                    () => api.clearBootNext().then(() => undefined),
                    "已清除 BootNext 预约"
                  )
                }
                onSetDefault={(entry) => {
                  const nextOrder = [
                    entry.id,
                    ...report.state.boot_order.filter((id) => id !== entry.id),
                  ];
                  void runAction(
                    () => api.setBootOrder(nextOrder).then(() => undefined),
                    `已将默认启动系统设为 ${entry.label}`
                  );
                }}
                onRequestRebootFirmware={() => setModal({ kind: "reboot_firmware" })}
              />
            )}

            {activeTab === "order" && (
              <BootOrderView
                state={report.state}
                busy={busy}
                onSaveOrder={(ids) =>
                  void runAction(
                    () => api.setBootOrder(ids).then(() => undefined),
                    "已更新主板 BootOrder"
                  )
                }
                onToggleActive={(entry) =>
                  void runAction(
                    () => api.setEntryActive(entry.id, !entry.active).then(() => undefined),
                    `${entry.active ? "已禁用" : "已启用"} Boot${entry.id}`
                  )
                }
                onRequestDelete={(entry) => setModal({ kind: "delete", entry })}
                onSaveTimeout={(seconds) =>
                  void runAction(
                    () => api.setTimeoutSeconds(seconds).then(() => undefined),
                    `已将 UEFI 超时时间设为 ${seconds} 秒`
                  )
                }
              />
            )}

            {activeTab === "tools" && (
              <SystemToolsView
                report={report}
                busy={busy}
                onSetGrubMode={(pure) =>
                  void runAction(
                    () => api.setGrubMode(pure).then(() => undefined),
                    pure ? "已开启 Ubuntu GRUB 纯净直进模式" : "已恢复 GRUB 双系统菜单"
                  )
                }
                onSetRtcMode={(mode: RtcMode) =>
                  void runAction(
                    () => api.setRtcMode(mode).then(() => undefined),
                    `已将硬件时钟设置为 ${mode}`
                  )
                }
                onSetFastStartup={(enabled) =>
                  void runAction(
                    () => api.setFastStartup(enabled).then(() => undefined),
                    enabled ? "已开启 Windows 快速启动" : "已关闭 Windows 快速启动"
                  )
                }
              />
            )}

            {activeTab === "backup" && (
              <BackupView
                busy={busy}
                onExport={handleExportBackup}
                onDiff={(payload) => api.diffBackup(payload)}
                onRestore={(payload, dryRun) => api.restoreBackup(payload, dryRun)}
              />
            )}
          </div>
        )}
      </main>

      <ConfirmModal
        open={modal !== null}
        busy={busy}
        danger={modal?.kind === "delete"}
        title={
          modal?.kind === "reboot_to"
            ? `确认重启并进入 ${modal.entry.label}？`
            : modal?.kind === "reboot_firmware"
              ? "确认重启进入主板 BIOS / UEFI 设置？"
              : modal?.kind === "delete"
                ? `确认从主板删除 Boot${modal.entry.id}？`
                : ""
        }
        description={
          modal?.kind === "reboot_to"
            ? `系统将把主板 BootNext 写入 Boot${modal.entry.id} (${modal.entry.label}) 并立即重启电脑；本次生效后下次正常重启仍会恢复默认启动系统。`
            : modal?.kind === "reboot_firmware"
              ? "电脑将立即重启并直接进入主板 UEFI BIOS 设置界面。"
              : modal?.kind === "delete"
                ? `将从主板 NVRAM 中永久删除启动项 Boot${modal.entry.id} (${modal.entry.label})，硬盘上的系统文件不会被删除，建议提前导出备份。`
                : ""
        }
        confirmLabel={modal?.kind === "delete" ? "确认删除" : "确认立即重启"}
        onCancel={() => setModal(null)}
        onConfirm={() => void handleConfirmModal()}
      />
    </div>
  );
}
