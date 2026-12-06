import { Compass, Cpu, Disc, Globe, HardDrive, Terminal, Usb } from "lucide-react";
import type { OsKind } from "../types";

export function BootPilotLogo({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="4"
        y="4"
        width="24"
        height="24"
        rx="7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeOpacity="0.9"
      />
      <path
        d="M11 20.5L16 10.5L21 20.5L16 17.8L11 20.5Z"
        fill="currentColor"
      />
      <circle cx="16" cy="7.5" r="1.2" fill="currentColor" fillOpacity="0.8" />
    </svg>
  );
}

export function WindowsLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <rect x="2.5" y="2.5" width="8.7" height="8.7" rx="1.2" />
      <rect x="12.8" y="2.5" width="8.7" height="8.7" rx="1.2" />
      <rect x="2.5" y="12.8" width="8.7" height="8.7" rx="1.2" />
      <rect x="12.8" y="12.8" width="8.7" height="8.7" rx="1.2" />
    </svg>
  );
}

export function UbuntuLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="5.6" strokeOpacity="0.92" />
      <circle cx="12" cy="3.8" r="2.1" fill="currentColor" stroke="none" />
      <circle cx="4.9" cy="16.1" r="2.1" fill="currentColor" stroke="none" />
      <circle cx="19.1" cy="16.1" r="2.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function OsGlyph({ kind, className = "h-5 w-5" }: { kind: OsKind; className?: string }) {
  switch (kind) {
    case "windows":
      return <WindowsLogo className={className} />;
    case "ubuntu":
      return <UbuntuLogo className={className} />;
    case "linux":
      return <Terminal className={className} />;
    case "refind":
      return <Compass className={className} />;
    case "firmware_utility":
      return <Cpu className={className} />;
    case "optical":
      return <Disc className={className} />;
    case "usb":
      return <Usb className={className} />;
    case "network":
      return <Globe className={className} />;
    default:
      return <HardDrive className={className} />;
  }
}

export function osTheme(kind: OsKind) {
  switch (kind) {
    case "windows":
      return {
        label: "Windows",
        iconWrap:
          "bg-gradient-to-br from-sky-400/25 via-blue-500/20 to-indigo-500/15 text-sky-300 ring-1 ring-sky-400/30 shadow-lg shadow-sky-500/10",
        cardGlow:
          "from-sky-500/[0.11] via-[#0d1425]/90 to-[#0b101d]/95 border-sky-400/20 hover:border-sky-400/35",
        topStripe: "from-sky-400/80 via-blue-500/60 to-transparent",
        primaryBtn:
          "bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 shadow-lg shadow-sky-500/25 text-white",
        badgeText: "text-sky-300",
      };
    case "ubuntu":
      return {
        label: "Ubuntu",
        iconWrap:
          "bg-gradient-to-br from-orange-400/25 via-amber-500/20 to-rose-500/15 text-orange-300 ring-1 ring-orange-400/30 shadow-lg shadow-orange-500/10",
        cardGlow:
          "from-orange-500/[0.11] via-[#121322]/90 to-[#0b101d]/95 border-orange-400/20 hover:border-orange-400/35",
        topStripe: "from-orange-400/80 via-amber-500/60 to-transparent",
        primaryBtn:
          "bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-400 hover:to-amber-500 shadow-lg shadow-orange-500/25 text-white",
        badgeText: "text-orange-300",
      };
    case "linux":
    case "refind":
      return {
        label: kind === "refind" ? "rEFInd" : "Linux",
        iconWrap:
          "bg-gradient-to-br from-emerald-400/25 via-teal-500/20 to-cyan-500/15 text-emerald-300 ring-1 ring-emerald-400/30 shadow-lg shadow-emerald-500/10",
        cardGlow:
          "from-emerald-500/[0.10] via-[#0c1522]/90 to-[#0b101d]/95 border-emerald-400/20 hover:border-emerald-400/35",
        topStripe: "from-emerald-400/80 via-teal-500/60 to-transparent",
        primaryBtn:
          "bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 shadow-lg shadow-emerald-500/25 text-white",
        badgeText: "text-emerald-300",
      };
    default:
      return {
        label: "UEFI",
        iconWrap:
          "bg-slate-800/80 text-slate-300 ring-1 ring-white/10",
        cardGlow:
          "from-slate-500/[0.06] via-[#0d1322]/90 to-[#0b101d]/95 border-white/10 hover:border-white/20",
        topStripe: "from-slate-400/50 to-transparent",
        primaryBtn:
          "bg-slate-700 hover:bg-slate-600 text-white",
        badgeText: "text-slate-300",
      };
  }
}
