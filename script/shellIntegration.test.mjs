import assert from "node:assert/strict";
import test from "node:test";
import {
  applyAgentMeta,
  applyOsc133,
  applyOsc633,
  applyOsc7,
  createInitialShellInfo,
  decodeOsc633Value,
  formatSmartTabTitle,
  getPathBasename,
  isShellProcessName,
  parseOsc7Cwd,
} from "../src/pages/terminal/shellIntegration.ts";

test("decodeOsc633Value handles hex and single-pass escapes", () => {
  assert.equal(decodeOsc633Value("/var/log"), "/var/log");
  assert.equal(decodeOsc633Value("a\\x3bb\\n c\\r\\\\x3b"), "a;b\n c\r\\x3b");
  assert.equal(decodeOsc633Value("echo foo\\;bar"), "echo foo;bar");
});

test("parseOsc7Cwd decodes file URIs on Unix and Windows", () => {
  assert.equal(parseOsc7Cwd("file://host/var/log%20app"), "/var/log app");
  assert.equal(parseOsc7Cwd("file:///C:/Users/Alice"), "C:/Users/Alice");
  assert.equal(parseOsc7Cwd("invalid://path"), null);
});

test("applyOsc633 tracks CWD, promptInput, exitCode, seenSequences, and rich quality", () => {
  let info = createInitialShellInfo();
  info = applyOsc633(info, "P;Cwd=/root/my\\x3bdir");
  assert.equal(info.cwd, "/root/my;dir");
  assert.equal(info.quality, "basic");

  info = applyOsc633(info, "A");
  info = applyOsc633(info, "B");
  info = applyOsc633(info, "E;sleep\\x3b2");
  assert.equal(info.promptInput, "sleep;2");

  info = applyOsc633(info, "C");
  assert.equal(info.isCommandRunning, true);

  info = applyOsc633(info, "D;127");
  assert.equal(info.isCommandRunning, false);
  assert.equal(info.lastExitCode, 127);
  assert.equal(info.quality, "rich");
  assert.deepEqual(info.seenSequences, ["P", "A", "B", "E", "C", "D"]);
});

test("applyAgentMeta provides CWD fallback while prioritizing OSC CWD", () => {
  let info = createInitialShellInfo();
  info = applyAgentMeta(info, {
    pid: 44482,
    shell: "/bin/bash",
    cmdline: "/bin/bash --init-file /tmp/si.sh",
    fg_pid: 44499,
    fg_process: "htop",
    cwd: "/proc/fallback",
    shell_integration: true,
  });
  assert.equal(info.cwd, "/proc/fallback");
  assert.equal(info.meta?.fgProcess, "htop");

  info = applyOsc7(info, "file://container/srv/app");
  assert.equal(info.cwd, "/srv/app");

  info = applyOsc133(info, "D;0");
  assert.equal(info.lastExitCode, 0);
  assert.ok(info.seenSequences.includes("OSC7"));
  assert.ok(info.seenSequences.includes("D"));
});

test("formatSmartTabTitle Option A respects custom rename and single/multi-server modes", () => {
  assert.equal(getPathBasename("/var/log/"), "log");
  assert.equal(getPathBasename("/"), "/");
  assert.equal(getPathBasename("C:\\Users\\Admin\\"), "Admin");
  assert.equal(isShellProcessName("bash", "/bin/bash"), true);
  assert.equal(isShellProcessName("-zsh"), true);
  assert.equal(isShellProcessName("sleep", "/bin/bash"), false);

  let info = createInitialShellInfo();
  info = applyAgentMeta(info, {
    pid: 100,
    shell: "/bin/bash",
    fg_pid: 100,
    fg_process: "bash",
    cwd: "/var/log",
    shell_integration: true,
  });

  // 多主机模式：空闲时显示 主机名 - cwd末段
  assert.equal(
    formatSmartTabTitle({
      tab: { title: "Tokyo", terminalTitle: "root@tokyo" },
      serverName: "Tokyo",
      shellInfo: info,
    }),
    "Tokyo - log",
  );

  // 多主机模式：运行前景程序时显示 主机名 - 进程名
  info = applyAgentMeta(info, {
    pid: 100,
    shell: "/bin/bash",
    fg_pid: 205,
    fg_process: "agy",
    cwd: "/root",
    shell_integration: true,
  });
  assert.equal(
    formatSmartTabTitle({
      tab: { title: "Tokyo", terminalTitle: "root@tokyo" },
      serverName: "Tokyo",
      shellInfo: info,
    }),
    "Tokyo - agy",
  );

  // 单主机编辑器模式：显示 前景进程 - cwd末段
  assert.equal(
    formatSmartTabTitle({
      tab: { title: "Terminal 1" },
      serverName: "Tokyo",
      shellInfo: info,
      singleServerMode: true,
    }),
    "agy - root",
  );

  // 手动重命名保护：永远保留用户自定义名称
  assert.equal(
    formatSmartTabTitle({
      tab: { title: "My Production Tail", customTitle: true },
      serverName: "Tokyo",
      shellInfo: info,
    }),
    "My Production Tail",
  );
});
