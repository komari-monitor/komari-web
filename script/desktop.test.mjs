import assert from "node:assert/strict";
import test from "node:test";
import {
  APP_MIN_SIZES,
  bringWindowToFront,
  clampWindowInsideViewport,
  clampWindowRect,
  computeCascadeAllRects,
  computeCascadeRect,
  computeSnapRegion,
  computeTaskbarTabLayout,
  computeTileRects,
  getSnapRect,
  getTopmostVisibleWindowId,
  isNarrowViewport,
  MIN_VISIBLE_WINDOW_X,
  reorderIds,
  resizeRectByHandle,
  sortWindowsByStack,
  TASKBAR_HEIGHT,
  WINDOW_TITLEBAR_HEIGHT,
} from "../src/pages/terminal/desktop/desktopGeometry.ts";
import {
  DEFAULT_DESKTOP_PREFERENCES,
  parseDesktopPreferences,
} from "../src/pages/terminal/desktop/desktopTypes.ts";
import {
  DESKTOP_ICON_CELL_HEIGHT,
  DESKTOP_ICON_CELL_WIDTH,
  DESKTOP_ICON_MARGIN,
  getDefaultIconPositions,
  moveIconsWithSnap,
  parseDesktopIconPositions,
  parseDesktopShortcuts,
  resolveIconPositions,
} from "../src/pages/terminal/desktop/desktopIconLayout.ts";
import {
  formatCdCommandForTerminal,
  formatShellPathsForTerminal,
} from "../src/pages/terminal/desktop/remoteFileDrag.ts";
import {
  canMovePathsToDir,
  closeExplorerTab,
  createExplorerTab,
  formatOctalMode,
  formatRwxString,
  isInvalidMoveTarget,
  nextSortConfig,
  parseOctalMode,
  pushTabHistory,
  reorderExplorerTabs,
  sortExplorerFiles,
  stepTabHistory,
} from "../src/pages/terminal/explorer/explorerUtils.ts";

test("clampWindowRect allows Windows-style off-screen drag while keeping titlebar reachable", () => {
  const inside = clampWindowInsideViewport(
    { x: -120, y: -40, width: 2000, height: 1200 },
    1280,
    720,
    TASKBAR_HEIGHT,
    380,
    260,
  );
  assert.equal(inside.x, 0);
  assert.equal(inside.y, 0);
  assert.equal(inside.width, 1280);
  assert.equal(inside.height, 720 - TASKBAR_HEIGHT);

  const pushedOffBottomAndSides = clampWindowRect(
    { x: 1400, y: 800, width: 500, height: 400 },
    1280,
    720,
    TASKBAR_HEIGHT,
    380,
    260,
  );
  assert.equal(pushedOffBottomAndSides.x, 1280 - MIN_VISIBLE_WINDOW_X);
  assert.equal(pushedOffBottomAndSides.y, 720 - TASKBAR_HEIGHT - WINDOW_TITLEBAR_HEIGHT);
  assert.ok(pushedOffBottomAndSides.y + pushedOffBottomAndSides.height > 720 - TASKBAR_HEIGHT);

  const pushedOffLeft = clampWindowRect(
    { x: -600, y: -20, width: 500, height: 400 },
    1280,
    720,
    TASKBAR_HEIGHT,
    380,
    260,
  );
  assert.equal(pushedOffLeft.x, MIN_VISIBLE_WINDOW_X - 500);
  assert.equal(pushedOffLeft.y, 0);
});

test("computeCascadeRect offsets multiple instances without leaving viewport", () => {
  const first = computeCascadeRect("terminal", 0, 1280, 720, null, TASKBAR_HEIGHT);
  const second = computeCascadeRect("terminal", 1, 1280, 720, null, TASKBAR_HEIGHT);
  const third = computeCascadeRect("terminal", 2, 1280, 720, null, TASKBAR_HEIGHT);
  assert.notDeepEqual(first, second);
  assert.notDeepEqual(second, third);
  for (const r of [first, second, third]) {
    assert.ok(r.x >= 0 && r.y >= 0);
    assert.ok(r.x + r.width <= 1280);
    assert.ok(r.y + r.height <= 720 - TASKBAR_HEIGHT);
  }
  const saved = { x: 80, y: 40, width: 700, height: 460 };
  const restored = computeCascadeRect("terminal", 0, 1280, 720, saved, TASKBAR_HEIGHT);
  assert.deepEqual(restored, saved);
});

