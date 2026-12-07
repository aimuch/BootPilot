import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  appMachineReducer,
  createInitialAppState,
  describeAppSnapshot,
} from "../.test-dist/machines/appMachine.js";
import {
  backupWorkflowReducer,
  INITIAL_BACKUP_STATE,
} from "../.test-dist/machines/backupMachine.js";
import {
  bootOrderReducer,
  createInitialBootOrderState,
} from "../.test-dist/machines/bootOrderMachine.js";
import {
  createStructuredError,
  KNOWN_ERROR_CODES,
  normalizeError,
} from "../.test-dist/machines/errors.js";
import { DEFAULT_SETTINGS } from "../.test-dist/types.js";

const mockReport = {
  state: {
    backend_name: "mock",
    host_os: "linux",
    is_mock: true,
    boot_current: "0000",
    boot_next: null,
    boot_order: ["0000", "0003"],
    timeout_seconds: 1,
    firmware_reboot_supported: true,
    entries: [
      {
        id: "0000",
        label: "Ubuntu",
        os_kind: "ubuntu",
        active: true,
        partition_uuid: null,
        partition_number: 1,
        efi_path: "\\EFI\\UBUNTU\\SHIMX64.EFI",
        raw_device_path: null,
        raw_load_option_b64: null,
        health: "healthy",
        health_detail: null,
      },
      {
        id: "0003",
        label: "Windows Boot Manager",
        os_kind: "windows",
        active: true,
        partition_uuid: null,
        partition_number: 1,
        efi_path: "\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI",
        raw_device_path: null,
        raw_load_option_b64: null,
        health: "healthy",
        health_detail: null,
      },
    ],
  },
  healthy_count: 2,
  orphaned_count: 0,
  missing_efi_count: 0,
  issues: [],
  grub: {
    available: true,
    mode: "pure_single_os",
    timeout_style: "hidden",
    timeout: "0",
    disable_os_prober: "true",
    detail: "ok",
  },
  rtc: { supported: true, mode: "utc", detail: "ok" },
  fast_startup: { supported: false, enabled: null, detail: "n/a" },
  privilege: {
    host_os: "linux",
    is_elevated: false,
    passwordless_configured: true,
    current_user: "andy",
    detail: "ok",
    setup_hint: null,
  },
};

describe("Structured Error Normalization", () => {
  it("preserves exact Rust ErrorPayload codes without string heuristics", () => {
    const err = normalizeError({
      code: "elevation_required",
      message: "Admin needed",
      recoverable: true,
      hint: "Run as admin",
    });
    assert.equal(err.code, "elevation_required");
    assert.equal(err.recoverable, true);
    assert.equal(err.hint, "Run as admin");
  });

  it("preserves every registered KNOWN_ERROR_CODES value without falling back to unknown", () => {
    assert.ok(KNOWN_ERROR_CODES.length >= 15);
    for (const code of KNOWN_ERROR_CODES) {
      const err = normalizeError({
        code,
        message: `msg:${code}`,
        recoverable: true,
        hint: `hint:${code}`,
      });
      assert.equal(err.code, code);
      assert.equal(err.message, `msg:${code}`);
      assert.equal(err.recoverable, true);
      assert.equal(err.hint, `hint:${code}`);
    }
  });

  it("classifies unknown codes safely without crashing", () => {
    const err = normalizeError({ code: "future_error_code", message: "boom" });
    assert.equal(err.code, "unknown");
    assert.equal(err.message, "boom");
  });
});

