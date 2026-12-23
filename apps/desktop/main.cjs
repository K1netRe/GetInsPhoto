// Electron 桌面壳：拉起本地 service（仅 127.0.0.1），原生窗口加载 Web 界面。
// 本机专用壳：依赖本机 Node 与项目目录（个人工具，非跨机分发安装包）。
const { app, BrowserWindow } = require("electron");
const { spawn } = require("node:child_process");
const { existsSync, readdirSync } = require("node:fs");
const { join, dirname } = require("node:path");

const PROJECT = process.env.INS_PROJECT || require("node:path").join(__dirname, "..", "..");
const PORT = Number(process.env.PORT || 8787);
const SMOKE = process.argv.includes("--smoke");

// GUI 启动（聚焦/访达）PATH 精简，需自动发现 node
function findNode() {
  if (process.env.INS_NODE) return process.env.INS_NODE;
  const home = process.env.HOME || "";
  const candidates = [
    "/opt/homebrew/bin/node",
    "/usr/local/bin/node",
    "/usr/bin/node",
    join(home, ".local/share/TeleAgent/runtimes/node/bin/node"),
    join(home, ".volta/bin/node"),
  ];
  for (const base of [join(home, ".nvm/versions/node"), join(home, ".local/share/fnm/node-versions")]) {
    if (existsSync(base)) {
      const vers = readdirSync(base).sort().reverse();
      for (const v of vers) {
        candidates.push(join(base, v, "bin", "node"), join(base, v, "installation", "bin", "node"));
      }
    }
  }
  for (const c of candidates) if (existsSync(c)) return c;
  return "node";
}
const NODE_BIN = findNode();

let child = null;

function startService() {
  return new Promise((resolve, reject) => {
    child = spawn(NODE_BIN, ["node_modules/tsx/dist/cli.mjs", "packages/service/src/index.ts"], {
      cwd: PROJECT,
      env: { ...process.env, PORT: String(PORT), PATH: dirname(NODE_BIN) + ":" + (process.env.PATH || "") },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true, // 独立进程组，退出时整组回收（tsx 可能派生孙进程）
    });
    const timer = setTimeout(() => reject(new Error("service start timeout")), 20000);
    child.stdout.on("data", (d) => {
      if (String(d).includes("listening")) { clearTimeout(timer); resolve(); }
    });
    child.stderr.on("data", (d) => process.stderr.write(d));
    child.on("exit", (code) => { clearTimeout(timer); reject(new Error("service exit " + code)); });
  });
}

app.whenReady().then(async () => {
  try {
    await startService();
  } catch (e) {
    // 端口已被既有 service 占用时直接复用，不重复拉起
    console.log("[desktop] reuse existing service:", e.message);
  }
  const win = new BrowserWindow({
    width: 1000,
    height: 820,
    title: "GetInsPhoto",
    backgroundColor: "#fafafa",
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  try {
    await win.loadURL(`http://127.0.0.1:${PORT}/`);
  } catch (e) {
    console.error("[desktop] loadURL failed:", e.message, "node=", NODE_BIN);
    await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(
      `<body style="font:14px -apple-system;padding:40px">服务未就绪：${e.message}<br>node=${NODE_BIN}<br>请确认项目目录存在且 Node 可用，或设 INS_NODE/INS_PROJECT。</body>`));
  }
  if (SMOKE) {
    const title = await win.webContents.getTitle();
    console.log("SMOKE_OK title=" + title);
    setTimeout(() => app.quit(), 800);
  }
});

function stopService() {
  if (!child) return;
  try { process.kill(-child.pid, "SIGTERM"); } catch { try { child.kill(); } catch { /* noop */ } }
  child = null;
}

app.on("window-all-closed", () => {
  stopService();
  app.quit();
});
app.on("before-quit", stopService);