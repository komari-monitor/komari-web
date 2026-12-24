import "@xterm/xterm/css/xterm.css";
import { memo, useEffect, useId, useRef } from "react";
import type { CSSProperties } from "react";
import { Terminal } from "@xterm/xterm";
import type { ITerminalOptions } from "@xterm/xterm";
import { ClipboardAddon } from "@xterm/addon-clipboard";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import type { WebglAddon as WebglAddonType } from "@xterm/addon-webgl";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getRPC2Client } from "@/contexts/RPC2Context";
import { createRandomId } from "@/utils/randomId";
import {
  clampTerminalSessionRetentionMinutes,
  DEFAULT_TERMINAL_OPTIONS,
  DEFAULT_TERMINAL_PADDING,
  DEFAULT_TERMINAL_SESSION_RETENTION_MINUTES,
} from "./terminalDefaults";
import {
  applyAgentMeta,
  applyOsc133,
  applyOsc633,
  applyOsc7,
  createInitialShellInfo,
  type TerminalShellInfo,
} from "./shellIntegration";

export interface TerminalSessionApi {
  terminal: Terminal;
  searchAddon: SearchAddon;
  send: (data: string | Uint8Array) => void;
  paste: (text: string) => void;
  fit: () => void;
  exportText: () => string;
}

interface TerminalSessionProps {
  uuid: string;
  active: boolean;
  initialRequestId?: string;
  initialCwd?: string;
  fontFamily?: string;
  fontSize?: number;
  convertEol?: boolean;
  hasBackground?: boolean;
  padding?: number;
  twoFaEnabled: boolean;
  shellIntegration?: boolean;
  sessionRetentionMinutes?: number;
  disconnectMessage: string;
  onApiChange: (api: TerminalSessionApi | null) => void;
  onLatencyChange?: (latencyMs: number | null) => void;
  onTitleChange?: (title: string) => void;
  onShellInfoChange?: (info: TerminalShellInfo) => void;
}

const RECONNECT_INTERVAL = 1000;
// 与 Server/Agent 的会话保留窗口（默认 30 分钟，支持自定义）保持一致，Agent 离线恢复后会话仍可续用。
const DEFAULT_RECONNECT_WINDOW_MS =
  DEFAULT_TERMINAL_SESSION_RETENTION_MINUTES * 60 * 1000;
// 被控端通常几百毫秒内就附着上，等待提示延迟出现，避免每次打开都闪一下。
const WAITING_HINT_DELAY = 800;

const encode = (value: string) => new TextEncoder().encode(value);

const normalizePaste = (value: string) => value.replace(/\r?\n/g, "\r");

// 过滤粘贴文本中可能夹带的 Bracketed Paste 起止控制序列，防止提前闭合粘贴块。
const sanitizeBracketedPaste = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/\x1b\[20[01]~/g, "");

const createClientId = () => createRandomId();

