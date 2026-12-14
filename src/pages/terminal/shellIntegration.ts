import type { TerminalTab } from "./terminalTypes";

export type ShellIntegrationQuality = "none" | "basic" | "rich";

export interface AgentTerminalMeta {
  pid?: number;
  shell?: string;
  cmdline?: string;
  fgPid?: number;
  fgProcess?: string;
  cwd?: string;
  shellIntegration?: boolean;
}

export interface TerminalShellInfo {
  cwd?: string;
  oscCwd?: string;
  promptInput?: string;
  lastExitCode?: number;
  isCommandRunning?: boolean;
  seenSequences: string[];
  quality: ShellIntegrationQuality;
  meta?: AgentTerminalMeta;
  updatedAt: number;
}

const MAX_SEEN_SEQUENCES = 12;
const RICH_SEQUENCE_SET = new Set(["P", "A", "B", "E", "C", "D"]);
const KNOWN_SHELL_NAMES = new Set([
  "bash",
  "zsh",
  "fish",
  "sh",
  "ash",
  "dash",
  "ksh",
  "mksh",
  "tcsh",
  "csh",
  "pwsh",
  "powershell",
  "cmd",
  "nu",
  "nushell",
  "elvish",
  "ion",
]);

export const createInitialShellInfo = (): TerminalShellInfo => ({
  seenSequences: [],
  quality: "none",
  updatedAt: Date.now(),
});

/**
 * 解码 OSC 633 转义字符（\xHH、\\、\;、\n、\r），采用单遍正则避免二次反转义。
 */
export const decodeOsc633Value = (raw: string): string => {
  if (!raw) return "";
  return raw.replace(
    /\\(?:x([0-9a-fA-F]{2})|([\\;nr]))/g,
    (match, hex: string | undefined, escaped: string | undefined) => {
      if (hex !== undefined) {
        return String.fromCharCode(Number.parseInt(hex, 16));
      }
      switch (escaped) {
        case "\\":
          return "\\";
        case ";":
          return ";";
        case "n":
          return "\n";
        case "r":
          return "\r";
        default:
          return match;
      }
    },
  );
};

export const parseOsc7Cwd = (data: string): string | null => {
  if (!data || !data.startsWith("file://")) {
    return null;
  }
  const rest = data.slice("file://".length);
  const slashIdx = rest.indexOf("/");
  if (slashIdx === -1) {
    return null;
  }
  let rawPath = rest.slice(slashIdx);
  try {
    rawPath = decodeURIComponent(rawPath);
  } catch {
    // 保留原始非标准转义路径
  }
  // Windows file:///C:/path 形如 /C:/path 时去掉前导斜杠
  if (/^\/[A-Za-z]:(?:\/|$)/.test(rawPath)) {
    rawPath = rawPath.slice(1);
  }
  return rawPath || "/";
};

const appendSeenSequence = (current: string[], seq: string): string[] => {
  if (!seq || current.includes(seq)) {
    return current;
  }
  return [...current, seq].slice(-MAX_SEEN_SEQUENCES);
};

export const computeShellIntegrationQuality = (
  seen: string[],
  meta?: AgentTerminalMeta,
): ShellIntegrationQuality => {
  let richCount = 0;
  for (const seq of seen) {
    if (RICH_SEQUENCE_SET.has(seq)) {
      richCount += 1;
    }
  }
  // 同时收到提示符/目录标记与命令执行周期标记即达到丰富集成等级
  const hasRichLifecycle =
    (seen.includes("P") || seen.includes("A")) &&
    seen.includes("D") &&
    (seen.includes("E") || seen.includes("C") || seen.includes("B"));
  if (richCount >= 4 || hasRichLifecycle) {
    return "rich";
  }
  if (seen.length > 0 || (meta?.shellIntegration && seen.length > 0)) {
    return "basic";
  }
  return "none";
};

const finalizeShellInfo = (
  next: Omit<TerminalShellInfo, "cwd" | "quality" | "updatedAt">,
): TerminalShellInfo => {
  const cwd = next.oscCwd || next.meta?.cwd || undefined;
  const quality = computeShellIntegrationQuality(next.seenSequences, next.meta);
  return {
    ...next,
    cwd,
    quality,
    updatedAt: Date.now(),
  };
};

