import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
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

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("quick");
  const [report, setReport] = useState<DiagnosticReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [modal, setModal] = useState<ModalAction | null>(null);

  const showToast = (kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const diag = await api.diagnose();
      setReport(diag);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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

  return (
    <div className="flex h-screen overflow-hidden bg-slate-950 text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        state={report?.state ?? null}
        loading={loading}
        onRefresh={() => void refresh()}
      />

      <main className="flex-1 overflow-y-auto p-6 lg:p-8">
        {toast && (
          <div
            className={`mb-5 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm ${
              toast.kind === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            {toast.kind === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{toast.text}</span>
          </div>
        )}

        {!report ? (
          <div className="flex h-64 items-center justify-center text-sm text-slate-400">
            正在读取主板 UEFI NVRAM 状态...
          </div>
        ) : (
          <div className="mx-auto max-w-5xl">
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
                    "已清除 BootNext"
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
        confirmLabel={
          modal?.kind === "delete"
            ? "确认删除"
            : "确认立即重启"
        }
        onCancel={() => setModal(null)}
        onConfirm={() => void handleConfirmModal()}
      />
    </div>
  );
}
