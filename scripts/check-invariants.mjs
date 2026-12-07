#!/usr/bin/env node
/**
 * Executable architectural, security, contract, and AX invariants for BootPilot.
 * Replaces unstructured prose rules with fast, deterministic CI checks.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const readJson = (rel) => JSON.parse(read(rel));

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failures.push({ name, message: err instanceof Error ? err.message : String(err) });
    console.error(`  FAIL  ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function walkFiles(dir, extFilter, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "target", "dist", ".test-dist", ".git"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, extFilter, out);
    } else if (extFilter(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

console.log("Running BootPilot executable invariants...\n");

// 1. Version parity across workspace manifests
check("version-parity: Cargo.toml, tauri.conf.json, ui/package.json, ui/package-lock.json", () => {
  const cargoToml = read("Cargo.toml");
  const cargoVer = cargoToml.match(/\[workspace\.package\][\s\S]*?^version\s*=\s*"([^"]+)"/m)?.[1];
  assert.ok(cargoVer, "Missing [workspace.package] version in Cargo.toml");

  const tauriConf = readJson("src-tauri/tauri.conf.json");
  const uiPkg = readJson("ui/package.json");
  const uiLock = readJson("ui/package-lock.json");

  assert.equal(tauriConf.version, cargoVer, `tauri.conf.json version (${tauriConf.version}) != Cargo.toml (${cargoVer})`);
  assert.equal(uiPkg.version, cargoVer, `ui/package.json version (${uiPkg.version}) != Cargo.toml (${cargoVer})`);
  assert.equal(uiLock.version, cargoVer, `ui/package-lock.json version (${uiLock.version}) != Cargo.toml (${cargoVer})`);
  assert.equal(
    uiLock.packages?.[""]?.version,
    cargoVer,
    `ui/package-lock.json packages[""].version (${uiLock.packages?.[""]?.version}) != Cargo.toml (${cargoVer})`
  );
});

// 2. Rust OsBootError::code() <-> TypeScript ErrorCode / KNOWN_ERROR_CODES parity
check("error-contract: every Rust OsBootError::code() exists in ui/src/machines/errors.ts", () => {
  const modelRs = read("crates/bootpilot-core/src/model.rs");
  const codeFn = modelRs.match(/pub fn code\(&self\) -> &'static str \{([\s\S]*?)\n    \}/)?.[1];
  assert.ok(codeFn, "Could not locate OsBootError::code() in model.rs");
  const rustCodes = [...codeFn.matchAll(/=>\s*"([a-z0-9_]+)"/g)].map((m) => m[1]);
  assert.ok(rustCodes.length >= 10, `Expected >= 10 Rust error codes, found ${rustCodes.length}`);

  const errorsTs = read("ui/src/machines/errors.ts");
  const unionBlock = errorsTs.match(/export type ErrorCode\s*=([\s\S]*?);/)?.[1];
  assert.ok(unionBlock, "Could not locate ErrorCode union in ui/src/machines/errors.ts");
  const unionCodes = new Set([...unionBlock.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]));

  const knownBlock =
    errorsTs.match(/KNOWN_ERROR_CODES[\s\S]*?=\s*\[([\s\S]*?)\]/)?.[1] ??
    errorsTs.match(/const KNOWN_CODES[\s\S]*?new Set<ErrorCode>\(\[([\s\S]*?)\]\)/)?.[1];
  assert.ok(knownBlock, "Could not locate KNOWN_ERROR_CODES / KNOWN_CODES in ui/src/machines/errors.ts");
  const tsCodes = new Set([...knownBlock.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]));

  const missingInRuntime = rustCodes.filter((c) => !tsCodes.has(c));
  const missingInUnion = rustCodes.filter((c) => !unionCodes.has(c));
  const unionDrift = [...unionCodes].filter((c) => !tsCodes.has(c));
  assert.deepEqual(missingInRuntime, [], `Rust error codes missing from TS KNOWN_ERROR_CODES: ${missingInRuntime.join(", ")}`);
  assert.deepEqual(missingInUnion, [], `Rust error codes missing from TS ErrorCode union: ${missingInUnion.join(", ")}`);
  assert.deepEqual(unionDrift, [], `TS ErrorCode variants missing from runtime KNOWN_ERROR_CODES: ${unionDrift.join(", ")}`);
});

// 3. Tauri IPC command registration <-> ui/src/api.ts parity
check("ipc-parity: src-tauri generate_handler! matches ui/src/api.ts calls", () => {
  const libRs = read("src-tauri/src/lib.rs");
  const handlerBlock = libRs.match(/tauri::generate_handler!\[([\s\S]*?)\]/)?.[1];
  assert.ok(handlerBlock, "Could not locate tauri::generate_handler![] in src-tauri/src/lib.rs");
  const rustCmds = new Set(
    handlerBlock
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^[a-z_][a-z0-9_]*$/.test(s))
  );

  const apiTs = read("ui/src/api.ts");
  const tsCmds = new Set([...apiTs.matchAll(/\bcall(?:<[^>]+>)?\(\s*"([a-z0-9_]+)"/g)].map((m) => m[1]));

  const missingInRust = [...tsCmds].filter((c) => !rustCmds.has(c));
  const unusedInTs = [...rustCmds].filter((c) => !tsCmds.has(c));
  assert.deepEqual(missingInRust, [], `UI calls unregistered Tauri commands: ${missingInRust.join(", ")}`);
  assert.deepEqual(unusedInTs, [], `Registered Tauri commands not wired in ui/src/api.ts: ${unusedInTs.join(", ")}`);
});

// 4. No fragile error string-sniffing regression in UI
check("no-error-string-sniffing: UI uses structured error codes instead of substring heuristics", () => {
  const uiFiles = walkFiles(path.join(ROOT, "ui/src"), (n) => n.endsWith(".ts") || n.endsWith(".tsx"));
  for (const file of uiFiles) {
    const text = fs.readFileSync(file, "utf8");
    assert.ok(
      !text.includes("function isElevationError"),
      `Forbidden string-sniffing helper isElevationError found in ${path.relative(ROOT, file)}`
    );
  }
});

// 5. AX observability attributes & unique data-testid per component
check("ax-observability: root data-bp-* attributes present and zero duplicate data-testid", () => {
  const appTsx = read("ui/src/App.tsx");
  for (const attr of [
    "data-bp-firmware-state",
    "data-bp-mutation-state",
    "data-bp-allowed-actions",
    "__BOOTPILOT_DEBUG__",
  ]) {
    assert.ok(appTsx.includes(attr), `Missing AX observability hook '${attr}' in ui/src/App.tsx`);
  }

  const tsxFiles = walkFiles(path.join(ROOT, "ui/src"), (n) => n.endsWith(".tsx"));
  for (const file of tsxFiles) {
    const text = fs.readFileSync(file, "utf8");
    const seen = new Set();
    for (const m of text.matchAll(/data-testid=(?:"([^"]+)"|\{`([^`]+)`\})/g)) {
      const id = m[1] ?? m[2];
      assert.ok(
        !seen.has(id),
        `Duplicate data-testid='${id}' in ${path.relative(ROOT, file)}`
      );
      seen.add(id);
    }
  }
});

// 6. Security: no plaintext password piping into sudo -S
check("security-no-plaintext-sudo: no pipe into sudo -S in code or scripts", () => {
  const files = [
    ...walkFiles(path.join(ROOT, "crates"), (n) => n.endsWith(".rs")),
    ...walkFiles(path.join(ROOT, "src-tauri/src"), (n) => n.endsWith(".rs")),
    ...walkFiles(path.join(ROOT, "scripts"), (n) => n.endsWith(".sh") || n.endsWith(".ps1")),
  ];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    assert.ok(
      !/\|\s*sudo\s+-S\b/.test(text),
      `Plaintext password pipe into 'sudo -S' forbidden in ${path.relative(ROOT, file)}`
    );
  }
});

// 7. Linux locale-safe sudo -n -> pkexec fallback
check("linux-sudo-locale: linux.rs sets LC_ALL=C on sudo -n", () => {
  const linuxRs = read("crates/bootpilot-core/src/platform/linux.rs");
  assert.ok(
    linuxRs.includes('.env("LC_ALL", "C")'),
    "linux.rs must set LC_ALL=C on sudo -n so non-English locales trigger pkexec fallback"
  );
});

// 8. Windows AdjustTokenPrivileges checks ERROR_NOT_ALL_ASSIGNED
check("windows-privilege-check: windows.rs checks ERROR_NOT_ALL_ASSIGNED", () => {
  const winRs = read("crates/bootpilot-core/src/platform/windows.rs");
  assert.ok(
    winRs.includes("ERROR_NOT_ALL_ASSIGNED"),
    "windows.rs must check ERROR_NOT_ALL_ASSIGNED after AdjustTokenPrivileges"
  );
});

// 9. Windows UAC application manifest completeness
check("windows-manifest: build.rs embeds requireAdministrator, Common-Controls, PerMonitorV2, longPathAware", () => {
  const buildRs = read("src-tauri/build.rs");
  for (const token of [
    'level="requireAdministrator"',
    "Microsoft.Windows.Common-Controls",
    "PerMonitorV2",
    "longPathAware",
  ]) {
    assert.ok(buildRs.includes(token), `src-tauri/build.rs manifest missing '${token}'`);
  }
});

// 10. Sidecar externalBin stays isolated in tauri.bundle.conf.json (not base tauri.conf.json)
check("bundle-config-boundary: externalBin isolated in tauri.bundle.conf.json", () => {
  const baseConf = readJson("src-tauri/tauri.conf.json");
  assert.equal(
    baseConf.bundle?.externalBin,
    undefined,
    "Base src-tauri/tauri.conf.json must not declare externalBin (breaks fresh cargo test checkouts)"
  );

  const bundleConf = readJson("src-tauri/tauri.bundle.conf.json");
  assert.ok(
    Array.isArray(bundleConf.bundle?.externalBin) &&
      bundleConf.bundle.externalBin.includes("binaries/bootpilot"),
    "tauri.bundle.conf.json must include binaries/bootpilot in bundle.externalBin"
  );
  assert.equal(bundleConf.bundle?.windows?.nsis?.installerHooks, "./windows/hooks.nsh");
  assert.ok(bundleConf.bundle?.windows?.wix?.componentRefs?.includes("BootPilotPathEnv"));
});

// 11. Windows installer PATH hooks safety (no NSIS 1024-char ReadRegStr truncation)
check("windows-installer-path-safety: NSIS avoids ReadRegStr truncation and WiX references INSTALLDIR", () => {
  const nsh = read("src-tauri/windows/hooks.nsh");
  assert.ok(nsh.includes("NSIS_HOOK_POSTINSTALL"), "hooks.nsh missing NSIS_HOOK_POSTINSTALL");
  assert.ok(nsh.includes("NSIS_HOOK_POSTUNINSTALL"), "hooks.nsh missing NSIS_HOOK_POSTUNINSTALL");
  assert.ok(
    !/\bReadRegStr\b/i.test(nsh),
    "hooks.nsh must not use ReadRegStr (truncates Windows PATH > 1024 chars)"
  );

  const wxs = read("src-tauri/windows/path-fragment.wxs");
  assert.ok(wxs.includes('DirectoryRef Id="INSTALLDIR"'), "path-fragment.wxs missing INSTALLDIR");
  assert.ok(wxs.includes('Component Id="BootPilotPathEnv"'), "path-fragment.wxs missing BootPilotPathEnv");
});

// 12. Rust snake_case enum variants <-> TypeScript union parity
check("enum-parity: Rust model enums (OsKind, HealthStatus, GrubMode, RtcMode) match ui/src/types.ts", () => {
  const modelRs = read("crates/bootpilot-core/src/model.rs");
  const typesTs = read("ui/src/types.ts");
  const toSnake = (name) =>
    name
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .toLowerCase();

  for (const enumName of ["OsKind", "HealthStatus", "GrubMode", "RtcMode"]) {
    const rustBlock = modelRs.match(new RegExp(`pub enum ${enumName}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1];
    assert.ok(rustBlock, `Could not locate pub enum ${enumName} in model.rs`);
    const rustVariants = [...rustBlock.matchAll(/^\s*([A-Z][A-Za-z0-9]*)\s*,/gm)].map((m) => toSnake(m[1]));

    const tsBlock = typesTs.match(new RegExp(`export type ${enumName}\\s*=([\\s\\S]*?);`))?.[1];
    assert.ok(tsBlock, `Could not locate export type ${enumName} in ui/src/types.ts`);
    const tsVariants = [...tsBlock.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);

    assert.deepEqual(
      [...rustVariants].sort(),
      [...tsVariants].sort(),
      `${enumName} Rust variants [${rustVariants.join(", ")}] != TS union [${tsVariants.join(", ")}]`
    );
  }
});

console.log(`\n${passed} passed, ${failures.length} failed.`);
if (failures.length > 0) {
  process.exit(1);
}