test("computeSnapRegion and getSnapRect cover left/right/maximize without covering taskbar", () => {
  assert.equal(computeSnapRegion(5, 300, 1280, 720, TASKBAR_HEIGHT, true), "left");
  assert.equal(computeSnapRegion(1275, 300, 1280, 720, TASKBAR_HEIGHT, true), "right");
  assert.equal(computeSnapRegion(640, 4, 1280, 720, TASKBAR_HEIGHT, true), "maximize");
  assert.equal(computeSnapRegion(640, 300, 1280, 720, TASKBAR_HEIGHT, true), null);
  assert.equal(computeSnapRegion(5, 300, 1280, 720, TASKBAR_HEIGHT, false), null);

  const left = getSnapRect("left", 1280, 720, TASKBAR_HEIGHT);
  assert.deepEqual(left, { x: 0, y: 0, width: 640, height: 676 });
  const right = getSnapRect("right", 1280, 720, TASKBAR_HEIGHT);
  assert.deepEqual(right, { x: 640, y: 0, width: 640, height: 676 });
  const max = getSnapRect("maximize", 1280, 720, TASKBAR_HEIGHT);
  assert.deepEqual(max, { x: 0, y: 0, width: 1280, height: 676 });
});

test("resizeRectByHandle supports all 8 directions with min/max clamping", () => {
  const start = { x: 200, y: 120, width: 500, height: 360 };
  const se = resizeRectByHandle(start, "se", 100, 80, 1280, 720, TASKBAR_HEIGHT, 340, 240);
  assert.deepEqual(se, { x: 200, y: 120, width: 600, height: 440 });

  const nw = resizeRectByHandle(start, "nw", -50, -40, 1280, 720, TASKBAR_HEIGHT, 340, 240);
  assert.deepEqual(nw, { x: 150, y: 80, width: 550, height: 400 });

  // Shrink past minimum clamps cleanly without moving opposite anchor edge
  const shrinkW = resizeRectByHandle(start, "w", 400, 0, 1280, 720, TASKBAR_HEIGHT, 340, 240);
  assert.equal(shrinkW.width, 340);
  assert.equal(shrinkW.x + shrinkW.width, start.x + start.width);

  const shrinkN = resizeRectByHandle(start, "n", 0, 400, 1280, 720, TASKBAR_HEIGHT, 340, 240);
  assert.equal(shrinkN.height, 240);
  assert.equal(shrinkN.y + shrinkN.height, start.y + start.height);

  // Respect taskbar bottom bound on south resize
  const southClamp = resizeRectByHandle(start, "s", 0, 900, 1280, 720, TASKBAR_HEIGHT, 340, 240);
  assert.equal(southClamp.y + southClamp.height, 720 - TASKBAR_HEIGHT);
});

test("computeTaskbarTabLayout matches TerminalTabBar algorithm for 1/5/10/20 tabs", () => {
  const width = 1000;
  const one = computeTaskbarTabLayout(width, 1, 120, 260, 56, 4);
  assert.equal(one.hasOverflow, false);
  assert.equal(one.tabWidth, 260);

  const five = computeTaskbarTabLayout(width, 5, 120, 260, 56, 4);
  assert.equal(five.hasOverflow, false);
  assert.equal(five.tabWidth, 196);

  const ten = computeTaskbarTabLayout(width, 10, 120, 260, 56, 4);
  assert.equal(ten.hasOverflow, true);
  assert.equal(ten.tabWidth, 120);

  const twenty = computeTaskbarTabLayout(width, 20, 120, 260, 56, 4);
  assert.equal(twenty.hasOverflow, true);
  assert.equal(twenty.tabWidth, 120);
});

