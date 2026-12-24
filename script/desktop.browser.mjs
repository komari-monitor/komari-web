import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Reusable Chromium E2E regression suite for /terminal desktop.
// All API/RPC/WebSocket traffic is mocked locally; no real server is modified.
//
// Env vars (matching script/onboarding.browser.mjs):
//   PLAYWRIGHT_MODULE - module path or package name (default: "playwright")
//   BROWSER_PATH      - optional Chromium executable path
//   TEST_BASE_URL     - Vite preview/dev URL (default: "http://127.0.0.1:4173")
//   E2E_OUT_DIR       - directory for JSON report and screenshots (default: "/tmp/opencode")

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const BASE_URL = process.env.TEST_BASE_URL || "http://127.0.0.1:4173";
const OUT_DIR = process.env.E2E_OUT_DIR || "/tmp/opencode";
const SHOT_DIR = path.join(OUT_DIR, "screenshots");
await mkdir(SHOT_DIR, { recursive: true });

const CLIENTS = [
  { uuid: "srv-1", name: "Tokyo-Web-01", os: "Ubuntu 24.04", weight: 1, cpu_cores: 4, mem_total: 8589934592, disk_total: 107374182400 },
  { uuid: "srv-2", name: "Frankfurt-DB-02", os: "Debian 12", weight: 2, cpu_cores: 8, mem_total: 17179869184, disk_total: 214748364800 },
  { uuid: "srv-3", name: "SG-Edge-03", os: "Alpine Linux", weight: 3, cpu_cores: 2, mem_total: 4294967296, disk_total: 53687091200 },
  { uuid: "srv-4", name: "US-Win-04", os: "Windows Server", weight: 4, cpu_cores: 4, mem_total: 8589934592, disk_total: 107374182400 },
];

const MOCK_FILES = {
  "srv-1:/": [
    { name: "etc", path: "/etc", is_dir: true, size: 4096, modified_at: "2026-12-20T10:00:00Z", mode_octal: "0755" },
    { name: "var", path: "/var", is_dir: true, size: 4096, modified_at: "2026-12-21T10:00:00Z", mode_octal: "0755" },
    { name: "app.conf", path: "/app.conf", is_dir: false, size: 42, modified_at: "2026-12-22T10:00:00Z", mode_octal: "0644" },
    { name: "readme.md", path: "/readme.md", is_dir: false, size: 39, modified_at: "2026-12-23T10:00:00Z", mode_octal: "0644" },
  ],
  "srv-2:/": [
    { name: "app.conf", path: "/app.conf", is_dir: false, size: 34, modified_at: "2026-12-22T10:00:00Z", mode_octal: "0644" },
    { name: "postgresql.conf", path: "/postgresql.conf", is_dir: false, size: 22, modified_at: "2026-12-22T10:00:00Z", mode_octal: "0644" },
  ],
};

const FILE_CONTENTS = {
  "srv-1:/app.conf": "server_name tokyo.local;\nlisten 8080;\n",
  "srv-1:/readme.md": "# Komari Desktop\n\nMock readme content.\n",
  "srv-2:/app.conf": "server_name frankfurt.local;\nport 5432;\n",
  "srv-2:/postgresql.conf": "max_connections = 100\n",
};

const results = [];
const perfMetrics = {};
const record = (name, ok, detail = "") => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
};

const waitForTaskbarSettled = async (page, expectedCount, expectedMinW, expectedMaxW, timeoutMs = 8000) => {
  await page.waitForFunction(
    ({ count, minW, maxW }) => {
      const els = Array.from(document.querySelectorAll("[data-taskbar-item]"));
      if (els.length !== count) return false;
      const widths = els.map((el) => el.getBoundingClientRect().width);
      if (widths.some((w) => w < minW || w > maxW)) return false;
      const spread = Math.max(...widths) - Math.min(...widths);
      if (spread > 1.5) return false;
      const key = widths.map((w) => w.toFixed(1)).join(",");
      if (window.__tbLastKey === key) {
        window.__tbStableFrames = (window.__tbStableFrames || 0) + 1;
      } else {
        window.__tbLastKey = key;
        window.__tbStableFrames = 0;
      }
      return window.__tbStableFrames >= 3;
    },
    { count: expectedCount, minW: expectedMinW, maxW: expectedMaxW },
    { timeout: timeoutMs },
  );
  return page.locator("[data-taskbar-item]").evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().width)),
  );
};

const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
  ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}),
});

