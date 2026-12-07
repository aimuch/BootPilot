export type ErrorCode =
  | "invalid_boot_id"
  | "entry_not_found"
  | "ambiguous_target"
  | "cannot_delete_current"
  | "elevation_required"
  | "elevation_cancelled"
  | "unsupported"
  | "command_failed"
  | "parse_error"
  | "io_error"
  | "json_error"
  | "settings_error"
  | "autostart_error"
  | "backup_error"
  | "cli_install_error"
  | "invalid_url"
  | "network_error"
  | "unknown";

export interface StructuredError {
  code: ErrorCode;
  message: string;
  recoverable: boolean;
  hint: string | null;
}

export const KNOWN_ERROR_CODES: readonly ErrorCode[] = [
  "invalid_boot_id",
  "entry_not_found",
  "ambiguous_target",
  "cannot_delete_current",
  "elevation_required",
  "elevation_cancelled",
  "unsupported",
  "command_failed",
  "parse_error",
  "io_error",
  "json_error",
  "settings_error",
  "autostart_error",
  "backup_error",
  "cli_install_error",
  "invalid_url",
  "network_error",
  "unknown",
] as const;

const KNOWN_CODES: ReadonlySet<string> = new Set<ErrorCode>(KNOWN_ERROR_CODES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function createStructuredError(
  code: ErrorCode,
  message: string,
  options?: { recoverable?: boolean; hint?: string | null }
): StructuredError {
  return {
    code,
    message,
    recoverable: options?.recoverable ?? (code === "elevation_required" || code === "elevation_cancelled"),
    hint: options?.hint ?? null,
  };
}

/**
 * Normalize any Tauri IPC ErrorPayload, Error instance, or legacy string into a typed StructuredError.
 * Structured IPC errors preserve their exact Rust `OsBootError::code()` with zero substring guessing.
 */
export function normalizeError(raw: unknown): StructuredError {
  if (isRecord(raw) && typeof raw.code === "string" && typeof raw.message === "string") {
    const code: ErrorCode = KNOWN_CODES.has(raw.code) ? (raw.code as ErrorCode) : "unknown";
    return {
      code,
      message: raw.message,
      recoverable: typeof raw.recoverable === "boolean" ? raw.recoverable : false,
      hint: typeof raw.hint === "string" ? raw.hint : null,
    };
  }

  if (raw instanceof Error) {
    // Check if an Error carries a structured cause/code property (e.g., browser mock errors)
    const maybeCode = (raw as Error & { code?: unknown }).code;
    if (typeof maybeCode === "string" && KNOWN_CODES.has(maybeCode)) {
      return createStructuredError(maybeCode as ErrorCode, raw.message);
    }
    if (raw.name === "SyntaxError") {
      return createStructuredError("json_error", raw.message, { recoverable: true });
    }
    if (raw.name === "TypeError" && raw.message.toLowerCase().includes("fetch")) {
      return createStructuredError("network_error", raw.message, { recoverable: true });
    }
    return createStructuredError("unknown", raw.message);
  }

  if (typeof raw === "string") {
    return createStructuredError("unknown", raw);
  }

  return createStructuredError("unknown", String(raw));
}