test("window stacking keeps multiple pinned windows above unpinned windows", () => {
  const wins = [
    { id: "a", pinned: false, minimized: false, zIndex: 1 },
    { id: "b", pinned: true, minimized: false, zIndex: 2 },
    { id: "c", pinned: false, minimized: false, zIndex: 5 },
    { id: "d", pinned: true, minimized: false, zIndex: 3 },
  ];
  const sorted = sortWindowsByStack(wins);
  assert.deepEqual(
    sorted.map((w) => w.id),
    ["a", "c", "b", "d"],
  );
  assert.equal(getTopmostVisibleWindowId(wins), "d");

  const raised = bringWindowToFront(wins, "a");
  assert.equal(sortWindowsByStack(raised).at(-1)?.id, "d");

  const minimizedTop = wins.map((w) => (w.id === "d" ? { ...w, minimized: true } : w));
  assert.equal(getTopmostVisibleWindowId(minimizedTop), "b");
});

test("reorderIds moves taskbar items predictably", () => {
  assert.deepEqual(reorderIds(["a", "b", "c", "d"], "a", "c"), ["b", "c", "a", "d"]);
  assert.deepEqual(reorderIds(["a", "b", "c", "d"], "d", "b"), ["a", "d", "b", "c"]);
  assert.deepEqual(reorderIds(["a", "b"], "missing", "a"), ["a", "b"]);
});

test("parseDesktopPreferences clamps malformed values and enforces invariants", () => {
  const parsed = parseDesktopPreferences({
    windowOpacity: 999,
    taskbarOpacity: -5,
    taskbarBlur: 999,
    taskbarMinWidth: 180,
    taskbarMaxWidth: 120,
    editorFontSize: 2,
    editorTabSize: 7,
    filesSortField: "invalid",
    filesDoubleClickBehavior: "new",
    defaultOpenApp: "bogus",
  });
  assert.equal(parsed.windowOpacity, 100);
  assert.equal(parsed.taskbarOpacity, 0);
  assert.equal(parsed.taskbarBlur, 60);
  assert.equal(parsed.taskbarMinWidth, 180);
  assert.equal(parsed.taskbarMaxWidth, 180);
  assert.equal(parsed.editorFontSize, 8);
  assert.equal(parsed.editorTabSize, DEFAULT_DESKTOP_PREFERENCES.editorTabSize);
  assert.equal(parsed.filesSortField, "name");
  assert.equal(parsed.filesDoubleClickBehavior, "new");
  assert.equal(parsed.defaultOpenApp, "terminal");
});

test("isNarrowViewport identifies narrow mobile viewports", () => {
  assert.equal(isNarrowViewport(390), true);
  assert.equal(isNarrowViewport(768), true);
  assert.equal(isNarrowViewport(1280), false);
  assert.ok(APP_MIN_SIZES.terminal.width >= 320);
  assert.ok(APP_MIN_SIZES.files.width >= 480);
});

test("parseDesktopPreferences validates Explorer view & pane preferences", () => {
  const parsed = parseDesktopPreferences({
    filesViewMode: "grid-lg",
    filesShowNavPane: false,
    filesShowDetailsPane: true,
  });
  assert.equal(parsed.filesViewMode, "grid-lg");
  assert.equal(parsed.filesShowNavPane, false);
  assert.equal(parsed.filesShowDetailsPane, true);

  const fallback = parseDesktopPreferences({ filesViewMode: "bogus" });
  assert.equal(fallback.filesViewMode, "details");
  assert.equal(fallback.filesShowNavPane, true);
  assert.equal(fallback.filesShowDetailsPane, false);
});

test("explorer octal <-> rwx permission conversion round-trips cleanly", () => {
  const p755 = parseOctalMode("0755");
  assert.ok(p755);
  assert.equal(formatOctalMode(p755), "0755");
  assert.equal(formatRwxString(p755), "rwxr-xr-x");

  const p4750 = parseOctalMode("4750");
  assert.ok(p4750);
  assert.equal(formatOctalMode(p4750), "4750");
  assert.equal(formatRwxString(p4750), "rwsr-x---");

  const p1777 = parseOctalMode("1777");
  assert.ok(p1777);
  assert.equal(formatRwxString(p1777), "rwxrwxrwt");

  assert.equal(parseOctalMode("0999"), null);
  assert.equal(parseOctalMode("abc"), null);
});

