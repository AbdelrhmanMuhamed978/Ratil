#!/usr/bin/env node
/**
 * Starts the Vite dev server for @ratil/web and launches Electron once ready.
 */

import { spawn } from "node:child_process";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const rootDir = path.resolve(desktopDir, "..");
const devUrl = "http://localhost:5173";

function waitForServer(url, timeoutMs = 30_000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on("error", () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
          return;
        }
        setTimeout(attempt, 350);
      });
    };
    attempt();
  });
}

const isWin = process.platform === "win32";
const pnpmCmd = isWin ? "pnpm.cmd" : "pnpm";

console.log("[furqan:desktop] Starting Vite dev server...");
const viteProc = spawn(pnpmCmd, ["--filter", "@ratil/web", "dev"], {
  cwd: rootDir,
  stdio: "inherit",
  shell: isWin,
});

viteProc.on("exit", (code) => {
  if (code && code !== 0) {
    process.exit(code);
  }
});

try {
  await waitForServer(devUrl);
  console.log("[furqan:desktop] Vite ready — launching Electron...");
} catch (err) {
  console.error(err);
  viteProc.kill();
  process.exit(1);
}

// Resolve electron binary directly via Node (safe even when folder path contains spaces)
const requireFromDesktop = createRequire(path.join(desktopDir, "package.json"));
const electronExe = requireFromDesktop("electron");

const electronProc = spawn(electronExe, ["."], {
  cwd: desktopDir,
  stdio: "inherit",
  shell: false,
  env: {
    ...process.env,
    FURQAN_DEV_URL: devUrl,
  },
});

electronProc.on("exit", (code) => {
  viteProc.kill();
  process.exit(code ?? 0);
});

process.on("SIGINT", () => {
  electronProc.kill();
  viteProc.kill();
  process.exit(0);
});