// 单个终端标签的 xterm、WebSocket 与快捷键会话
const TerminalSession = ({
  uuid,
  active,
  initialRequestId,
  initialCwd,
  fontFamily = DEFAULT_TERMINAL_OPTIONS.fontFamily,
  fontSize = DEFAULT_TERMINAL_OPTIONS.fontSize,
  convertEol = DEFAULT_TERMINAL_OPTIONS.convertEol,
  hasBackground = false,
  padding = DEFAULT_TERMINAL_PADDING,
  twoFaEnabled,
  shellIntegration = true,
  sessionRetentionMinutes = DEFAULT_TERMINAL_SESSION_RETENTION_MINUTES,
  disconnectMessage,
  onApiChange,
  onLatencyChange,
  onTitleChange,
  onShellInfoChange,
}: TerminalSessionProps) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(active);
  const initialCwdRef = useRef(initialCwd);
  const shellIntegrationRef = useRef(shellIntegration);
  const sessionRetentionMinutesRef = useRef(
    clampTerminalSessionRetentionMinutes(sessionRetentionMinutes),
  );
  const disconnectMessageRef = useRef(disconnectMessage);
  const onApiChangeRef = useRef(onApiChange);
  const onLatencyChangeRef = useRef(onLatencyChange);
  const onTitleChangeRef = useRef(onTitleChange);
  const onShellInfoChangeRef = useRef(onShellInfoChange);
  const apiRef = useRef<TerminalSessionApi | null>(null);
  const syncWebglRef = useRef<((shouldEnable: boolean) => void) | null>(null);
  const toastId = useId();
  const { t } = useTranslation();
  const tRef = useRef(t);

  activeRef.current = active;
  shellIntegrationRef.current = shellIntegration;
  sessionRetentionMinutesRef.current = clampTerminalSessionRetentionMinutes(
    sessionRetentionMinutes,
  );
  tRef.current = t;

  useEffect(() => {
    disconnectMessageRef.current = disconnectMessage;
  }, [disconnectMessage]);

  useEffect(() => {
    onApiChangeRef.current = onApiChange;
  }, [onApiChange]);

  useEffect(() => {
    onLatencyChangeRef.current = onLatencyChange;
  }, [onLatencyChange]);

  useEffect(() => {
    onTitleChangeRef.current = onTitleChange;
  }, [onTitleChange]);

  useEffect(() => {
    onShellInfoChangeRef.current = onShellInfoChange;
  }, [onShellInfoChange]);

  useEffect(() => {
    const currentApi = apiRef.current;
    if (!currentApi) {
      return;
    }
    currentApi.terminal.options.fontFamily = fontFamily;
    try {
      currentApi.terminal.clearTextureAtlas();
    } catch {
      // 忽略渲染器尚未就绪的情况
    }
    currentApi.fit();
    if (currentApi.terminal.rows > 0) {
      currentApi.terminal.refresh(0, currentApi.terminal.rows - 1);
    }
  }, [fontFamily]);

  useEffect(() => {
    const currentApi = apiRef.current;
    if (!currentApi) {
      return;
    }
    currentApi.terminal.options.fontSize = fontSize;
    try {
      currentApi.terminal.clearTextureAtlas();
    } catch {
      // 忽略渲染器尚未就绪的情况
    }
    currentApi.fit();
    if (currentApi.terminal.rows > 0) {
      currentApi.terminal.refresh(0, currentApi.terminal.rows - 1);
    }
  }, [fontSize]);

  useEffect(() => {
    const currentApi = apiRef.current;
    if (!currentApi) {
      return;
    }
    currentApi.terminal.options.convertEol = convertEol;
  }, [convertEol]);

  useEffect(() => {
    const currentApi = apiRef.current;
    if (!currentApi) {
      return;
    }
    currentApi.terminal.options.theme = {
      ...currentApi.terminal.options.theme,
      background: hasBackground ? "rgba(0, 0, 0, 0)" : "#000000",
    };
    try {
      currentApi.terminal.clearTextureAtlas();
    } catch {
      // 忽略渲染器尚未就绪的情况
    }
    if (currentApi.terminal.rows > 0) {
      currentApi.terminal.refresh(0, currentApi.terminal.rows - 1);
    }
  }, [hasBackground]);

  // 仅当前可见标签占用 WebGL 上下文，后台标签切出时释放，避免多标签耗尽浏览器 WebGL 上下文上限
  useEffect(() => {
    syncWebglRef.current?.(active);
  }, [active]);

  useEffect(() => {
    if (!hostRef.current) {
      return;
    }

    const themeWithSelection = {
      background: hasBackground ? "rgba(0, 0, 0, 0)" : "#000000",
      selectionBackground: "#ffffff",
      selectionForeground: "#000000",
      selectionInactiveBackground: "#ffffff",
      scrollbarSliderBackground: "#555555",
      scrollbarSliderHoverBackground: "#777777",
      scrollbarSliderActiveBackground: "#888888",
    };

    const terminalOptions: Partial<ITerminalOptions> = {
      ...DEFAULT_TERMINAL_OPTIONS,
      fontFamily,
      fontSize,
      convertEol,
      allowTransparency: true,
      cursorStyle: "bar",
      cursorInactiveStyle: "bar",
      cursorWidth: 2,
      // Our right-click action copies the existing selection. xterm's macOS
      // default would replace it with the word under the pointer first.
      rightClickSelectsWord: false,
      allowProposedApi: true,
      overviewRuler: { width: 4 },
      theme: themeWithSelection,
    };

    const term = new Terminal(terminalOptions);
    let shellInfo = createInitialShellInfo();
    const emitShellInfo = (next: TerminalShellInfo) => {
      if (disposed || next === shellInfo) {
        return;
      }
      shellInfo = next;
      onShellInfoChangeRef.current?.(next);
    };
    const osc633Disposable = term.parser.registerOscHandler(633, (data) => {
      emitShellInfo(applyOsc633(shellInfo, data));
      return true;
    });
    const osc133Disposable = term.parser.registerOscHandler(133, (data) => {
      emitShellInfo(applyOsc133(shellInfo, data));
      return true;
    });
    const osc7Disposable = term.parser.registerOscHandler(7, (data) => {
      emitShellInfo(applyOsc7(shellInfo, data));
      return true;
    });
    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    const webLinksAddon = new WebLinksAddon();
    const clipboardAddon = new ClipboardAddon();
    const host = hostRef.current;
    let disposed = false;
    let firstBinary = false;
    let firstBinaryTimeout: ReturnType<typeof setTimeout> | null = null;
    let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
    let requestID: string | null = initialRequestId ?? null;
    const clientId = createClientId();
    let ws: WebSocket | null = null;
    let hasConnectedOnce = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let stableConnectionTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectDeadline: number | null = null;
    let otpBuffer = "";
    let awaitingOtp = false;
    let currentOtp: string | null = null;
    const waitingToastId = `${toastId}-waiting`;
    // 被控端附着前先在 toast 里提示“等待连接”，避免把提示写进终端缓冲。
    let waitingTimer: ReturnType<typeof setTimeout> | null = null;
    let waitingShown = false;
    // 收到 terminate 后进入终态：不再重连，也不再响应任何后续事件。
    let terminated = false;
    let heartbeatSeq = 0;
    const pendingHeartbeats = new Map<string, number>();
    let webglCtor: (new () => WebglAddonType) | null = null;
    let webglAddon: WebglAddonType | null = null;
    let addonsReady = false;
    let fitRaf: number | null = null;
    let lastSentCols: number | null = null;
    let lastSentRows: number | null = null;

    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.loadAddon(webLinksAddon);
    term.loadAddon(clipboardAddon);
    term.open(host);

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const baseUrl = `${protocol}//${window.location.host}`;

    const send = (data: string | Uint8Array) => {
      if (disposed || !ws || ws.readyState !== WebSocket.OPEN) {
        return;
      }
      ws.send(typeof data === "string" ? encode(data) : data);
    };

    const sendResize = (force = false) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return;
      }
      if (!force && lastSentCols === term.cols && lastSentRows === term.rows) {
        return;
      }
      lastSentCols = term.cols;
      lastSentRows = term.rows;
      ws.send(
        JSON.stringify({
          type: "resize",
          cols: term.cols,
          rows: term.rows,
        }),
      );
    };

    const fit = (forceSend = false) => {
      if (disposed || host.clientWidth <= 0 || host.clientHeight <= 0) {
        return;
      }
      fitAddon.fit();
      sendResize(forceSend);
    };

    // 将 ResizeObserver / window.resize 合并到单帧一次 rAF，避免拖拽分屏时高频重排与重复发帧
    const scheduleFit = () => {
      if (disposed || fitRaf !== null) {
        return;
      }
      fitRaf = requestAnimationFrame(() => {
        fitRaf = null;
        fit();
      });
    };

    const disposeWebgl = () => {
      if (!webglAddon) return;
      const current = webglAddon;
      webglAddon = null;
      try {
        current.dispose();
      } catch {
        // 忽略已释放或上下文丢失后的清理异常
      }
    };

    const syncWebgl = (shouldEnable: boolean) => {
      if (disposed) return;
      if (!shouldEnable) {
        disposeWebgl();
        return;
      }
      if (!addonsReady || !webglCtor || webglAddon) {
        return;
      }
      try {
        const addon = new webglCtor();
        addon.onContextLoss(() => {
          if (webglAddon === addon) {
            webglAddon = null;
          }
          try {
            addon.dispose();
          } catch {
            // 忽略上下文丢失后的清理异常
          }
        });
        term.loadAddon(addon);
        webglAddon = addon;
        scheduleFit();
        if (term.rows > 0) {
          term.refresh(0, term.rows - 1);
        }
      } catch {
        // WebGL2 不可用时自动回退到默认渲染器。
      }
    };
    syncWebglRef.current = syncWebgl;

    // 较重的增强插件（连字、WebGL 渲染、内联图像）在终端打开后异步加载，
    // 显著减小终端首屏体积并加快首次连接；仍严格保持 LigaturesAddon -> WebglAddon 激活顺序。
    void (async () => {
      const [ligaturesRes, webglRes, imageRes] = await Promise.allSettled([
        import("@xterm/addon-ligatures"),
        import("@xterm/addon-webgl"),
        import("@xterm/addon-image"),
      ]);
      if (disposed) return;

      if (imageRes.status === "fulfilled") {
        try {
          term.loadAddon(new imageRes.value.ImageAddon());
        } catch {
          // 忽略图像插件初始化失败
        }
      }

      if (ligaturesRes.status === "fulfilled") {
        try {
          term.loadAddon(new ligaturesRes.value.LigaturesAddon());
        } catch {
          // 忽略连字插件初始化失败，保持默认渲染。
        }
      }

      if (disposed) return;

      if (webglRes.status === "fulfilled") {
        webglCtor = webglRes.value.WebglAddon;
      }
      addonsReady = true;
      syncWebgl(activeRef.current);
    })();

    const exportText = () => {
      const buffer = term.buffer.active;
      const lines: string[] = [];
      for (let i = 0; i < buffer.length; i++) {
        const line = buffer.getLine(i);
        if (line) {
          lines.push(line.translateToString(true));
        }
      }
      while (lines.length > 0 && lines[lines.length - 1] === "") {
        lines.pop();
      }
      return lines.join("\n");
    };

    const copySelection = async () => {
      const selectedText = term.getSelection();
      if (!selectedText) {
        return;
      }
      try {
        await navigator.clipboard.writeText(selectedText);
        if (!disposed) {
          term.clearSelection();
          term.focus();
        }
      } catch {
        if (disposed) return;
        // HTTP pages and denied clipboard permissions need the browser's
        // synchronous copy path, with the full xterm selection as its source.
        const textarea = document.createElement("textarea");
        textarea.value = selectedText;
        textarea.readOnly = true;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        let copied = false;
        try {
          copied = document.execCommand("copy");
          if (!copied && !disposed) {
            toast.error(
              tRef.current(
                "terminal.copy_failed",
                "Could not copy. Try the browser's copy shortcut.",
              ),
            );
          }
        } catch {
          if (!disposed) {
            toast.error(
              tRef.current(
                "terminal.copy_failed",
                "Could not copy. Try the browser's copy shortcut.",
              ),
            );
          }
        } finally {
          textarea.remove();
          if (!disposed) {
            if (copied) {
              term.clearSelection();
            }
            term.focus();
          }
        }
      }
    };

    // 优先使用 Bracketed Paste Mode（由 xterm.paste 在终端开启 DECSET 2004 时自动包裹 \x1b[200~...\x1b[201~），
    // 未开启时回退为常规换行规范化粘贴。
    const pasteText = (rawText: string) => {
      if (!rawText || disposed) {
        return;
      }
      term.clearSelection();
      term.focus();
      const sanitized = sanitizeBracketedPaste(rawText);
      if (!sanitized) {
        return;
      }
      if (
        term.modes.bracketedPasteMode &&
        !term.options.ignoreBracketedPasteMode
      ) {
        term.paste(sanitized);
        return;
      }
      term.paste(normalizePaste(sanitized));
    };

    const pasteClipboard = async () => {
      try {
        const text = await navigator.clipboard.readText();
        pasteText(text);
      } catch {
        // Clipboard permissions are reported by the existing HTTPS callout.
      }
    };

    const getPromptOtpLine = () =>
      "\r\n\x1b[1m" +
      tRef.current("terminal.2fa_prompt", "Two-factor authentication required.") +
      "\x1b[0m\r\n" +
      tRef.current("terminal.2fa_code_prompt", "Enter 2FA code: ");

    const startOtpPrompt = (isRetry: boolean) => {
      awaitingOtp = true;
      otpBuffer = "";
      if (isRetry) {
        term.write(
          "\r\n\x1b[31m" +
            tRef.current("terminal.otp_invalid", "Invalid or expired 2FA code.") +
            "\x1b[0m",
        );
      } else {
        term.clear();
      }
      term.write(getPromptOtpLine());
      term.focus();
    };

    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") {
        return true;
      }

      const ctrlOnly =
        event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
      const ctrlAlt =
        event.ctrlKey &&
        event.altKey &&
        !event.metaKey &&
        !event.shiftKey;
      const ctrlShiftV =
        event.ctrlKey &&
        event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        event.key.toLowerCase() === "v";
      const ctrlShiftC =
        event.ctrlKey &&
        event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        event.key.toLowerCase() === "c";

      if (
        ctrlOnly ||
        ctrlAlt ||
        ctrlShiftV ||
        ctrlShiftC
      ) {
        const key = event.key.toLowerCase();
        if (key === "c") {
          event.preventDefault();
          if (term.hasSelection() || ctrlAlt || ctrlShiftC) {
            void copySelection();
          } else {
            if (!awaitingOtp) {
              send(new Uint8Array([3]));
            } else {
              otpBuffer = "";
              term.write("^C\r\n");
              term.write(
                tRef.current("terminal.2fa_code_prompt", "Enter 2FA code: "),
              );
            }
          }
          return false;
        }
        if (key === "v") {
          // Ctrl+V 不阻止默认事件，交由浏览器原生 paste 事件触发统一粘贴逻辑（无需剪贴板读取权限弹窗）；
          // Ctrl+Alt+V 或在支持 Clipboard API 时的 Ctrl+Shift+V 主动读取剪贴板粘贴。
          if (ctrlOnly) {
            return false;
          }
          if (
            ctrlAlt ||
            typeof navigator.clipboard?.readText === "function"
          ) {
            event.preventDefault();
            void pasteClipboard();
          }
          return false;
        }
      }

      // Allow page shortcuts like Ctrl+Alt / Ctrl+Shift+F / Alt+Enter to bubble.
      if (
        (event.ctrlKey && event.altKey) ||
        (event.ctrlKey && event.shiftKey) ||
        (event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          event.key === "Enter")
      ) {
        return false;
      }

      return true;
    });

    const handlePaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text/plain");
      if (text === undefined) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      pasteText(text);
    };
    host.addEventListener("paste", handlePaste, true);

    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      if (term.hasSelection()) {
        void copySelection();
      } else {
        void pasteClipboard();
      }
    };
    host.addEventListener("contextmenu", handleContextMenu);

    const resizeObserver = new ResizeObserver(scheduleFit);
    resizeObserver.observe(host);
    window.addEventListener("resize", scheduleFit);

    const clearLatency = () => {
      pendingHeartbeats.clear();
      onLatencyChangeRef.current?.(null);
    };

    const sendHeartbeat = () => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return;
      }
      const id = String(++heartbeatSeq);
      if (pendingHeartbeats.size >= 8) {
        const oldest = pendingHeartbeats.keys().next().value;
        if (oldest !== undefined) {
          pendingHeartbeats.delete(oldest);
        }
      }
      pendingHeartbeats.set(id, performance.now());
      ws.send(JSON.stringify({ type: "heartbeat", id }));
    };

    const startHeartbeat = () => {
      if (heartbeatInterval !== null) {
        clearInterval(heartbeatInterval);
      }
      heartbeatInterval = setInterval(sendHeartbeat, 10000);
    };

    const stopHeartbeat = () => {
      if (heartbeatInterval !== null) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
      }
    };

    const hideReconnectingToast = () => {
      toast.dismiss(toastId);
    };

    const hideWaitingToast = () => {
      // 输出流里每帧都会调用这里，没显示过就什么都不做，避免高频 dismiss。
      if (waitingTimer === null && !waitingShown) {
        return;
      }
      if (waitingTimer !== null) {
        clearTimeout(waitingTimer);
        waitingTimer = null;
      }
      waitingShown = false;
      toast.dismiss(waitingToastId);
    };

    // 等待被控端时显示常驻 toast：连接建立后才出现（无竞态地响应后端状态帧），
    // 被控端就位后由 ready 或首帧输出关闭。重连时同样生效。
    const showWaitingToast = () => {
      if (waitingTimer !== null || waitingShown) {
        return;
      }
      waitingTimer = setTimeout(() => {
        waitingTimer = null;
        if (disposed) {
          return;
        }
        waitingShown = true;
        toast.loading(
          tRef.current("terminal.waiting_agent", "等待被控端连接..."),
          {
            duration: Infinity,
            id: waitingToastId,
            // 被控端久不上线时允许手动关掉，不必等它连上。
            closeButton: true,
          },
        );
      }, WAITING_HINT_DELAY);
    };

    const clearStableConnectionTimer = () => {
      if (stableConnectionTimer !== null) {
        clearTimeout(stableConnectionTimer);
        stableConnectionTimer = null;
      }
    };

    const scheduleStableConnectionReset = () => {
      if (stableConnectionTimer !== null || reconnectDeadline === null) {
        return;
      }
      // 只有两端真正恢复转发（收到 ready 或终端输出）并稳定 10 秒后，
      // 才重置重连窗口，避免 Agent 离线时浏览器反复断连刷新 5 分钟上限。
      stableConnectionTimer = setTimeout(() => {
        reconnectDeadline = null;
        stableConnectionTimer = null;
      }, 10000);
    };

    const connect = (otp: string | null) => {
      const params = new URLSearchParams();
      // 2FA is required only for the initial session creation. Reattach is
      // authorized by the server-side session owner and must not reuse an
      // expired TOTP value.
      if (otp && !requestID) {
        params.set("2fa_code", otp);
      }
      if (requestID) {
        params.set("request_id", requestID);
      } else {
        params.set(
          "shell_integration",
          shellIntegrationRef.current ? "1" : "0",
        );
        params.set(
          "keepalive_seconds",
          String(sessionRetentionMinutesRef.current * 60),
        );
        if (initialCwdRef.current?.trim()) {
          params.set("cwd", initialCwdRef.current.trim());
        }
      }
      params.set("client_id", clientId);
      const query = params.toString();
      const socket = new WebSocket(
        `${baseUrl}/api/admin/client/${uuid}/terminal${query ? `?${query}` : ""}`,
      );
      ws = socket;
      socket.binaryType = "arraybuffer";

      socket.onopen = () => {
        if (disposed || ws !== socket) return;
        hasConnectedOnce = true;
        reconnectTimer = null;
        clearStableConnectionTimer();
        hideReconnectingToast();
        // 后端只在被控端真正附着后才发状态帧，所以这里先显示等待提示；
        // 被控端已在位的会话会在 attach 时立刻收到 ready。
        showWaitingToast();
        lastSentCols = null;
        lastSentRows = null;
        fit(true);
        startHeartbeat();
      };

      socket.onmessage = (event) => {
        if (disposed || ws !== socket) {
          return;
        }
        if (typeof event.data === "string") {
          // 文本帧 = 控制消息，二进制帧 = 终端内容（见服务端 terminal/control.go）。
          try {
            const control = JSON.parse(event.data);
            if (control && typeof control === "object" && control.type) {
              switch (control.type) {
                case "assigned":
                  // 会话已建立，记住 request_id；此后任何一侧掉线都能用它重连。
                  if (typeof control.request_id === "string") {
                    requestID = control.request_id;
                  }
                  return;
                case "ready":
                  // 被控端就位，转发开始。
                  hideWaitingToast();
                  scheduleStableConnectionReset();
                  sendHeartbeat();
                  return;
                case "heartbeat":
                  if (typeof control.id === "string") {
                    const sentAt = pendingHeartbeats.get(control.id);
                    if (sentAt !== undefined) {
                      pendingHeartbeats.delete(control.id);
                      onLatencyChangeRef.current?.(
                        Math.max(1, Math.round(performance.now() - sentAt)),
                      );
                    }
                  }
                  return;
                case "abort":
                  // 对端意外掉线：会话仍保留，稍后重连即可恢复。
                  clearStableConnectionTimer();
                  clearLatency();
                  showWaitingToast();
                  return;
                case "meta":
                  emitShellInfo(applyAgentMeta(shellInfo, control.meta));
                  return;
                case "terminate":
                  // 终态：不再重连。
                  terminated = true;
                  clearStableConnectionTimer();
                  clearLatency();
                  hideWaitingToast();
                  hideReconnectingToast();
                  term.write(`\n ${disconnectMessageRef.current}`);
                  return;
                default:
                  // 未知控制消息：忽略，绝不写进终端。前向兼容靠这一条。
                  return;
              }
            }
          } catch {
            // 不是合法的控制消息，按终端输出处理，交给下面写入 xterm。
          }
        }
        if (event.data instanceof ArrayBuffer) {
          // 有任何输出就说明被控端已附着。
          hideWaitingToast();
          scheduleStableConnectionReset();
          if (!firstBinary) {
            firstBinary = true;
            // Clear screen when first agent binary packet arrives
            term.clear();
            term.write(new Uint8Array(event.data));
            firstBinaryTimeout = setTimeout(() => {
              if (disposed) {
                return;
              }
              term.resize(Math.max(1, term.cols - 1), term.rows);
              fit(true);
            }, 200);
          } else {
            term.write(new Uint8Array(event.data));
          }
        } else {
          hideWaitingToast();
          scheduleStableConnectionReset();
          term.write(event.data);
        }
      };

      socket.onclose = () => {
        if (ws !== socket) return;
        ws = null;
        stopHeartbeat();
        clearLatency();
        // 等待提示只在“已连上但还没等到被控端”时有效，断线后交给重连流程重新给出。
        hideWaitingToast();
        clearStableConnectionTimer();
        if (disposed) {
          return;
        }
        // terminate 已经处理过（会写断开提示并停止重连），这里不重复。
        if (terminated) {
          return;
        }
        if (!requestID && twoFaEnabled) {
          hideReconnectingToast();
          startOtpPrompt(true);
          return;
        }
        scheduleReconnect();
      };

      socket.onerror = () => {};
    };

    const scheduleReconnect = () => {
      const now = Date.now();
      if (reconnectDeadline === null) {
        const windowMs =
          sessionRetentionMinutesRef.current > 0
            ? sessionRetentionMinutesRef.current * 60 * 1000
            : DEFAULT_RECONNECT_WINDOW_MS;
        reconnectDeadline = now + windowMs;
      }
      if (now >= reconnectDeadline) {
        hideReconnectingToast();
        hideWaitingToast();
        term.write(`\n ${disconnectMessageRef.current}`);
        return;
      }
      if (reconnectTimer !== null) return;
      toast.loading(
        tRef.current("terminal.reconnecting", "连接已断开，正在尝试重新连接"),
        {
          duration: Infinity,
          id: toastId,
        },
      );
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        // Reuse the verified code while reattaching the existing request.
        // A fresh OTP prompt is shown when the initial authenticated connect
        // fails before a request ID is issued.
        connect(twoFaEnabled ? currentOtp : null);
      }, RECONNECT_INTERVAL);
    };

    if (twoFaEnabled && !requestID) {
      startOtpPrompt(false);
    } else {
      connect(null);
    }

    const termTitleDisposable = term.onTitleChange((title) => {
      onTitleChangeRef.current?.(title);
    });

    const termDataDisposable = term.onData((data) => {
      if (awaitingOtp) {
        const cleaned = sanitizeBracketedPaste(data);
        for (const ch of cleaned) {
          if (ch === "\r" || ch === "\n") {
            awaitingOtp = false;
            term.write("\r\n");
            if (!otpBuffer) {
              startOtpPrompt(false);
              return;
            }
            currentOtp = otpBuffer;
            otpBuffer = "";
            connect(currentOtp);
            return;
          } else if (ch === "\x7f" || ch === "\b") {
            if (otpBuffer.length > 0) {
              otpBuffer = otpBuffer.slice(0, -1);
            }
          } else if (ch >= " " && ch <= "~") {
            otpBuffer += ch;
          }
        }
        return;
      }
      send(data);
    });
    const api: TerminalSessionApi = {
      terminal: term,
      searchAddon,
      send,
      paste: pasteText,
      fit: () => fit(false),
      exportText,
    };
    apiRef.current = api;
    onApiChangeRef.current(api);
    const initialFitRaf = requestAnimationFrame(() => {
      if (disposed) {
        return;
      }
      fit();
      if (activeRef.current) {
        term.focus();
      }
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(initialFitRaf);
      if (fitRaf !== null) {
        cancelAnimationFrame(fitRaf);
        fitRaf = null;
      }
      syncWebglRef.current = null;
      disposeWebgl();
      apiRef.current = null;
      onApiChangeRef.current(null);
      host.removeEventListener("paste", handlePaste, true);
      host.removeEventListener("contextmenu", handleContextMenu);
      resizeObserver.disconnect();
      window.removeEventListener("resize", scheduleFit);
      osc633Disposable.dispose();
      osc133Disposable.dispose();
      osc7Disposable.dispose();
      termTitleDisposable.dispose();
      termDataDisposable.dispose();
      if (firstBinaryTimeout !== null) {
        clearTimeout(firstBinaryTimeout);
      }
      stopHeartbeat();
      clearLatency();
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
      }
      clearStableConnectionTimer();
      hideReconnectingToast();
      hideWaitingToast();
      if (ws) {
        const socket = ws;
        ws = null;
        socket.onopen = null;
        socket.onmessage = null;
        socket.onclose = null;
        socket.onerror = null;
        if (socket.readyState === WebSocket.OPEN && !terminated) {
          // 用户主动关标签 = 正常终止：明确告知，双方都不再重连。
          socket.send(JSON.stringify({ type: "terminate" }));
        }
        if (
          socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING
        ) {
          socket.close();
        }
      }
      // 若标签页在断线重连中、握手中或底层 TCP 半开假死时被关闭，WS 上的 terminate
      // 可能无法送达服务端；通过 RPC 携带 client_id 兜底终止（幂等，且不会误杀其他标签页接管的会话）。
      if (!terminated && requestID && hasConnectedOnce) {
        void getRPC2Client()
          .call("admin:terminateTerminalSessions", {
            request_id: requestID,
            client_id: clientId,
          })
          .catch(() => {});
      }
      term.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [twoFaEnabled, toastId, uuid, initialRequestId]);

  const style = {
    "--xterm-padding": `${padding}px`,
    "--xterm-container-bg": hasBackground ? "transparent" : "#000000",
    "--xterm-scrollbar-track": hasBackground ? "transparent" : "#000000",
  } as CSSProperties;

  return (
    <div
      className={`km-terminal-session terminal-page terminal-xterm-host absolute inset-0 h-full w-full overflow-hidden box-border bg-[var(--xterm-container-bg,#000)] p-[var(--xterm-padding,16px)] transition-opacity duration-[var(--km-dur-fast)] ease-[var(--km-ease-standard)] [&_.xterm-viewport]:[scrollbar-width:thin] [&_.xterm-viewport]:[scrollbar-color:var(--xterm-scrollbar-thumb,#555)_var(--xterm-scrollbar-track,#000000)] [&_.xterm-viewport::-webkit-scrollbar]:h-2.5 [&_.xterm-viewport]:[scrollbar-width:thin] [&_.xterm-viewport::-webkit-scrollbar]:w-2.5 [&_.xterm-viewport::-webkit-scrollbar-track]:bg-[var(--xterm-scrollbar-track,#000000)] [&_.xterm-viewport::-webkit-scrollbar-thumb]:rounded-[5px] [&_.xterm-viewport::-webkit-scrollbar-thumb]:bg-[var(--xterm-scrollbar-thumb,#555)] [&_.xterm-viewport::-webkit-scrollbar-thumb:hover]:bg-[var(--xterm-scrollbar-thumb-hover,#777)] ${
        hasBackground ? "[&_.xterm-viewport]:!bg-transparent " : ""
      }${
        active
          ? "is-active z-[1] visible pointer-events-auto opacity-100"
          : "invisible pointer-events-none opacity-0"
      }`}
      style={style}
      aria-hidden={!active}
    >
      <div
        ref={hostRef}
        className="km-terminal-xterm-viewport h-full min-h-0 w-full overflow-hidden"
      />
    </div>
  );
};

export default memo(TerminalSession);