describe("App State Machine (Firmware + Mutation + Settings + Update)", () => {
  it("ignores stale out-of-order firmware responses via requestId", () => {
    let st = createInitialAppState(DEFAULT_SETTINGS);
    st = appMachineReducer(st, { type: "FIRMWARE_REFRESH_STARTED", requestId: 1 });
    st = appMachineReducer(st, { type: "FIRMWARE_REFRESH_STARTED", requestId: 2 });

    // Stale request 1 fails after request 2 started -> MUST be ignored
    st = appMachineReducer(st, {
      type: "FIRMWARE_REFRESH_FAILED",
      requestId: 1,
      error: createStructuredError("elevation_required", "stale error"),
    });
    assert.equal(st.firmware.status, "booting");

    // Request 2 succeeds -> transitions cleanly to ready
    st = appMachineReducer(st, {
      type: "FIRMWARE_REFRESH_SUCCEEDED",
      requestId: 2,
      report: mockReport,
    });
    assert.equal(st.firmware.status, "ready");
  });

  it("routes elevation_required vs load_error deterministically by error.code", () => {
    let st = createInitialAppState(DEFAULT_SETTINGS);
    st = appMachineReducer(st, { type: "FIRMWARE_REFRESH_STARTED", requestId: 1 });
    st = appMachineReducer(st, {
      type: "FIRMWARE_REFRESH_FAILED",
      requestId: 1,
      error: createStructuredError("elevation_required", "need admin"),
    });
    assert.equal(st.firmware.status, "elevation_required");

    // Relaunch -> failure returns to elevation_required with error toast
    st = appMachineReducer(st, { type: "ELEVATION_RELAUNCH_STARTED" });
    assert.equal(st.firmware.status, "relaunching");
    st = appMachineReducer(st, {
      type: "ELEVATION_RELAUNCH_FAILED",
      error: createStructuredError("elevation_cancelled", "UAC cancelled"),
    });
    assert.equal(st.firmware.status, "elevation_required");
    assert.equal(st.toast?.code, "elevation_cancelled");

    // Non-elevation error goes to load_error
    st = appMachineReducer(st, { type: "FIRMWARE_REFRESH_STARTED", requestId: 2 });
    st = appMachineReducer(st, {
      type: "FIRMWARE_REFRESH_FAILED",
      requestId: 2,
      error: createStructuredError("unsupported", "Legacy BIOS"),
    });
    assert.equal(st.firmware.status, "load_error");
  });

  it("preserves existing dashboard report if a background refresh fails", () => {
    let st = createInitialAppState(DEFAULT_SETTINGS);
    st = appMachineReducer(st, { type: "FIRMWARE_REFRESH_STARTED", requestId: 1 });
    st = appMachineReducer(st, {
      type: "FIRMWARE_REFRESH_SUCCEEDED",
      requestId: 1,
      report: mockReport,
    });
    st = appMachineReducer(st, { type: "FIRMWARE_REFRESH_STARTED", requestId: 2 });
    assert.equal(st.firmware.status, "refreshing");
    st = appMachineReducer(st, {
      type: "FIRMWARE_REFRESH_FAILED",
      requestId: 2,
      error: createStructuredError("command_failed", "temporary glitch"),
    });
    assert.equal(st.firmware.status, "ready");
    assert.equal(st.toast?.kind, "err");
  });

  it("blocks modal opening and concurrent mutations while executing", () => {
    let st = createInitialAppState(DEFAULT_SETTINGS);
    st = appMachineReducer(st, { type: "MUTATION_STARTED", label: "set_boot_order" });
    assert.equal(st.mutation.status, "executing");

    st = appMachineReducer(st, {
      type: "MUTATION_CONFIRM_OPENED",
      action: { kind: "reboot_firmware" },
    });
    assert.equal(st.mutation.status, "executing");

    st = appMachineReducer(st, { type: "MUTATION_FINISHED" });
    assert.equal(st.mutation.status, "idle");
  });

  it("serializes rapid settings toggles without losing queued patches or clobbering rollbacks", () => {
    let st = createInitialAppState(DEFAULT_SETTINGS);
    st = appMachineReducer(st, { type: "SETTINGS_LOADED", settings: DEFAULT_SETTINGS });

    // Rapid toggle 1 + rapid toggle 2 before toggle 1 resolves
    st = appMachineReducer(st, {
      type: "SETTINGS_PATCH_REQUESTED",
      patch: { theme_mode: "light" },
    });
    st = appMachineReducer(st, {
      type: "SETTINGS_PATCH_REQUESTED",
      patch: { accent_color: "emerald" },
    });

    assert.equal(st.settingsSync.status, "saving");
    assert.equal(st.settingsSync.settings.theme_mode, "light");
    assert.equal(st.settingsSync.settings.accent_color, "emerald");
    assert.deepEqual(st.settingsSync.queuedPatch, { accent_color: "emerald" });

    // Toggle 1 commits -> queued toggle 2 stays in saving(flushing)
    st = appMachineReducer(st, {
      type: "SETTINGS_SAVE_SUCCEEDED",
      saved: { ...DEFAULT_SETTINGS, theme_mode: "light" },
    });
    assert.equal(st.settingsSync.status, "saving");
    assert.equal(st.settingsSync.settings.accent_color, "emerald");
    assert.equal(st.settingsSync.queuedPatch, null);

    // Toggle 2 commits -> ready
    st = appMachineReducer(st, {
      type: "SETTINGS_SAVE_SUCCEEDED",
      saved: { ...DEFAULT_SETTINGS, theme_mode: "light", accent_color: "emerald" },
    });
    assert.equal(st.settingsSync.status, "ready");
    assert.equal(st.settingsSync.settings.theme_mode, "light");
    assert.equal(st.settingsSync.settings.accent_color, "emerald");
  });

  it("invalidates stale update status when update channel changes", () => {
    let st = createInitialAppState(DEFAULT_SETTINGS);
    st = appMachineReducer(st, { type: "SETTINGS_LOADED", settings: DEFAULT_SETTINGS });
    st = appMachineReducer(st, { type: "UPDATE_CHECK_STARTED", requestId: 1 });
    st = appMachineReducer(st, {
      type: "UPDATE_CHECK_SUCCEEDED",
      requestId: 1,
      info: {
        current_version: "0.1.2",
        latest_version: "0.2.0",
        has_update: true,
        release_url: "https://github.com/aimuch/BootPilot/releases/tag/v0.2.0",
        download_url: null,
        download_name: null,
        published_at: null,
        notes: "",
        prerelease: false,
      },
    });
    assert.equal(st.update.status, "available");

    st = appMachineReducer(st, {
      type: "SETTINGS_PATCH_REQUESTED",
      patch: { update_channel: "prerelease" },
    });
    assert.equal(st.update.status, "idle");
  });

  it("produces an accurate AX debug snapshot with allowedActions and transition ring buffer", () => {
    let st = createInitialAppState(DEFAULT_SETTINGS);
    st = appMachineReducer(st, { type: "FIRMWARE_REFRESH_STARTED", requestId: 1 });
    st = appMachineReducer(st, {
      type: "FIRMWARE_REFRESH_SUCCEEDED",
      requestId: 1,
      report: mockReport,
    });
    const snap = describeAppSnapshot(st);
    assert.equal(snap.firmwareStatus, "ready");
    assert.equal(snap.entryCount, 2);
    assert.ok(snap.allowedActions.includes("switch_os"));
    assert.equal(snap.recentTransitions.length, 2);
  });
});