export const applyOsc633 = (
  prev: TerminalShellInfo,
  payload: string,
): TerminalShellInfo => {
  if (!payload) return prev;
  const firstSemi = payload.indexOf(";");
  const code = firstSemi === -1 ? payload : payload.slice(0, firstSemi);
  const rest = firstSemi === -1 ? "" : payload.slice(firstSemi + 1);
  if (!code) return prev;

  const seenSequences = appendSeenSequence(prev.seenSequences, code);
  let oscCwd = prev.oscCwd;
  let promptInput = prev.promptInput;
  let lastExitCode = prev.lastExitCode;
  let isCommandRunning = prev.isCommandRunning;

  switch (code) {
    case "P": {
      const parts = rest.split(";");
      for (const part of parts) {
        const eqIdx = part.indexOf("=");
        if (eqIdx <= 0) continue;
        const key = part.slice(0, eqIdx);
        const val = decodeOsc633Value(part.slice(eqIdx + 1));
        if (key === "Cwd" && val) {
          oscCwd = val;
        }
      }
      break;
    }
    case "A":
      isCommandRunning = false;
      break;
    case "B":
      isCommandRunning = false;
      break;
    case "E": {
      const semiIdx = rest.indexOf(";");
      const cmdRaw = semiIdx === -1 ? rest : rest.slice(0, semiIdx);
      const decoded = decodeOsc633Value(cmdRaw).trim();
      if (decoded) {
        promptInput = decoded;
      }
      break;
    }
    case "C":
      isCommandRunning = true;
      break;
    case "D": {
      isCommandRunning = false;
      const exitStr = (rest.split(";")[0] ?? "").trim();
      if (exitStr !== "") {
        const parsed = Number.parseInt(exitStr, 10);
        if (Number.isFinite(parsed)) {
          lastExitCode = parsed;
        }
      }
      break;
    }
    default:
      return prev;
  }

  return finalizeShellInfo({
    oscCwd,
    promptInput,
    lastExitCode,
    isCommandRunning,
    seenSequences,
    meta: prev.meta,
  });
};

export const applyOsc133 = (
  prev: TerminalShellInfo,
  payload: string,
): TerminalShellInfo => {
  if (!payload) return prev;
  const firstSemi = payload.indexOf(";");
  const code = firstSemi === -1 ? payload : payload.slice(0, firstSemi);
  const rest = firstSemi === -1 ? "" : payload.slice(firstSemi + 1);
  if (!["A", "B", "C", "D"].includes(code)) {
    return prev;
  }

  const seenSequences = appendSeenSequence(prev.seenSequences, code);
  let lastExitCode = prev.lastExitCode;
  let isCommandRunning = prev.isCommandRunning;

  if (code === "A" || code === "B") {
    isCommandRunning = false;
  } else if (code === "C") {
    isCommandRunning = true;
  } else if (code === "D") {
    isCommandRunning = false;
    const exitStr = (rest.split(";")[0] ?? "").trim();
    if (exitStr !== "") {
      const parsed = Number.parseInt(exitStr, 10);
      if (Number.isFinite(parsed)) {
        lastExitCode = parsed;
      }
    }
  }

  return finalizeShellInfo({
    oscCwd: prev.oscCwd,
    promptInput: prev.promptInput,
    lastExitCode,
    isCommandRunning,
    seenSequences,
    meta: prev.meta,
  });
};

export const applyOsc7 = (
  prev: TerminalShellInfo,
  payload: string,
): TerminalShellInfo => {
  const cwd = parseOsc7Cwd(payload);
  if (!cwd) {
    return prev;
  }
  const seenSequences = appendSeenSequence(prev.seenSequences, "OSC7");
  return finalizeShellInfo({
    oscCwd: cwd,
    promptInput: prev.promptInput,
    lastExitCode: prev.lastExitCode,
    isCommandRunning: prev.isCommandRunning,
    seenSequences,
    meta: prev.meta,
  });
};