test("explorer tab history, closing, reordering, and move guards work correctly", () => {
  let tab = createExplorerTab("t1", "/etc");
  tab = pushTabHistory(tab, "/etc/nginx");
  tab = pushTabHistory(tab, "/var/log");
  assert.deepEqual(tab.history, ["/etc", "/etc/nginx", "/var/log"]);
  assert.equal(tab.historyIndex, 2);

  const back1 = stepTabHistory(tab, -1);
  assert.ok(back1);
  assert.equal(back1.targetPath, "/etc/nginx");
  const back2 = stepTabHistory(back1.tab, -1);
  assert.ok(back2);
  assert.equal(back2.targetPath, "/etc");
  assert.equal(stepTabHistory(back2.tab, -1), null);

  const branched = pushTabHistory(back1.tab, "/opt");
  assert.deepEqual(branched.history, ["/etc", "/etc/nginx", "/opt"]);

  const t2 = createExplorerTab("t2", "/home");
  const t3 = createExplorerTab("t3", "/tmp");
  const reordered = reorderExplorerTabs([tab, t2, t3], "t1", "t3");
  assert.deepEqual(reordered.map((x) => x.id), ["t2", "t3", "t1"]);

  const closed = closeExplorerTab([tab, t2, t3], "t2", "t2");
  assert.deepEqual(closed.tabs.map((x) => x.id), ["t1", "t3"]);
  assert.equal(closed.activeTabId, "t3");

  assert.equal(isInvalidMoveTarget("/etc", "/etc/nginx"), true);
  assert.equal(isInvalidMoveTarget("/etc", "/etc"), true);
  assert.equal(isInvalidMoveTarget("/etc/nginx", "/var/www"), false);
});

test("sortExplorerFiles supports type/size/owner sorting with foldersFirst toggle", () => {
  const sample = [
    { name: "z.txt", path: "/z.txt", is_dir: false, is_symlink: false, size: 10, mode: "", mode_octal: "0644", uid: 0, gid: 0, owner: "root", group: "root", modified_at: "2026-01-01T00:00:00Z" },
    { name: "alpha", path: "/alpha", is_dir: true, is_symlink: false, size: 0, mode: "", mode_octal: "0755", uid: 0, gid: 0, owner: "www", group: "www", modified_at: "2026-01-02T00:00:00Z" },
    { name: "a.json", path: "/a.json", is_dir: false, is_symlink: false, size: 500, mode: "", mode_octal: "0600", uid: 0, gid: 0, owner: "app", group: "app", modified_at: "2026-01-03T00:00:00Z" },
  ];

  const bySizeDesc = sortExplorerFiles(sample, { field: "size", direction: "desc", foldersFirst: true });
  assert.deepEqual(bySizeDesc.map((f) => f.name), ["alpha", "a.json", "z.txt"]);

  const byTypeAsc = sortExplorerFiles(sample, { field: "type", direction: "asc", foldersFirst: false });
  assert.deepEqual(byTypeAsc.map((f) => f.name), ["a.json", "z.txt", "alpha"]);

  const toggled = nextSortConfig({ field: "name", direction: "asc", foldersFirst: true }, "name");
  assert.equal(toggled.direction, "desc");
  const switched = nextSortConfig(toggled, "size");
  assert.equal(switched.field, "size");
  assert.equal(switched.direction, "desc");
});

