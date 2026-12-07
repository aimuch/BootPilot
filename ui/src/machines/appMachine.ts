import type {
  AppSettings,
  BootEntry,
  DiagnosticReport,
  NavTab,
  UpdateCheckResult,
} from "../types";
import type { ErrorCode, StructuredError } from "./errors";

export type ModalAction =
  | { kind: "reboot_to"; entry: BootEntry }
  | { kind: "reboot_firmware" }
  | { kind: "delete"; entry: BootEntry };

export type FirmwareSessionState =
  | { status: "booting"; requestId: number }
  | { status: "elevation_required"; error: StructuredError; requestId: number }
  | { status: "relaunching"; error: StructuredError; requestId: number }
  | { status: "load_error"; error: StructuredError; requestId: number }
  | { status: "ready"; report: DiagnosticReport; requestId: number }
  | { status: "refreshing"; report: DiagnosticReport; requestId: number };

export type MutationState =
  | { status: "idle" }
  | { status: "confirming"; action: ModalAction }
  | { status: "executing"; label: string };

export type UpdateCheckState =
  | { status: "idle" }
  | { status: "checking"; requestId: number }
  | { status: "up_to_date"; info: UpdateCheckResult }
  | { status: "available"; info: UpdateCheckResult }
  | { status: "error"; error: StructuredError };

export type SettingsSyncState =
  | { status: "loading"; settings: AppSettings }
  | { status: "ready"; settings: AppSettings; lastCommitted: AppSettings }
  | {
      status: "saving";
      settings: AppSettings;
      lastCommitted: AppSettings;
      queuedPatch: Partial<AppSettings> | null;
    };

export interface ToastMessage {
  id: number;
  kind: "ok" | "err";
  text: string;
  code?: ErrorCode;
}

export interface TransitionLogEntry {
  seq: number;
  machine: "firmware" | "mutation" | "update" | "settings" | "nav" | "toast";
  event: string;
  from: string;
  to: string;
}

export interface AppMachineState {
  activeTab: NavTab;
  firmware: FirmwareSessionState;
  mutation: MutationState;
  update: UpdateCheckState;
  settingsSync: SettingsSyncState;
  toast: ToastMessage | null;
  nextToastId: number;
  transitionSeq: number;
  recentTransitions: TransitionLogEntry[];
}

export type AppMachineEvent =
  | { type: "TAB_SELECTED"; tab: NavTab }
  | { type: "FIRMWARE_REFRESH_STARTED"; requestId: number }
  | { type: "FIRMWARE_REFRESH_SUCCEEDED"; requestId: number; report: DiagnosticReport }
  | { type: "FIRMWARE_REFRESH_FAILED"; requestId: number; error: StructuredError }
  | { type: "ELEVATION_RELAUNCH_STARTED" }
  | { type: "ELEVATION_RELAUNCH_FAILED"; error: StructuredError }
  | { type: "MUTATION_CONFIRM_OPENED"; action: ModalAction }
  | { type: "MUTATION_CONFIRM_CANCELLED" }
  | { type: "MUTATION_STARTED"; label: string }
  | { type: "MUTATION_FINISHED" }
  | { type: "UPDATE_CHECK_STARTED"; requestId: number }
  | { type: "UPDATE_CHECK_SUCCEEDED"; requestId: number; info: UpdateCheckResult }
  | { type: "UPDATE_CHECK_FAILED"; requestId: number; error: StructuredError }
  | { type: "UPDATE_CHANNEL_CHANGED" }
  | { type: "SETTINGS_LOADED"; settings: AppSettings }
  | { type: "SETTINGS_PATCH_REQUESTED"; patch: Partial<AppSettings> }
  | { type: "SETTINGS_SAVE_SUCCEEDED"; saved: AppSettings }
  | { type: "SETTINGS_SAVE_FAILED" }
  | { type: "SETTINGS_RESET_SUCCEEDED"; defaults: AppSettings }
  | { type: "TOAST_SHOWN"; kind: "ok" | "err"; text: string; code?: ErrorCode }
  | { type: "TOAST_DISMISSED"; id?: number };

const MAX_TRANSITION_LOG = 25;

