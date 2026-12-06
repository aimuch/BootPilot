import type { UpdateChannel, UpdateCheckResult } from "./types";

const REPO_API = "https://api.github.com/repos/aimuch/BootPilot/releases";

interface GitHubAsset {
  name: string;
  browser_download_url: string;
}

interface GitHubRelease {
  tag_name: string;
  html_url: string;
  published_at?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubAsset[];
}

function parseVersion(raw: string): [number, number, number] {
  const cleaned = raw.trim().replace(/^v/i, "").split("-")[0];
  const parts = cleaned.split(".").map((n) => Number.parseInt(n, 10) || 0);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function pickPlatformAsset(assets: GitHubAsset[] | undefined, os: string): GitHubAsset | null {
  if (!assets || assets.length === 0) return null;
  const lowerOs = os.toLowerCase();
  if (lowerOs === "windows") {
    return (
      assets.find((a) => a.name.toLowerCase().endsWith("-setup.exe")) ??
      assets.find((a) => a.name.toLowerCase().endsWith(".msi")) ??
      null
    );
  }
  if (lowerOs === "linux") {
    return (
      assets.find((a) => a.name.toLowerCase().endsWith(".deb")) ??
      assets.find((a) => a.name.toLowerCase().endsWith(".appimage")) ??
      null
    );
  }
  return assets[0] ?? null;
}

export async function checkForUpdates(
  currentVersion: string,
  channel: UpdateChannel,
  os: string
): Promise<UpdateCheckResult> {
  const url = channel === "stable" ? `${REPO_API}/latest` : `${REPO_API}?per_page=10`;
  const resp = await fetch(url, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!resp.ok) {
    throw new Error(`GitHub Releases API returned HTTP ${resp.status}`);
  }

  let release: GitHubRelease | undefined;
  if (channel === "stable") {
    release = (await resp.json()) as GitHubRelease;
  } else {
    const list = (await resp.json()) as GitHubRelease[];
    release = list.find((r) => !r.draft);
  }

  if (!release || !release.tag_name) {
    throw new Error("No published releases found");
  }

  const latestVersion = release.tag_name.replace(/^v/i, "");
  const asset = pickPlatformAsset(release.assets, os);

  return {
    current_version: currentVersion,
    latest_version: latestVersion,
    has_update: isNewerVersion(latestVersion, currentVersion),
    release_url: release.html_url,
    download_url: asset?.browser_download_url ?? null,
    download_name: asset?.name ?? null,
    published_at: release.published_at ?? null,
    notes: (release.body ?? "").trim(),
    prerelease: Boolean(release.prerelease),
  };
}