describe("BootOrder Draft State Machine", () => {
  it("preserves unsaved user reordering across background backend refreshes", () => {
    let st = createInitialBootOrderState(["0000", "0003", "0001"], 1);
    assert.equal(st.status, "synced");

    st = bootOrderReducer(st, { type: "PINNED_DEFAULT", id: "0003" });
    assert.equal(st.status, "dirty");
    assert.deepEqual(st.draftOrder, ["0003", "0000", "0001"]);

    // Background refresh arrives (e.g. tray refresh or toggling active state) -> MUST NOT clobber draft!
    st = bootOrderReducer(st, {
      type: "BACKEND_SYNCED",
      order: ["0000", "0003", "0001"],
      validEntryIds: ["0000", "0003", "0001"],
      timeoutSeconds: 1,
    });
    assert.equal(st.status, "dirty");
    assert.deepEqual(st.draftOrder, ["0003", "0000", "0001"]);

    // Save -> aborted save returns cleanly to dirty so user can retry
    st = bootOrderReducer(st, { type: "SAVE_STARTED" });
    assert.equal(st.status, "saving");
    st = bootOrderReducer(st, { type: "SAVE_ABORTED" });
    assert.equal(st.status, "dirty");

    // Save succeeds -> backend syncs matching order -> synced
    st = bootOrderReducer(st, { type: "SAVE_STARTED" });
    st = bootOrderReducer(st, {
      type: "BACKEND_SYNCED",
      order: ["0003", "0000", "0001"],
      validEntryIds: ["0000", "0003", "0001"],
      timeoutSeconds: 1,
    });
    assert.equal(st.status, "synced");
  });
});

describe("Backup & Restore Workflow State Machine", () => {
  it("transitions cleanly through loading -> loaded -> restoring -> error (preserving payload for retry) -> restored", () => {
    const payload = {
      schema_version: 1,
      created_at: "2026-12-06T00:00:00Z",
      host_os: "linux",
      boot_order: ["0000", "0003"],
      timeout_seconds: 1,
      entries: mockReport.state.entries,
    };
    const diff = {
      missing_entries: [],
      existing_entries: mockReport.state.entries,
      order_changed: false,
      current_order: ["0000", "0003"],
      backup_order: ["0000", "0003"],
    };

    let st = INITIAL_BACKUP_STATE;
    st = backupWorkflowReducer(st, { type: "FILE_SELECTED", fileName: "snap.json" });
    assert.equal(st.status, "loading_file");

    st = backupWorkflowReducer(st, {
      type: "FILE_LOADED",
      fileName: "snap.json",
      payload,
      diff,
    });
    assert.equal(st.status, "loaded");

    st = backupWorkflowReducer(st, { type: "RESTORE_STARTED", dryRun: true });
    assert.equal(st.status, "restoring");

    // Failed restore preserves payload & diff so user can retry without re-picking file
    st = backupWorkflowReducer(st, {
      type: "RESTORE_FAILED",
      error: createStructuredError("elevation_required", "need sudo"),
    });
    assert.equal(st.status, "error");
    assert.equal(st.payload?.schema_version, 1);

    // Retry succeeds cleanly
    st = backupWorkflowReducer(st, { type: "RESTORE_STARTED", dryRun: true });
    assert.equal(st.status, "restoring");
    st = backupWorkflowReducer(st, {
      type: "RESTORE_SUCCEEDED",
      diff,
      result: {
        dry_run: true,
        restored_ids: [],
        skipped_ids: ["0000", "0003"],
        order_updated: false,
        warnings: [],
      },
    });
    assert.equal(st.status, "restored");
  });
});