export function createInitialAppState(defaultSettings: AppSettings): AppMachineState {
  return {
    activeTab: "quick",
    firmware: { status: "booting", requestId: 0 },
    mutation: { status: "idle" },
    update: { status: "idle" },
    settingsSync: { status: "loading", settings: defaultSettings },
    toast: null,
    nextToastId: 1,
    transitionSeq: 0,
    recentTransitions: [],
  };
}

function appendLog(
  state: AppMachineState,
  machine: TransitionLogEntry["machine"],
  event: string,
  from: string,
  to: string
): { transitionSeq: number; recentTransitions: TransitionLogEntry[] } {
  const seq = state.transitionSeq + 1;
  const entry: TransitionLogEntry = { seq, machine, event, from, to };
  const next = [...state.recentTransitions, entry];
  return {
    transitionSeq: seq,
    recentTransitions: next.length > MAX_TRANSITION_LOG ? next.slice(-MAX_TRANSITION_LOG) : next,
  };
}

export function appMachineReducer(
  state: AppMachineState,
  event: AppMachineEvent
): AppMachineState {
  switch (event.type) {
    case "TAB_SELECTED": {
      if (state.activeTab === event.tab) return state;
      return {
        ...state,
        activeTab: event.tab,
        ...appendLog(state, "nav", event.type, state.activeTab, event.tab),
      };
    }

    case "FIRMWARE_REFRESH_STARTED": {
      const from = state.firmware.status;
      const nextFirmware: FirmwareSessionState =
        state.firmware.status === "ready" || state.firmware.status === "refreshing"
          ? { status: "refreshing", report: state.firmware.report, requestId: event.requestId }
          : { status: "booting", requestId: event.requestId };
      return {
        ...state,
        firmware: nextFirmware,
        ...appendLog(state, "firmware", event.type, from, nextFirmware.status),
      };
    }

    case "FIRMWARE_REFRESH_SUCCEEDED": {
      // Drop stale out-of-order responses so slower refreshes never overwrite newer state
      if (event.requestId !== state.firmware.requestId) {
        return state;
      }
      const from = state.firmware.status;
      return {
        ...state,
        firmware: { status: "ready", report: event.report, requestId: event.requestId },
        ...appendLog(state, "firmware", event.type, from, "ready"),
      };
    }

    case "FIRMWARE_REFRESH_FAILED": {
      if (event.requestId !== state.firmware.requestId) {
        return state;
      }
      const from = state.firmware.status;
      // If we already have a loaded report and a background refresh fails, preserve the report
      // and surface the error via toast instead of wiping the dashboard.
      if (state.firmware.status === "refreshing") {
        const toastId = state.nextToastId;
        return {
          ...state,
          firmware: {
            status: "ready",
            report: state.firmware.report,
            requestId: event.requestId,
          },
          toast: {
            id: toastId,
            kind: "err",
            text: event.error.message,
            code: event.error.code,
          },
          nextToastId: toastId + 1,
          ...appendLog(state, "firmware", event.type, from, "ready"),
        };
      }
      const nextFirmware: FirmwareSessionState =
        event.error.code === "elevation_required"
          ? { status: "elevation_required", error: event.error, requestId: event.requestId }
          : { status: "load_error", error: event.error, requestId: event.requestId };
      return {
        ...state,
        firmware: nextFirmware,
        ...appendLog(state, "firmware", event.type, from, nextFirmware.status),
      };
    }

    case "ELEVATION_RELAUNCH_STARTED": {
      if (state.firmware.status !== "elevation_required") {
        return state;
      }
      return {
        ...state,
        firmware: {
          status: "relaunching",
          error: state.firmware.error,
          requestId: state.firmware.requestId,
        },
        ...appendLog(state, "firmware", event.type, "elevation_required", "relaunching"),
      };
    }

    case "ELEVATION_RELAUNCH_FAILED": {
      if (state.firmware.status !== "relaunching") {
        return state;
      }
      const toastId = state.nextToastId;
      return {
        ...state,
        firmware: {
          status: "elevation_required",
          error: state.firmware.error,
          requestId: state.firmware.requestId,
        },
        toast: {
          id: toastId,
          kind: "err",
          text: event.error.message,
          code: event.error.code,
        },
        nextToastId: toastId + 1,
        ...appendLog(state, "firmware", event.type, "relaunching", "elevation_required"),
      };
    }

    case "MUTATION_CONFIRM_OPENED": {
      if (state.mutation.status === "executing") {
        return state;
      }
      const from = state.mutation.status;
      return {
        ...state,
        mutation: { status: "confirming", action: event.action },
        ...appendLog(state, "mutation", event.type, from, "confirming"),
      };
    }

    case "MUTATION_CONFIRM_CANCELLED": {
      if (state.mutation.status !== "confirming") {
        return state;
      }
      return {
        ...state,
        mutation: { status: "idle" },
        ...appendLog(state, "mutation", event.type, "confirming", "idle"),
      };
    }

    case "MUTATION_STARTED": {
      if (state.mutation.status === "executing") {
        return state;
      }
      const from = state.mutation.status;
      return {
        ...state,
        mutation: { status: "executing", label: event.label },
        ...appendLog(state, "mutation", event.type, from, "executing"),
      };
    }

    case "MUTATION_FINISHED": {
      if (state.mutation.status !== "executing") {
        return state;
      }
      return {
        ...state,
        mutation: { status: "idle" },
        ...appendLog(state, "mutation", event.type, "executing", "idle"),
      };
    }

    case "UPDATE_CHECK_STARTED": {
      const from = state.update.status;
      return {
        ...state,
        update: { status: "checking", requestId: event.requestId },
        ...appendLog(state, "update", event.type, from, "checking"),
      };
    }

    case "UPDATE_CHECK_SUCCEEDED": {
      if (state.update.status !== "checking" || state.update.requestId !== event.requestId) {
        return state;
      }
      const nextUpdate: UpdateCheckState = event.info.has_update
        ? { status: "available", info: event.info }
        : { status: "up_to_date", info: event.info };
      return {
        ...state,
        update: nextUpdate,
        ...appendLog(state, "update", event.type, "checking", nextUpdate.status),
      };
    }

    case "UPDATE_CHECK_FAILED": {
      if (state.update.status !== "checking" || state.update.requestId !== event.requestId) {
        return state;
      }
      return {
        ...state,
        update: { status: "error", error: event.error },
        ...appendLog(state, "update", event.type, "checking", "error"),
      };
    }

    case "UPDATE_CHANNEL_CHANGED": {
      if (state.update.status === "idle") return state;
      const from = state.update.status;
      return {
        ...state,
        update: { status: "idle" },
        ...appendLog(state, "update", event.type, from, "idle"),
      };
    }

    case "SETTINGS_LOADED": {
      const from = state.settingsSync.status;
      return {
        ...state,
        settingsSync: {
          status: "ready",
          settings: event.settings,
          lastCommitted: event.settings,
        },
        ...appendLog(state, "settings", event.type, from, "ready"),
      };
    }

    case "SETTINGS_PATCH_REQUESTED": {
      const from = state.settingsSync.status;
      const optimistic: AppSettings = { ...state.settingsSync.settings, ...event.patch };
      const channelChanged =
        "update_channel" in event.patch &&
        event.patch.update_channel !== state.settingsSync.settings.update_channel;
      const nextUpdate = channelChanged ? ({ status: "idle" } as UpdateCheckState) : state.update;

      if (state.settingsSync.status === "saving") {
        // Queue rapid patches serially instead of racing concurrent IPC writes
        const mergedQueue: Partial<AppSettings> = {
          ...(state.settingsSync.queuedPatch ?? {}),
          ...event.patch,
        };
        return {
          ...state,
          update: nextUpdate,
          settingsSync: {
            status: "saving",
            settings: optimistic,
            lastCommitted: state.settingsSync.lastCommitted,
            queuedPatch: mergedQueue,
          },
          ...appendLog(state, "settings", event.type, from, "saving(queued)"),
        };
      }

      const lastCommitted =
        state.settingsSync.status === "ready"
          ? state.settingsSync.lastCommitted
          : state.settingsSync.settings;
      return {
        ...state,
        update: nextUpdate,
        settingsSync: {
          status: "saving",
          settings: optimistic,
          lastCommitted,
          queuedPatch: null,
        },
        ...appendLog(state, "settings", event.type, from, "saving"),
      };
    }

    case "SETTINGS_SAVE_SUCCEEDED": {
      if (state.settingsSync.status !== "saving") {
        return {
          ...state,
          settingsSync: {
            status: "ready",
            settings: event.saved,
            lastCommitted: event.saved,
          },
        };
      }
      if (state.settingsSync.queuedPatch) {
        const nextOptimistic: AppSettings = {
          ...event.saved,
          ...state.settingsSync.queuedPatch,
        };
        return {
          ...state,
          settingsSync: {
            status: "saving",
            settings: nextOptimistic,
            lastCommitted: event.saved,
            queuedPatch: null,
          },
          ...appendLog(state, "settings", event.type, "saving(queued)", "saving(flushing)"),
        };
      }
      return {
        ...state,
        settingsSync: {
          status: "ready",
          settings: event.saved,
          lastCommitted: event.saved,
        },
        ...appendLog(state, "settings", event.type, "saving", "ready"),
      };
    }

    case "SETTINGS_SAVE_FAILED": {
      if (state.settingsSync.status !== "saving") {
        return state;
      }
      return {
        ...state,
        settingsSync: {
          status: "ready",
          settings: state.settingsSync.lastCommitted,
          lastCommitted: state.settingsSync.lastCommitted,
        },
        ...appendLog(state, "settings", event.type, "saving", "ready(rolled_back)"),
      };
    }

    case "SETTINGS_RESET_SUCCEEDED": {
      const from = state.settingsSync.status;
      return {
        ...state,
        update: { status: "idle" },
        settingsSync: {
          status: "ready",
          settings: event.defaults,
          lastCommitted: event.defaults,
        },
        ...appendLog(state, "settings", event.type, from, "ready(reset)"),
      };
    }

    case "TOAST_SHOWN": {
      const id = state.nextToastId;
      return {
        ...state,
        toast: { id, kind: event.kind, text: event.text, code: event.code },
        nextToastId: id + 1,
      };
    }

    case "TOAST_DISMISSED": {
      if (!state.toast) return state;
      if (event.id !== undefined && state.toast.id !== event.id) return state;
      return {
        ...state,
        toast: null,
      };
    }
  }
}