export const applyAgentMeta = (
  prev: TerminalShellInfo,
  rawMeta: unknown,
): TerminalShellInfo => {
  if (!rawMeta || typeof rawMeta !== "object") {
    return prev;
  }
  const r = rawMeta as Record<string, unknown>;
  const meta: AgentTerminalMeta = {
    pid: typeof r.pid === "number" ? r.pid : undefined,
    shell: typeof r.shell === "string" ? r.shell : undefined,
    cmdline: typeof r.cmdline === "string" ? r.cmdline : undefined,
    fgPid: typeof r.fg_pid === "number" ? r.fg_pid : undefined,
    fgProcess: typeof r.fg_process === "string" ? r.fg_process : undefined,
    cwd: typeof r.cwd === "string" ? r.cwd : undefined,
    shellIntegration:
      typeof r.shell_integration === "boolean" ? r.shell_integration : undefined,
  };
  return finalizeShellInfo({
    oscCwd: prev.oscCwd,
    promptInput: prev.promptInput,
    lastExitCode: prev.lastExitCode,
    isCommandRunning: prev.isCommandRunning,
    seenSequences: prev.seenSequences,
    meta,
  });
};

export const normalizeProcessName = (name?: string): string => {
  if (!name) return "";
  const slashNorm = name.replace(/\\/g, "/");
  const base = slashNorm.split("/").pop() || "";
  return base
    .replace(/^-+/, "")
    .replace(/\.exe$/i, "")
    .trim()
    .toLowerCase();
};

export const isShellProcessName = (
  fgProcess?: string,
  shellPath?: string,
): boolean => {
  const fgNorm = normalizeProcessName(fgProcess);
  if (!fgNorm) return false;
  const shellNorm = normalizeProcessName(shellPath);
  if (shellNorm && fgNorm === shellNorm) {
    return true;
  }
  return KNOWN_SHELL_NAMES.has(fgNorm);
};

export const getPathBasename = (cwd?: string): string => {
  if (!cwd) return "";
  const trimmed = cwd.trim();
  if (!trimmed) return "";
  if (trimmed === "/") return "/";
  const windowsRootMatch = /^([A-Za-z]:)[\\/]*$/.exec(trimmed);
  if (windowsRootMatch) {
    return `${windowsRootMatch[1]}\\`;
  }
  const stripped = trimmed.replace(/[\\/]+$/, "");
  if (!stripped) return "/";
  const parts = stripped.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || stripped;
};

export interface SmartTabTitleOptions {
  tab: Pick<TerminalTab, "title" | "terminalTitle" | "customTitle">;
  serverName?: string;
  shellInfo?: TerminalShellInfo;
  singleServerMode?: boolean;
}

/**
 * 方案 A 智能标签标题格式化：
 * - 手动重命名标签严格保留用户自定义标题，不被覆盖
 * - 多主机模式：前台运行非 Shell 进程时显示 `主机名 - 进程名`，空闲显示 `主机名 - 目录末段`，回退原生标题
 * - 单主机编辑器模式：显示 `前景进程 - 目录末段`（或 `目录末段`），回退原生标题
 */
export const formatSmartTabTitle = ({
  tab,
  serverName = "",
  shellInfo,
  singleServerMode = false,
}: SmartTabTitleOptions): string => {
  const baseTitle = tab.title || serverName;
  if (tab.customTitle) {
    return baseTitle;
  }

  const fgProcess = shellInfo?.meta?.fgProcess?.trim() || "";
  const shellPath = shellInfo?.meta?.shell;
  const shellName = normalizeProcessName(shellPath);
  const cwdBase = getPathBasename(shellInfo?.cwd || shellInfo?.meta?.cwd);
  const hasNonShellFg =
    Boolean(fgProcess) && !isShellProcessName(fgProcess, shellPath);
  const xtermTitle = tab.terminalTitle?.trim() || "";

  if (singleServerMode) {
    const procLabel = fgProcess || shellName;
    if (procLabel && cwdBase) {
      return `${procLabel} - ${cwdBase}`;
    }
    if (hasNonShellFg) {
      return fgProcess;
    }
    if (cwdBase) {
      return cwdBase;
    }
    if (xtermTitle) {
      return xtermTitle;
    }
    return baseTitle;
  }

  const hostLabel = (serverName || tab.title).trim();
  if (hasNonShellFg) {
    return hostLabel ? `${hostLabel} - ${fgProcess}` : fgProcess;
  }
  if (cwdBase) {
    return hostLabel ? `${hostLabel} - ${cwdBase}` : cwdBase;
  }
  if (xtermTitle) {
    return hostLabel ? `${hostLabel} - ${xtermTitle}` : xtermTitle;
  }
  return baseTitle;
};