test("desktop icon layout supports default column/row arrange, snap swap, free move, and multi-drag", () => {
  const appIds = ["terminal", "files", "editor", "monitor", "settings"];

  const colLayout = getDefaultIconPositions(appIds, 1280, 720, "column", TASKBAR_HEIGHT);
  assert.deepEqual(colLayout.terminal, { x: DESKTOP_ICON_MARGIN, y: DESKTOP_ICON_MARGIN });
  assert.deepEqual(colLayout.files, {
    x: DESKTOP_ICON_MARGIN,
    y: DESKTOP_ICON_MARGIN + DESKTOP_ICON_CELL_HEIGHT,
  });

  const rowLayout = getDefaultIconPositions(appIds, 1280, 720, "row", TASKBAR_HEIGHT);
  assert.deepEqual(rowLayout.files, {
    x: DESKTOP_ICON_MARGIN + DESKTOP_ICON_CELL_WIDTH,
    y: DESKTOP_ICON_MARGIN,
  });

  // Single drag onto occupied cell swaps cleanly when snapToGrid is true
  const swapped = moveIconsWithSnap(
    appIds,
    colLayout,
    ["terminal"],
    { x: 0, y: DESKTOP_ICON_CELL_HEIGHT },
    1280,
    720,
    true,
    TASKBAR_HEIGHT,
  );
  assert.deepEqual(swapped.terminal, colLayout.files);
  assert.deepEqual(swapped.files, colLayout.terminal);

  // Single drag to empty cell snaps cleanly to grid
  const movedEmpty = moveIconsWithSnap(
    appIds,
    colLayout,
    ["settings"],
    { x: DESKTOP_ICON_CELL_WIDTH * 3 + 12, y: -DESKTOP_ICON_CELL_HEIGHT * 2 - 9 },
    1280,
    720,
    true,
    TASKBAR_HEIGHT,
  );
  assert.deepEqual(movedEmpty.settings, {
    x: DESKTOP_ICON_MARGIN + DESKTOP_ICON_CELL_WIDTH * 3,
    y: DESKTOP_ICON_MARGIN + DESKTOP_ICON_CELL_HEIGHT * 2,
  });

  // Free placement preserves exact clamped pixel coordinates when snapToGrid is false
  const freeMoved = moveIconsWithSnap(
    appIds,
    colLayout,
    ["monitor"],
    { x: 243, y: 17 },
    1280,
    720,
    false,
    TASKBAR_HEIGHT,
  );
  assert.deepEqual(freeMoved.monitor, {
    x: colLayout.monitor.x + 243,
    y: colLayout.monitor.y + 17,
  });

  // Multi-drag moves both icons together without overlap
  const multiMoved = moveIconsWithSnap(
    appIds,
    colLayout,
    ["terminal", "files"],
    { x: DESKTOP_ICON_CELL_WIDTH * 2, y: 0 },
    1280,
    720,
    true,
    TASKBAR_HEIGHT,
  );
  assert.deepEqual(multiMoved.terminal, {
    x: DESKTOP_ICON_MARGIN + DESKTOP_ICON_CELL_WIDTH * 2,
    y: DESKTOP_ICON_MARGIN,
  });
  assert.deepEqual(multiMoved.files, {
    x: DESKTOP_ICON_MARGIN + DESKTOP_ICON_CELL_WIDTH * 2,
    y: DESKTOP_ICON_MARGIN + DESKTOP_ICON_CELL_HEIGHT,
  });

  // parseDesktopIconPositions sanitizes malformed entries and resolve avoids collisions
  const sanitized = parseDesktopIconPositions({
    terminal: { x: 100.6, y: 200.2 },
    files: { x: "bad", y: 50 },
    "shortcut-abc": { x: 400, y: 120 },
  });
  assert.deepEqual(sanitized, {
    terminal: { x: 101, y: 200 },
    "shortcut-abc": { x: 400, y: 120 },
  });

  const shortcuts = parseDesktopShortcuts([
    { id: "s1", kind: "file", label: "nginx.conf", serverUuid: "srv-1", path: "/etc/nginx/nginx.conf" },
    { id: "s1", kind: "file", label: "dup", serverUuid: "srv-1", path: "/dup" },
    { id: "s2", kind: "bogus", label: "bad", serverUuid: "srv-1" },
    { id: "s3", kind: "terminal", label: "Tokyo", serverUuid: "srv-1", path: "/opt" },
  ]);
  assert.equal(shortcuts.length, 2);
  assert.equal(shortcuts[0].path, "/etc/nginx/nginx.conf");
  assert.equal(shortcuts[1].kind, "terminal");

  const resolved = resolveIconPositions(
    appIds,
    { terminal: { x: 16, y: 16 }, files: { x: 16, y: 16 } },
    1280,
    720,
    true,
    TASKBAR_HEIGHT,
  );
  assert.notDeepEqual(resolved.terminal, resolved.files);

  const prefs = parseDesktopPreferences({
    desktopIconsSnapToGrid: false,
    desktopIconPositions: { editor: { x: 333, y: 222 } },
    editorDefaultRootDir: "/etc/nginx///",
  });
  assert.equal(prefs.desktopIconsSnapToGrid, false);
  assert.deepEqual(prefs.desktopIconPositions, { editor: { x: 333, y: 222 } });
  assert.equal(prefs.editorDefaultRootDir, "/etc/nginx");
  assert.equal(parseDesktopPreferences({ editorDefaultRootDir: "  ///  " }).editorDefaultRootDir, "/");
});