/**
 * Derive the current allowed high-level transitions for DX/AX introspection.
 */
export function describeAppSnapshot(state: AppMachineState) {
  const report =
    state.firmware.status === "ready" || state.firmware.status === "refreshing"
      ? state.firmware.report
      : null;

  const allowedActions: string[] = [];
  if (state.firmware.status === "elevation_required") {
    allowedActions.push("relaunch_elevated", "retry_refresh", "open_settings");
  } else if (state.firmware.status === "load_error") {
    allowedActions.push("retry_refresh", "open_settings");
  } else if (state.firmware.status === "ready" && state.mutation.status === "idle") {
    allowedActions.push(
      "refresh",
      "switch_os",
      "set_boot_next",
      "set_boot_order",
      "reboot_firmware",
      "export_backup",
      "update_settings"
    );
  } else if (state.mutation.status === "confirming") {
    allowedActions.push("confirm_modal", "cancel_modal");
  }

  return {
    activeTab: state.activeTab,
    firmwareStatus: state.firmware.status,
    firmwareErrorCode:
      state.firmware.status === "elevation_required" ||
      state.firmware.status === "relaunching" ||
      state.firmware.status === "load_error"
        ? state.firmware.error.code
        : null,
    mutationStatus: state.mutation.status,
    updateStatus: state.update.status,
    settingsStatus: state.settingsSync.status,
    settings: state.settingsSync.settings,
    hostOs: report?.state.host_os ?? null,
    backend: report?.state.backend_name ?? null,
    entryCount: report?.state.entries.length ?? 0,
    issueCount: report?.issues.length ?? 0,
    allowedActions,
    recentTransitions: state.recentTransitions,
  };
}
