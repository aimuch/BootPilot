import type { BackupDiff, BackupPayload, RestoreResult } from "../types";
import type { StructuredError } from "./errors";

export type BackupWorkflowState =
  | { status: "empty" }
  | { status: "loading_file"; fileName: string }
  | { status: "loaded"; fileName: string; payload: BackupPayload; diff: BackupDiff }
  | {
      status: "restoring";
      fileName: string;
      payload: BackupPayload;
      diff: BackupDiff;
      dryRun: boolean;
    }
  | {
      status: "restored";
      fileName: string;
      payload: BackupPayload;
      diff: BackupDiff;
      result: RestoreResult;
    }
  | {
      status: "error";
      error: StructuredError;
      fileName?: string;
      payload?: BackupPayload;
      diff?: BackupDiff;
    };

export type BackupWorkflowEvent =
  | { type: "FILE_SELECTED"; fileName: string }
  | { type: "FILE_LOADED"; fileName: string; payload: BackupPayload; diff: BackupDiff }
  | { type: "FILE_FAILED"; fileName: string; error: StructuredError }
  | { type: "RESTORE_STARTED"; dryRun: boolean }
  | { type: "RESTORE_SUCCEEDED"; diff: BackupDiff; result: RestoreResult }
  | { type: "RESTORE_FAILED"; error: StructuredError }
  | { type: "RESET" };

export const INITIAL_BACKUP_STATE: BackupWorkflowState = { status: "empty" };

export function backupWorkflowReducer(
  state: BackupWorkflowState,
  event: BackupWorkflowEvent
): BackupWorkflowState {
  switch (event.type) {
    case "FILE_SELECTED":
      return { status: "loading_file", fileName: event.fileName };

    case "FILE_LOADED":
      return {
        status: "loaded",
        fileName: event.fileName,
        payload: event.payload,
        diff: event.diff,
      };

    case "FILE_FAILED":
      return {
        status: "error",
        fileName: event.fileName,
        error: event.error,
      };

    case "RESTORE_STARTED": {
      if (state.status === "loaded" || state.status === "restored") {
        return {
          status: "restoring",
          fileName: state.fileName,
          payload: state.payload,
          diff: state.diff,
          dryRun: event.dryRun,
        };
      }
      if (state.status === "error" && state.payload && state.diff && state.fileName) {
        return {
          status: "restoring",
          fileName: state.fileName,
          payload: state.payload,
          diff: state.diff,
          dryRun: event.dryRun,
        };
      }
      return state;
    }

    case "RESTORE_SUCCEEDED": {
      if (state.status !== "restoring") return state;
      return {
        status: "restored",
        fileName: state.fileName,
        payload: state.payload,
        diff: event.diff,
        result: event.result,
      };
    }

    case "RESTORE_FAILED": {
      if (state.status !== "restoring") {
        return { status: "error", error: event.error };
      }
      return {
        status: "error",
        error: event.error,
        fileName: state.fileName,
        payload: state.payload,
        diff: state.diff,
      };
    }

    case "RESET":
      return INITIAL_BACKUP_STATE;
  }
}