test("remoteFileDrag safely quotes POSIX and Windows PowerShell paths and cd commands", () => {
  assert.equal(
    formatShellPathsForTerminal(
      [{ path: "/etc/my app/it's.conf" }, { path: "/var/log/a.log" }],
      "Ubuntu 24.04",
    ),
    "'/etc/my app/it'\\''s.conf' '/var/log/a.log'",
  );
  assert.equal(
    formatCdCommandForTerminal("/srv/my folder", "Debian 12"),
    "cd '/srv/my folder'\r",
  );
  assert.equal(
    formatShellPathsForTerminal([{ path: "C:\\Users\\O'Brien\\app.ini" }], "Windows Server"),
    "'C:\\Users\\O''Brien\\app.ini'",
  );
  assert.equal(
    formatCdCommandForTerminal("C:\\Program Files\\App", "Windows 11"),
    "Set-Location -LiteralPath 'C:\\Program Files\\App'\r",
  );
});

test("computeTileRects and computeCascadeAllRects arrange multiple windows inside usable viewport", () => {
  const pair = computeTileRects(["a", "b"], 1280, 720, TASKBAR_HEIGHT, 8);
  assert.ok(pair.a.x + pair.a.width < pair.b.x);
  assert.equal(pair.a.y, 8);
  assert.equal(pair.b.y, 8);
  assert.equal(pair.a.y + pair.a.height, 720 - TASKBAR_HEIGHT - 8);

  const trio = computeTileRects(["a", "b", "c"], 1280, 720, TASKBAR_HEIGHT, 8);
  assert.ok(trio.c.width > trio.a.width); // last row expands cleanly across full width
  for (const r of Object.values(trio)) {
    assert.ok(r.x >= 0 && r.y >= 0);
    assert.ok(r.x + r.width <= 1280);
    assert.ok(r.y + r.height <= 720 - TASKBAR_HEIGHT);
  }

  const cascaded = computeCascadeAllRects(
    [
      { id: "w1", appId: "terminal" },
      { id: "w2", appId: "files" },
      { id: "w3", appId: "editor" },
    ],
    1280,
    720,
    TASKBAR_HEIGHT,
  );
  assert.ok(cascaded.w2.x > cascaded.w1.x && cascaded.w2.y > cascaded.w1.y);
  for (const r of Object.values(cascaded)) {
    assert.ok(r.x >= 0 && r.y >= 0);
    assert.ok(r.x + r.width <= 1280);
    assert.ok(r.y + r.height <= 720 - TASKBAR_HEIGHT);
  }
});

test("canMovePathsToDir rejects same-parent, self, and descendant destinations", () => {
  assert.equal(canMovePathsToDir(["/home/1/a.png"], "/home/1"), false);
  assert.equal(canMovePathsToDir(["/home/1/a.png"], "/home"), true);
  assert.equal(canMovePathsToDir(["/home/1/a.png"], "/"), true);
  assert.equal(canMovePathsToDir(["/a.png"], "/"), false);
  assert.equal(canMovePathsToDir(["/home/1"], "/home/1"), false);
  assert.equal(canMovePathsToDir(["/home/1"], "/home/1/sub"), false);
  assert.equal(canMovePathsToDir(["/home/1/a.png", "/home/2/b.png"], "/home/1"), true);
  assert.equal(canMovePathsToDir(["C:/a.png"], "C:/"), false);
  assert.equal(canMovePathsToDir(["C:/Users/a.png"], "C:/"), true);
});