try {
  let themeSettings;
  let failThemeWrites = false;
  let themeWrites = 0;
  let meFetchCount = 0;
  let clientsFetchCount = 0;
  let recoverableFetchCount = 0;
  let statusPollCount = 0;
  let wsEvents = [];
  let wsSeq = 0;
  let consoleErrors = [];
  let pageErrors = [];

  const resetMockState = (seen = ["terminal", "install", "notifications", "markets"]) => {
    themeSettings = {
      _komari_onboarding_v1: { seen, workbenchOpened: true },
      _komari_terminal_settings_v1: {
        fontFamily: "'Cascadia Mono', 'Noto Sans SC', monospace",
        fontSize: 15,
        convertEol: false,
        shellIntegration: true,
        sessionRetentionMinutes: 30,
        backgroundUrl: "",
        backgroundOffsetX: 0,
        backgroundOffsetY: 0,
        backgroundScale: 100,
        backgroundOpacity: 60,
        backgroundBlur: 0,
      },
    };
    failThemeWrites = false;
    themeWrites = 0;
    meFetchCount = 0;
    clientsFetchCount = 0;
    recoverableFetchCount = 0;
    statusPollCount = 0;
    wsEvents = [];
    wsSeq = 0;
    consoleErrors = [];
    pageErrors = [];
  };

  async function setupContext({ viewport = { width: 1440, height: 900 }, locale = "zh-CN", userUuid = "admin-1" } = {}) {
    const context = await browser.newContext({ viewport, locale, serviceWorkers: "block" });
    await context.addInitScript(({ loc }) => {
      if (!location.protocol.startsWith("http")) return;
      localStorage.setItem("language", loc);
      localStorage.setItem("appearance", JSON.stringify("dark"));
    }, { loc: locale });

    const rpcReply = (payload) => {
      const method = payload?.method;
      if (method === "common:getNodes") {
        return { jsonrpc: "2.0", id: payload.id, result: Object.fromEntries(CLIENTS.map((c) => [c.uuid, c])) };
      }
      if (method === "common:getNodesLatestStatus") {
        statusPollCount += 1;
        return {
          jsonrpc: "2.0",
          id: payload.id,
          result: {
            "srv-1": { online: true, cpu: 34.2, ram: 3221225472, disk: 42949672960, net_in: 124500, net_out: 68200 },
            "srv-2": { online: true, cpu: 76.8, ram: 11811160064, disk: 128849018880, net_in: 912000, net_out: 340000 },
            "srv-3": { online: false, cpu: 0, ram: 0, disk: 0, net_in: 0, net_out: 0 },
            "srv-4": { online: true, cpu: 18.5, ram: 2147483648, disk: 32212254720, net_in: 42000, net_out: 18000 },
          },
        };
      }
      if (method === "admin:listRecoverableTerminalSessions") {
        recoverableFetchCount += 1;
        return { jsonrpc: "2.0", id: payload.id, result: [] };
      }
      if (method === "admin:fileList") {
        const items = MOCK_FILES[`${payload.params.uuid}:${payload.params.path}`] ?? [];
        return { jsonrpc: "2.0", id: payload.id, result: items };
      }
      if (method === "admin:fileStat") {
        const { uuid, path: filePath } = payload.params;
        const dir = filePath.slice(0, Math.max(1, filePath.lastIndexOf("/")));
        const list = MOCK_FILES[`${uuid}:${dir}`] ?? MOCK_FILES[`${uuid}:/`] ?? [];
        const hit = list.find((f) => f.path === filePath) ?? {
          name: filePath.split("/").pop(),
          path: filePath,
          is_dir: false,
          size: 64,
          modified_at: "2026-12-22T10:00:00Z",
          mode_octal: "0644",
        };
        return { jsonrpc: "2.0", id: payload.id, result: hit };
      }
      return { jsonrpc: "2.0", id: payload.id, result: {} };
    };

    await context.route("**/api/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.pathname === "/api/me") {
        meFetchCount += 1;
        return route.fulfill({ json: { logged_in: true, uuid: userUuid, username: "admin", "2fa_enabled": false } });
      }
      if (url.pathname === "/api/public") {
        return route.fulfill({ json: { data: { theme: "default", theme_settings: themeSettings, sitename: "Komari" } } });
      }
      if (url.pathname === "/api/admin/settings") {
        return route.fulfill({ json: { data: { theme: "default", eula_accepted: true } } });
      }
      if (url.pathname === "/api/admin/client/list") {
        clientsFetchCount += 1;
        return route.fulfill({ json: CLIENTS });
      }
      if (url.pathname === "/api/admin/theme/settings") {
        if (failThemeWrites) {
          return route.fulfill({ status: 500, json: { message: "Simulated save error" } });
        }
        themeWrites += 1;
        themeSettings = req.postDataJSON();
        return route.fulfill({ json: { status: "success" } });
      }
      if (url.pathname.includes("/file/download")) {
        const parts = url.pathname.split("/");
        const uuid = parts[4];
        const filePath = url.searchParams.get("path") || "/app.conf";
        const content = FILE_CONTENTS[`${uuid}:${filePath}`] ?? `# mock ${filePath}\n`;
        return route.fulfill({
          status: 200,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
          body: content,
        });
      }
      if (url.pathname === "/api/rpc2") {
        return route.fulfill({ json: rpcReply(req.postDataJSON()) });
      }
      return route.fulfill({ json: { status: "success", data: [] } });
    });

    await context.routeWebSocket("**/api/rpc2", (ws) => {
      ws.onMessage((msg) => {
        try {
          const payload = JSON.parse(String(msg));
          if (payload?.id !== undefined) ws.send(JSON.stringify(rpcReply(payload)));
        } catch {}
      });
    });

    await context.routeWebSocket("**/api/admin/client/*/terminal**", (ws) => {
      const id = ++wsSeq;
      const url = new URL(ws.url());
      const uuid = url.pathname.split("/")[4];
      const reqId = `req-${id}-${uuid}`;
      wsEvents.push({ type: "open", id, uuid, reqId });
      setTimeout(() => {
        try {
          ws.send(JSON.stringify({ type: "assigned", request_id: reqId }));
          ws.send(JSON.stringify({ type: "ready" }));
          ws.send(JSON.stringify({ type: "meta", meta: { cwd: "/etc", shell: "/bin/bash", pid: 1000 + id } }));
          ws.send(Buffer.from(`\r\nroot@${uuid}:/etc# echo session-${id}\r\nsession-${id}\r\nroot@${uuid}:/etc# `));
        } catch {}
      }, 30);
      ws.onMessage((msg) => {
        if (typeof msg === "string") {
          try {
            const parsed = JSON.parse(msg);
            if (parsed.type === "heartbeat") {
              ws.send(JSON.stringify({ type: "heartbeat", id: parsed.id }));
            } else if (parsed.type === "terminate") {
              wsEvents.push({ type: "terminate", id, uuid, reqId });
            }
          } catch {}
        }
      });
      ws.onClose(() => {
        wsEvents.push({ type: "close", id, uuid, reqId });
      });
    });

    context.on("page", (p) => {
      p.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      p.on("pageerror", (err) => pageErrors.push(err.message));
    });

    return context;
  }

  // ===== 1. Main Desktop Flow =====
  resetMockState();
  const ctx = await setupContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
  const page = await ctx.newPage();
  await page.goto(`${BASE_URL}/terminal`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-komari-desktop="true"]').waitFor({ timeout: 15000 });

  const iconCount = await page.locator("[data-desktop-icon]").count();
  record("Desktop renders 5 app icons", iconCount === 5, `count=${iconCount}`);
  record("Bare /terminal shows empty desktop", (await page.locator("[data-desktop-window]").count()) === 0);
  const taskbarH = await page.locator('[data-desktop-taskbar="true"]').evaluate((el) => el.getBoundingClientRect().height);
  record("Taskbar height is ~44px", Math.abs(taskbarH - 44) <= 2, `height=${taskbarH}`);
  const logoInfo = await page.locator('[data-taskbar-start="true"] img').evaluate((img) => ({
    complete: img.complete,
    naturalWidth: img.naturalWidth,
  }));
  const startBtnBox = await page.locator('[data-taskbar-start="true"]').boundingBox();
  record("Komari start logo loads cleanly", logoInfo.complete && logoInfo.naturalWidth > 0, JSON.stringify(logoInfo));
  record("Komari start badge is placed at bottom-left of taskbar", Boolean(startBtnBox && startBtnBox.x < 40), `x=${Math.round(startBtnBox?.x ?? -1)}`);
  await page.screenshot({ path: path.join(SHOT_DIR, "01-desktop-empty.png") });

  // Start menu wide layout: app pane must be LEFT of server search/list
  await page.locator('[data-taskbar-start="true"]').click();
  await page.locator('[data-start-menu="true"]').waitFor();
  const appsBox = await page.locator('[data-start-apps-pane="true"]').boundingBox();
  const searchBox = await page.locator('[data-start-search="true"]').boundingBox();
  record(
    "Start Menu wide layout places apps on LEFT of server search",
    Boolean(appsBox && searchBox && appsBox.x + appsBox.width <= searchBox.x + 2),
    `appsRight=${Math.round((appsBox?.x ?? 0) + (appsBox?.width ?? 0))}, searchX=${Math.round(searchBox?.x ?? 0)}`,
  );
  record("Start Menu lists 4 servers", (await page.locator("[data-start-server]").count()) === 4);
  await page.screenshot({ path: path.join(SHOT_DIR, "02-start-menu-wide.png") });

  await page.locator('[data-start-search="true"]').fill("Tokyo");
  record("Start Menu search filters servers", (await page.locator("[data-start-server]").count()) === 1);
  await page.locator('[data-start-server="srv-1"] button').first().click();
  await page.locator('[data-window-app="terminal"]').first().waitFor();

  // Single taskbar item width = 260px
  const tb1 = await waitForTaskbarSettled(page, 1, 258, 262);
  record("Taskbar with 1 item caps width at 260px", tb1.length === 1 && tb1[0] === 260, JSON.stringify(tb1));

  // Open second terminal for srv-2
  await page.locator('[data-taskbar-start="true"]').click();
  await page.locator('[data-start-server="srv-2"] button').first().click();
  await page.waitForFunction(() => document.querySelectorAll('[data-window-app="terminal"]').length === 2);

  record(
    "Global fetches executed exactly once across multi-windows",
    meFetchCount === 1 && clientsFetchCount === 1 && recoverableFetchCount === 1,
    `me=${meFetchCount}, list=${clientsFetchCount}, rec=${recoverableFetchCount}`,
  );

  const win1 = page.locator('[data-window-app="terminal"]').first();
  const win1Id = await win1.getAttribute("data-desktop-window");
  const win2 = page.locator('[data-window-app="terminal"]').nth(1);
  const win2Id = await win2.getAttribute("data-desktop-window");

  const ensureVisible = async (winLoc, winId) => {
    const min = await winLoc.getAttribute("data-window-minimized");
    const foc = await winLoc.getAttribute("data-window-focused");
    if (min === "true" || foc !== "true") {
      await page.locator(`[data-taskbar-item="${winId}"] button`).click();
      await page.waitForTimeout(220);
    }
  };

  // Pin stacking
  await ensureVisible(win1, win1Id);
  await win1.locator('button[aria-label="置顶窗口"]').click();
  await page.waitForFunction((id) => document.querySelector(`[data-desktop-window="${id}"]`)?.getAttribute("data-window-pinned") === "true", win1Id);
  const win1Z = Number(await win1.evaluate((el) => getComputedStyle(el).zIndex));
  await page.locator(`[data-taskbar-item="${win2Id}"] button`).click();
  await page.waitForTimeout(120);
  const win2Z = Number(await win2.evaluate((el) => getComputedStyle(el).zIndex));
  record("Pinned window stays above focused unpinned window", win1Z > win2Z, `pinnedZ=${win1Z}, unpinnedZ=${win2Z}`);
  await win1.locator('button[aria-label="取消置顶"]').click();
  await page.waitForFunction((id) => document.querySelector(`[data-desktop-window="${id}"]`)?.getAttribute("data-window-pinned") === "false", win1Id);

  // Drag frame-interval sampling (rAF)
  await ensureVisible(win2, win2Id);
  const boxBefore = await win2.boundingBox();
  const tb2Box = await win2.locator(`[data-window-titlebar="${win2Id}"]`).boundingBox();
  await page.evaluate(() => {
    window.__dragRafDeltas = [];
    window.__dragRafRunning = true;
    let last = performance.now();
    const tick = (now) => {
      if (!window.__dragRafRunning) return;
      window.__dragRafDeltas.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.move(tb2Box.x + 120, tb2Box.y + tb2Box.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb2Box.x + 300, tb2Box.y + 90, { steps: 18 });
  await page.mouse.up();
  const dragDeltas = await page.evaluate(() => {
    window.__dragRafRunning = false;
    return window.__dragRafDeltas.slice(1);
  });
  const sortedDeltas = [...dragDeltas].sort((a, b) => a - b);
  const avgDelta = dragDeltas.length ? dragDeltas.reduce((a, b) => a + b, 0) / dragDeltas.length : 0;
  const p95Delta = sortedDeltas.length ? sortedDeltas[Math.min(sortedDeltas.length - 1, Math.floor(sortedDeltas.length * 0.95))] : 0;
  const maxDelta = sortedDeltas.length ? sortedDeltas[sortedDeltas.length - 1] : 0;
  perfMetrics.windowDrag = {
    frames: dragDeltas.length,
    avgMs: Number(avgDelta.toFixed(2)),
    p95Ms: Number(p95Delta.toFixed(2)),
    maxMs: Number(maxDelta.toFixed(2)),
  };
  const boxAfter = await win2.boundingBox();
  record("Window dragging moves smoothly with rAF sampling", Math.abs(boxAfter.x - boxBefore.x) > 100, JSON.stringify(perfMetrics.windowDrag));

  // SE Resize
  const seHandle = await win2.locator('[data-resize-handle="se"]').boundingBox();
  await page.mouse.move(seHandle.x + 4, seHandle.y + 4);
  await page.mouse.down();
  await page.mouse.move(seHandle.x - 100, seHandle.y - 60, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(80);
  const boxResized = await win2.boundingBox();
  record("SE resize handle resizes window", Math.abs(boxResized.width - boxAfter.width) > 40, `dw=${Math.round(boxResized.width - boxAfter.width)}`);

  // Edge snap preview + left-half snap
  const tb2Snap = await win2.locator(`[data-window-titlebar="${win2Id}"]`).boundingBox();
  await page.mouse.move(tb2Snap.x + 120, tb2Snap.y + tb2Snap.height / 2);
  await page.mouse.down();
  await page.mouse.move(4, 260, { steps: 8 });
  await page.locator('[data-snap-preview="left"]').waitFor({ timeout: 2000 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const snappedBox = await win2.boundingBox();
  record("Edge snap preview & left-half snap", Math.abs(snappedBox.width - 720) <= 4, `w=${Math.round(snappedBox.width)}`);

  // Double-click titlebar maximize & restore (does not cover taskbar)
  await win2.locator(`[data-window-titlebar="${win2Id}"]`).dblclick();
  await page.waitForFunction((id) => document.querySelector(`[data-desktop-window="${id}"]`)?.getAttribute("data-window-maximized") === "true", win2Id);
  const maxBox = await win2.boundingBox();
  record("Maximized window stays above taskbar", maxBox.height <= 900 - 44 + 2 && maxBox.width >= 1438, `w=${Math.round(maxBox.width)}, h=${Math.round(maxBox.height)}`);
  await win2.locator(`[data-window-titlebar="${win2Id}"]`).dblclick();
  await page.waitForFunction((id) => document.querySelector(`[data-desktop-window="${id}"]`)?.getAttribute("data-window-maximized") === "false", win2Id);
  record("Double-click titlebar restores maximized window", true);

  // Minimize & Restore via taskbar (WS preserved!)
  const opensBeforeMin = wsEvents.filter((e) => e.type === "open").length;
  await ensureVisible(win1, win1Id);
  await page.locator(`[data-taskbar-item="${win1Id}"] button`).click();
  await page.waitForFunction((id) => document.querySelector(`[data-desktop-window="${id}"]`)?.getAttribute("data-window-minimized") === "true", win1Id);
  await page.locator(`[data-taskbar-item="${win1Id}"] button`).click();
  await page.waitForFunction((id) => document.querySelector(`[data-desktop-window="${id}"]`)?.getAttribute("data-window-minimized") === "false", win1Id);
  record(
    "Minimize & restore preserves WebSocket",
    wsEvents.filter((e) => e.type === "terminate").length === 0 && wsEvents.filter((e) => e.type === "open").length === opensBeforeMin,
  );

  // ===== 2. Cross-window Terminal Tab Detach, Merge (incl. last tab!), and Edge Split =====
  // Position win1 on left and win2 on right so both are clearly uncovered
  await ensureVisible(win2, win2Id);
  const w2tb = await win2.locator(`[data-window-titlebar="${win2Id}"]`).boundingBox();
  await page.mouse.move(w2tb.x + 120, w2tb.y + 18);
  await page.mouse.down();
  await page.mouse.move(1436, 260, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(160);

  await ensureVisible(win1, win1Id);
  const w1tb = await win1.locator(`[data-window-titlebar="${win1Id}"]`).boundingBox();
  await page.mouse.move(w1tb.x + 120, w1tb.y + 18);
  await page.mouse.down();
  await page.mouse.move(4, 260, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(160);

  // Add second tab (SG-Edge-03) inside win1
  await win1.locator('button[aria-label="打开终端"]').first().click();
  await page.locator('[role="menuitem"]').filter({ hasText: "SG-Edge-03" }).click();
  await page.waitForFunction((id) => document.querySelectorAll(`[data-desktop-window="${id}"] [data-tab-id]`).length === 2, win1Id);
  const opensAfter3 = wsEvents.filter((e) => e.type === "open").length;
  const termBeforeCross = wsEvents.filter((e) => e.type === "terminate").length;
  const sgTabId = await win1.locator("[data-tab-id]").nth(1).getAttribute("data-tab-id");

  // 2a. Detach SG-Edge-03 tab from win1 -> new standalone window win3!
  const sgBox = await win1.locator(`[data-tab-id="${sgTabId}"]`).boundingBox();
  await page.mouse.move(sgBox.x + sgBox.width / 2, sgBox.y + sgBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(720, 24, { steps: 14 });
  await page.locator('[data-terminal-detach-zone="true"]').waitFor({ timeout: 2000 });
  await page.screenshot({ path: path.join(SHOT_DIR, "03-tab-detach-zone.png") });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelectorAll('[data-window-app="terminal"]').length === 3);
  const win3 = page.locator('[data-window-app="terminal"]').nth(2);
  const win3Id = await win3.getAttribute("data-desktop-window");
  record(
    "Detach terminal tab creates standalone window without reconnect/terminate",
    wsEvents.filter((e) => e.type === "open").length === opensAfter3 && wsEvents.filter((e) => e.type === "terminate").length === termBeforeCross,
    `opens=${wsEvents.filter((e) => e.type === "open").length}/${opensAfter3}`,
  );

  // 2b. Merge win3's LAST tab into win2's tab bar -> win3 cleanly auto-closes, win2 gets 2 tabs!
  await ensureVisible(win3, win3Id);
  const w3TabBox = await win3.locator(`[data-tab-id="${sgTabId}"]`).boundingBox();
  const w2BarBox = await win2.locator("[data-pane-tabbar]").first().boundingBox();
  await page.mouse.move(w3TabBox.x + w3TabBox.width / 2, w3TabBox.y + w3TabBox.height / 2);
  await page.mouse.down();
  // Target the right-hand empty portion of win2's tab bar
  await page.mouse.move(w2BarBox.x + Math.min(w2BarBox.width - 140, Math.max(260, w2BarBox.width * 0.72)), w2BarBox.y + w2BarBox.height / 2, { steps: 18 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  await page.waitForFunction(
    ({ dstId, tid }) =>
      document.querySelectorAll('[data-window-app="terminal"]').length === 2 &&
      Boolean(document.querySelector(`[data-desktop-window="${dstId}"] [data-tab-id="${tid}"]`)),
    { dstId: win2Id, tid: sgTabId },
  );
  record(
    "Cross-window merge of LAST tab closes empty source without reconnect/terminate",
    wsEvents.filter((e) => e.type === "open").length === opensAfter3 && wsEvents.filter((e) => e.type === "terminate").length === termBeforeCross,
    `win2Tabs=${await win2.locator("[data-tab-id]").count()}`,
  );

  // 2c. Cross-window edge split: drag SG tab from win2 onto win1's RIGHT edge -> win1 becomes 2 panes!
  const sgBoxInW2 = await win2.locator(`[data-tab-id="${sgTabId}"]`).boundingBox();
  const w1BodyBox = await win1.locator("[data-pane-body]").first().boundingBox();
  await page.mouse.move(sgBoxInW2.x + sgBoxInW2.width / 2, sgBoxInW2.y + sgBoxInW2.height / 2);
  await page.mouse.down();
  await page.mouse.move(w1BodyBox.x + w1BodyBox.width - 28, w1BodyBox.y + w1BodyBox.height / 2, { steps: 18 });
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(SHOT_DIR, "04-cross-window-split.png") });
  await page.mouse.up();
  await page.waitForFunction((id) => document.querySelectorAll(`[data-desktop-window="${id}"] [data-pane-body]`).length === 2, win1Id);
  // Target pane must remain interactive
  await win1.locator(`[data-tab-id="${sgTabId}"]`).click();
  record(
    "Cross-window edge split preserves single WS connection without terminate",
    wsEvents.filter((e) => e.type === "open").length === opensAfter3 && wsEvents.filter((e) => e.type === "terminate").length === termBeforeCross,
    `win1Panes=${await win1.locator("[data-pane-body]").count()}`,
  );

  // ===== 3. Multi-window Editor Buffer Sync, Unsaved Guard, Cross-Server Isolation, MRU Reuse =====
  await page.locator('[data-taskbar-start="true"]').click();
  await page.locator('[data-start-app="files"]').click();
  await page.locator('[data-start-server="srv-1"] button').first().click();
  const filesWin1 = page.locator('[data-window-app="files"]').first();
  await filesWin1.getByText("app.conf").waitFor();
  const hasExplorerChrome =
    (await filesWin1.locator('[data-explorer-tabbar="true"]').count()) === 1 &&
    (await filesWin1.locator('[data-explorer-addressbar="true"]').count()) === 1 &&
    (await filesWin1.locator('[data-explorer-commandbar="true"]').count()) === 1 &&
    (await filesWin1.locator('[data-explorer-nav-pane="true"]').count()) === 1 &&
    (await filesWin1.locator('[data-explorer-statusbar="true"]').count()) === 1;
  record("Windows Explorer window renders tabs, address bar, command bar, nav pane & status bar", hasExplorerChrome);
  record("Explorer tab bar exposes server switcher dropdown", (await filesWin1.locator('[data-explorer-server-switcher="true"]').count()) === 1);

  const activePillCount = await page.locator('[data-taskbar-item] button span[class*="h-[2.5px]"]').count();
  record("Active taskbar task has NO bottom indicator pill bar", activePillCount === 0, `count=${activePillCount}`);

  // Double-click app.conf -> Editor A1 opens file directly without empty flash
  await filesWin1.getByText("app.conf").dblclick();
  await page.waitForFunction(() => document.querySelectorAll('[data-window-app="editor"]').length === 1);
  const ed1Id = await page.locator('[data-window-app="editor"]').first().getAttribute("data-desktop-window");
  const ed1 = page.locator(`[data-desktop-window="${ed1Id}"]`);
  await ed1.locator(".monaco-editor").waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  const ed1Body = await ed1.locator(".view-lines").innerText();
  record("Double-click file in Explorer auto-opens its content in Editor", ed1Body.length > 0 && ed1Body.includes("tokyo.local"), ed1Body.slice(0, 60));

  // Right-click app.conf -> Open in new window -> Editor A2 (same server, same path!)
  await ensureVisible(filesWin1, await filesWin1.getAttribute("data-desktop-window"));
  await filesWin1.getByText("app.conf").click({ button: "right" });
  await page.locator('[role="menuitem"]').filter({ hasText: "在新窗口中打开" }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-window-app="editor"]').length === 2);
  const ed2Id = await page.locator('[data-window-app="editor"]').nth(1).getAttribute("data-desktop-window");
  const ed2 = page.locator(`[data-desktop-window="${ed2Id}"]`);
  await ed2.locator(".monaco-editor").waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);

  // Type into Editor A1 -> Editor A2 must reflect live change & BOTH show unsaved dot!
  await ensureVisible(ed1, ed1Id);
  await ed1.locator(".monaco-editor").click();
  await page.keyboard.type("# SHARED_EDIT\n");
  await page.waitForTimeout(350);
  const ed1Dirty = await ed1.locator('span[aria-label="有未保存更改"]').count();
  const ed2Dirty = await ed2.locator('span[aria-label="有未保存更改"]').count();
  const ed2Text = await ed2.locator(".view-lines").innerText();
  record(
    "Shared editor buffer syncs unsaved edits & dirty badge bidirectionally",
    ed1Dirty > 0 && ed2Dirty > 0 && ed2Text.includes("SHARED_EDIT"),
    `ed1Dirty=${ed1Dirty}, ed2Dirty=${ed2Dirty}`,
  );
  await page.screenshot({ path: path.join(SHOT_DIR, "05-editor-shared-buffer.png") });

  // Non-terminal hotkey isolation: while Editor is focused, Ctrl+Alt+T must NOT create terminal tab!
  const termTabsBeforeHotkey = await page.locator("[data-tab-id]").count();
  await page.keyboard.press("Control+Alt+t");
  await page.waitForTimeout(180);
  record("Focused editor prevents terminal Ctrl+Alt+T stealing", (await page.locator("[data-tab-id]").count()) === termTabsBeforeHotkey);

  // Open srv-2 editor to same path /app.conf -> must be isolated!
  await page.locator('[data-taskbar-start="true"]').click();
  await page.locator('[data-start-app="files"]').click();
  await page.locator('[data-start-server="srv-2"] button').first().click();
  const filesWin2 = page.locator('[data-window-app="files"]').nth(1);
  await filesWin2.getByText("app.conf").waitFor();
  await filesWin2.getByText("app.conf").dblclick();
  await page.waitForFunction(() => document.querySelectorAll('[data-window-app="editor"]').length === 3);
  const edSrv2Id = await page.locator('[data-window-app="editor"]').nth(2).getAttribute("data-desktop-window");
  const edSrv2 = page.locator(`[data-desktop-window="${edSrv2Id}"]`);
  await edSrv2.locator(".monaco-editor").waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  const srv2Text = await edSrv2.locator(".view-lines").innerText();
  const srv2Dirty = await edSrv2.locator('span[aria-label="有未保存更改"]').count();
  record(
    "Same file path on different servers is strictly isolated",
    !srv2Text.includes("SHARED_EDIT") && srv2Text.includes("frankfurt.local") && srv2Dirty === 0,
    `srv2Dirty=${srv2Dirty}`,
  );

  // Close Editor A1 (first holder) -> closes WITHOUT prompting & WITHOUT losing A2 unsaved edit!
  await ensureVisible(ed1, ed1Id);
  await ed1.locator('button[aria-label="关闭"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-window-app="editor"]').length === 2);
  const ed2StillDirty = await ed2.locator('span[aria-label="有未保存更改"]').count();
  record("Closing first shared editor holder does not prompt or lose edits", ed2StillDirty > 0 && (await page.locator('[role="alertdialog"]').count()) === 0);

  // Focus Editor A2, then double-click readme.md in srv-1 File Manager -> activates MRU Editor A2!
  await ensureVisible(ed2, ed2Id);
  await ensureVisible(filesWin1, await filesWin1.getAttribute("data-desktop-window"));
  await filesWin1.getByText("readme.md").dblclick();
  await page.waitForTimeout(400);
  record(
    "File Manager double-click reuses MRU editor for same server",
    (await page.locator('[data-window-app="editor"]').count()) === 2,
  );
  record("MRU editor received readme.md tab", await ed2.getByText("readme.md").count() > 0);

  // Close Editor A2 (last holder of dirty srv-1:/app.conf) -> triggers unsaved ConfirmDialog, Cancel preserves!
  await ensureVisible(ed2, ed2Id);
  await ed2.locator('button[aria-label="关闭"]').click();
  await page.locator('[role="alertdialog"]').waitFor({ timeout: 2000 });
  await page.locator('[role="alertdialog"] button').filter({ hasText: "取消" }).click();
  await page.waitForTimeout(150);
  record("Closing last dirty editor prompts and Cancel keeps window & edits", (await page.locator('[data-window-app="editor"]').count()) === 2);

  // ===== 4. Settings: Live Effects, Save Failure/Retry, Per-User Persistence on Reload =====
  await ensureVisible(win1, win1Id);
  await win1.locator('button[aria-label="终端设置"]').click();
  await page.locator('[data-window-app="settings"]').waitFor();
  const settingsWin = page.locator('[data-window-app="settings"]').first();
  await settingsWin.locator('[data-settings-nav="taskbar"]').click();
  // Toggle show clock live!
  await settingsWin.locator('button[role="switch"][aria-label="显示时钟"]').click();
  await page.waitForTimeout(120);
  const clockAfterOff = await page.locator('[data-desktop-taskbar="true"]').innerText();
  await settingsWin.locator('button[role="switch"][aria-label="显示时钟"]').click();
  await page.waitForTimeout(120);
  record("Settings taskbar clock toggle applies live", !/\d{2}:\d{2}/.test(clockAfterOff));

  // Toggle desktop icons live
  await settingsWin.locator('[data-settings-nav="personalization"]').click();
  await settingsWin.locator('button[role="switch"][aria-label="显示桌面图标"]').click();
  await page.waitForTimeout(120);
  const iconsHidden = (await page.locator("[data-desktop-icon]").count()) === 0;
  await settingsWin.locator('button[role="switch"][aria-label="显示桌面图标"]').click();
  await page.waitForTimeout(120);
  record("Settings show desktop icons toggle applies live", iconsHidden && (await page.locator("[data-desktop-icon]").count()) === 5);

  // Simulated theme save failure + retry
  failThemeWrites = true;
  await settingsWin.locator('[data-settings-nav="terminal"]').click();
  await settingsWin.locator('button[aria-label="增大字号"]').click();
  await page.locator('[data-settings-save-error="true"]').waitFor({ timeout: 2000 });
  failThemeWrites = false;
  const [retryRes] = await Promise.all([
    page.waitForResponse((res) => res.url().includes("/api/admin/theme/settings") && res.status() === 200, { timeout: 3000 }),
    page.locator('[data-settings-save-error="true"] button').click(),
  ]);
  await page.waitForFunction(() => !document.querySelector('[data-settings-save-error="true"]'), { timeout: 2000 });
  record("Settings save failure banner & retry work", retryRes.ok() && themeWrites >= 1, `writes=${themeWrites}`);

  // Close settings cleanly
  await settingsWin.locator('button[aria-label="关闭"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-window-app="settings"]').length === 0);

  // Genuine terminal close sends terminate
  const termBeforeClose = wsEvents.filter((e) => e.type === "terminate").length;
  await ensureVisible(win2, win2Id);
  await win2.locator('button[aria-label="关闭"]').click();
  await page.waitForFunction((n) => document.querySelectorAll('[data-window-app="terminal"]').length === n, 1);
  await page.waitForTimeout(150);
  const termAfterClose = wsEvents.filter((e) => e.type === "terminate").length;
  record("Closing terminal window sends terminate frame", termAfterClose > termBeforeClose, `${termBeforeClose}->${termAfterClose}`);

  // ===== 5. Taskbar Right-click Context Menu & Drag Reorder =====
  const itemsBeforeReorder = await page.locator("[data-taskbar-item]").evaluateAll((els) => els.map((e) => e.dataset.taskbarItem));
  const firstItem = page.locator("[data-taskbar-item]").first();
  const secondItem = page.locator("[data-taskbar-item]").nth(1);
  const b1 = await firstItem.boundingBox();
  const b2 = await secondItem.boundingBox();
  await page.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2);
  await page.mouse.down();
  await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const itemsAfterReorder = await page.locator("[data-taskbar-item]").evaluateAll((els) => els.map((e) => e.dataset.taskbarItem));
  record(
    "Taskbar drag reorder changes item order",
    itemsBeforeReorder[0] !== itemsAfterReorder[0],
    `${itemsBeforeReorder.slice(0, 2).join(",")} -> ${itemsAfterReorder.slice(0, 2).join(",")}`,
  );

  // Taskbar right-click menu -> Pin
  const targetTbId = itemsAfterReorder[0];
  await page.locator(`[data-taskbar-item="${targetTbId}"] button`).click({ button: "right" });
  await page.locator('[role="menuitem"]').filter({ hasText: "置顶窗口" }).click();
  await page.waitForFunction((id) => document.querySelector(`[data-desktop-window="${id}"]`)?.getAttribute("data-window-pinned") === "true", targetTbId);
  record("Taskbar right-click menu pins window", true);

  // ===== 6. Exact 5 / 10 / 20 Taskbar Items (bounded stability wait!) =====
  const openMonitorsToCount = async (targetCount) => {
    let cur = await page.locator("[data-taskbar-item]").count();
    while (cur < targetCount) {
      await page.locator('[data-taskbar-start="true"]').click();
      await page.locator('[data-start-app="monitor"]').click();
      await page.locator('[data-start-server="srv-1"] button').first().click();
      cur += 1;
      await page.waitForFunction((n) => document.querySelectorAll("[data-taskbar-item]").length === n, cur);
    }
  };

  await openMonitorsToCount(5);
  const w5 = await waitForTaskbarSettled(page, 5, 220, 262);
  record("Taskbar EXACT 5 items equal width, no overflow", w5.length === 5 && (await page.locator('[data-desktop-taskbar="true"] button[aria-label*="滚动"]').count()) === 0, JSON.stringify({ count: w5.length, min: Math.min(...w5), max: Math.max(...w5) }));

  await openMonitorsToCount(10);
  const w10 = await waitForTaskbarSettled(page, 10, 120, 132);
  record("Taskbar EXACT 10 items compress cleanly", w10.length === 10 && Math.min(...w10) >= 120, JSON.stringify({ count: w10.length, min: Math.min(...w10), max: Math.max(...w10) }));

  await openMonitorsToCount(20);
  const w20 = await waitForTaskbarSettled(page, 20, 119, 121);
  const scrollBtns20 = await page.locator('[data-desktop-taskbar="true"] button[aria-label*="滚动"]').count();
  record("Taskbar EXACT 20 items at 120px with overflow scroll buttons", w20.length === 20 && scrollBtns20 === 2, JSON.stringify({ count: w20.length, min: Math.min(...w20), max: Math.max(...w20), scrollBtns: scrollBtns20 }));
  await page.screenshot({ path: path.join(SHOT_DIR, "06-taskbar-20-overflow.png") });

  // Shared polling check with many monitor windows open
  const pollBefore = statusPollCount;
  await page.waitForTimeout(2200);
  const pollDelta = statusPollCount - pollBefore;
  record("Shared status poller does NOT multiply per monitor window", pollDelta <= 2, `pollsIn2.2s=${pollDelta}`);

  // Verify desktop prefs saved per user in localStorage & reload does NOT auto-restore windows!
  const storedPrefs = await page.evaluate(() => localStorage.getItem("komari:desktop:prefs:v1:admin-1"));
  record("Desktop preferences persisted per user in localStorage", Boolean(storedPrefs));
  await page.evaluate(() => {
    window.onbeforeunload = null;
  });
  page.once("dialog", (d) => d.accept());
  await page.goto(`${BASE_URL}/terminal`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-komari-desktop="true"]').waitFor({ timeout: 15000 });
  record("Reload does NOT auto-restore open windows or files", (await page.locator("[data-desktop-window]").count()) === 0);
  await ctx.close();

  // ===== 7. English Locale Check (no hardcoded Chinese leaks!) =====
  resetMockState();
  const ctxEn = await setupContext({ viewport: { width: 1440, height: 900 }, locale: "en" });
  const pEn = await ctxEn.newPage();
  await pEn.goto(`${BASE_URL}/terminal`, { waitUntil: "domcontentloaded" });
  await pEn.locator('[data-komari-desktop="true"]').waitFor();
  await pEn.locator('[data-taskbar-start="true"]').click();
  await pEn.locator('[data-start-menu="true"]').waitFor();
  const enStartText = await pEn.locator('[data-start-menu="true"]').innerText();
  await pEn.locator('[data-start-app="settings"]').click();
  await pEn.locator('[data-window-app="settings"]').waitFor();
  await pEn.waitForTimeout(200);
  const enSettingsText = await pEn.locator('[data-window-app="settings"]').innerText();
  const hasCjk = /[\u4e00-\u9fff]/.test(enStartText) || /[\u4e00-\u9fff]/.test(enSettingsText);
  record("English locale Start Menu & Settings have zero CJK leaks", !hasCjk && enSettingsText.includes("Personalization"), `hasCjk=${hasCjk}`);
  await pEn.screenshot({ path: path.join(SHOT_DIR, "07-settings-en.png") });
  await ctxEn.close();

  // ===== 8. Original Terminal Onboarding Guide Regression Check =====
  resetMockState([]);
  const ctxGuide = await setupContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
  const pGuide = await ctxGuide.newPage();
  await pGuide.goto(`${BASE_URL}/terminal?uuid=srv-1`, { waitUntil: "domcontentloaded" });
  await pGuide.locator('[data-window-app="terminal"]').waitFor({ timeout: 15000 });
  await pGuide.locator('.km-guide-layer[data-ready="true"]').waitFor({ timeout: 15000 });
  const guideTitle = await pGuide.locator(".km-guide-title").innerText();
  await pGuide.screenshot({ path: path.join(SHOT_DIR, "08-onboarding-guide.png") });
  await pGuide.getByRole("button", { name: "跳过指引" }).or(pGuide.getByRole("button", { name: "下一步" })).first().click();
  record("TerminalGuide onboarding renders and responds on /terminal?uuid=", Boolean(guideTitle.trim()), guideTitle);
  await ctxGuide.close();

  // ===== 9. Narrow Mobile Viewport (390x844) + Horizontal Top Start Menu =====
  resetMockState();
  const ctxMob = await setupContext({ viewport: { width: 390, height: 844 }, locale: "zh-CN" });
  const pMob = await ctxMob.newPage();
  await pMob.goto(`${BASE_URL}/terminal?uuid=srv-1`, { waitUntil: "domcontentloaded" });
  await pMob.locator('[data-window-app="terminal"]').waitFor({ timeout: 15000 });
  const mobWin = pMob.locator('[data-window-app="terminal"]').first();
  const mobBox = await mobWin.boundingBox();
  const mobMax = await mobWin.getAttribute("data-window-maximized");
  record(
    "Narrow mobile auto-maximizes window above 44px taskbar",
    mobMax === "true" && Math.abs(mobBox.width - 390) <= 2 && Math.abs(mobBox.height - 800) <= 2,
    `w=${Math.round(mobBox.width)}, h=${Math.round(mobBox.height)}`,
  );
  await pMob.locator('[data-taskbar-start="true"]').click();
  await pMob.locator('[data-start-menu="true"]').waitFor();
  const mAppsBox = await pMob.locator('[data-start-apps-pane="true"]').boundingBox();
  const mSearchBox = await pMob.locator('[data-start-search="true"]').boundingBox();
  record(
    "Narrow Start Menu places app strip ABOVE server search",
    Boolean(mAppsBox && mSearchBox && mAppsBox.y + mAppsBox.height <= mSearchBox.y + 4),
    `appsBottom=${Math.round((mAppsBox?.y ?? 0) + (mAppsBox?.height ?? 0))}, searchY=${Math.round(mSearchBox?.y ?? 0)}`,
  );
  await pMob.screenshot({ path: path.join(SHOT_DIR, "09-mobile-start-menu.png") });
  await ctxMob.close();

  // ===== 10. Draggable Desktop Icons & Right-Click Arrange Menu =====
  resetMockState();
  const ctxIcons = await setupContext({ viewport: { width: 1280, height: 800 }, locale: "zh-CN" });
  const pIcons = await ctxIcons.newPage();
  await pIcons.goto(`${BASE_URL}/terminal`, { waitUntil: "domcontentloaded" });
  await pIcons.locator('[data-desktop-icon="terminal"]').waitFor({ timeout: 15000 });
  const termStart = await pIcons.locator('[data-desktop-icon="terminal"]').getAttribute("data-desktop-icon-pos");
  const filesStart = await pIcons.locator('[data-desktop-icon="files"]').getAttribute("data-desktop-icon-pos");
  const termBox = await pIcons.locator('[data-desktop-icon="terminal"]').boundingBox();
  const filesBox = await pIcons.locator('[data-desktop-icon="files"]').boundingBox();
  // Drag terminal icon onto files icon to swap
  await pIcons.mouse.move(termBox.x + termBox.width / 2, termBox.y + termBox.height / 2);
  await pIcons.mouse.down();
  await pIcons.mouse.move(filesBox.x + filesBox.width / 2, filesBox.y + filesBox.height / 2, { steps: 10 });
  await pIcons.mouse.up();
  await pIcons.waitForTimeout(150);
  const termSwapped = await pIcons.locator('[data-desktop-icon="terminal"]').getAttribute("data-desktop-icon-pos");
  const filesSwapped = await pIcons.locator('[data-desktop-icon="files"]').getAttribute("data-desktop-icon-pos");
  record(
    "Dragging icon onto another swaps their positions cleanly",
    termSwapped === filesStart && filesSwapped === termStart,
    `terminal: ${termStart}->${termSwapped}, files: ${filesStart}->${filesSwapped}`,
  );
  // Right-click empty desktop -> Arrange horizontally -> Turn off snap -> Reset
  await pIcons.mouse.click(720, 360, { button: "right" });
  await pIcons.locator('[data-desktop-context-menu="true"]').waitFor({ timeout: 5000 });
  await pIcons.locator('[data-desktop-menu-action="arrange-row"]').click();
  await pIcons.waitForTimeout(150);
  const rowPos1 = (await pIcons.locator('[data-desktop-icon="terminal"]').getAttribute("data-desktop-icon-pos")).split(",").map(Number);
  const rowPos2 = (await pIcons.locator('[data-desktop-icon="files"]').getAttribute("data-desktop-icon-pos")).split(",").map(Number);
  record(
    "Desktop context menu arranges icons horizontally",
    rowPos1[1] === rowPos2[1] && rowPos2[0] > rowPos1[0],
    `terminal=${rowPos1.join(",")}, files=${rowPos2.join(",")}`,
  );
  await pIcons.mouse.click(720, 360, { button: "right" });
  await pIcons.locator('[data-desktop-menu-action="toggle-snap"]').click();
  await pIcons.waitForTimeout(100);
  const snapOff = await pIcons.locator('[data-desktop-icons="true"]').getAttribute("data-desktop-icons-snap");
  const settingsBox = await pIcons.locator('[data-desktop-icon="settings"]').boundingBox();
  await pIcons.mouse.move(settingsBox.x + settingsBox.width / 2, settingsBox.y + settingsBox.height / 2);
  await pIcons.mouse.down();
  await pIcons.mouse.move(settingsBox.x + settingsBox.width / 2 + 137, settingsBox.y + settingsBox.height / 2 + 83, { steps: 8 });
  await pIcons.mouse.up();
  await pIcons.waitForTimeout(150);
  const freePos = (await pIcons.locator('[data-desktop-icon="settings"]').getAttribute("data-desktop-icon-pos")).split(",").map(Number);
  record(
    "Free placement preserves non-grid pixel coordinates",
    snapOff === "false" && freePos[0] % 92 !== 16 && freePos[1] % 96 !== 16,
    `settings=${freePos.join(",")}`,
  );
  await pIcons.mouse.click(720, 360, { button: "right" });
  await pIcons.locator('[data-desktop-menu-action="reset"]').click();
  await pIcons.waitForTimeout(150);
  const resetTerm = await pIcons.locator('[data-desktop-icon="terminal"]').getAttribute("data-desktop-icon-pos");
  record("Desktop context menu resets icon positions", resetTerm === termStart, `terminal=${resetTerm}`);
  await ctxIcons.close();

  const relevantConsoleErrors = consoleErrors.filter(
    (msg) =>
      !msg.includes("favicon") &&
      !msg.includes("404") &&
      !msg.includes("ResizeObserver") &&
      !msg.includes("status of 500"),
  );
  record("Zero uncaught page errors", pageErrors.length === 0, pageErrors.join(" | "));
  record("Zero unexpected console errors", relevantConsoleErrors.length === 0, relevantConsoleErrors.join(" | "));

  const report = {
    timestamp: new Date().toISOString(),
    results,
    perfMetrics,
    passed: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    wsEventsSummary: {
      opens: wsEvents.filter((e) => e.type === "open").length,
      terminates: wsEvents.filter((e) => e.type === "terminate").length,
      closes: wsEvents.filter((e) => e.type === "close").length,
    },
    consoleErrors,
    pageErrors,
  };
  await writeFile(path.join(OUT_DIR, "desktop-e2e-report.json"), JSON.stringify(report, null, 2));
  console.log(`\nSummary: ${report.passed} passed, ${report.failed} failed`);
  if (report.failed > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
