const { app, BrowserWindow, Menu, protocol, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const APP_SCHEME = "app";
const APP_HOST = "furqan";
const DEV_URL = process.env.FURQAN_DEV_URL || "";

// Register `app://furqan` as a secure standard origin BEFORE app ready so
// AudioWorklet, getUserMedia, Cache API, localStorage, WebGL2, and WASM work
// identically to HTTPS with 100% offline local disk serving.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".mp3": "audio/mpeg",
  ".txt": "text/plain; charset=utf-8",
};

function getWebDistDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "web-dist");
  }
  return path.resolve(__dirname, "..", "..", "apps", "web", "dist");
}

function getWindowIconPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "icon.ico");
  }
  const icoPath = path.resolve(__dirname, "..", "build", "icon.ico");
  if (fs.existsSync(icoPath)) return icoPath;
  return path.resolve(__dirname, "..", "..", "apps", "web", "public", "icons", "icon-512.png");
}

function registerLocalProtocol() {
  const distDir = getWebDistDir();

  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const reqUrl = new URL(request.url);
      let relPath = decodeURIComponent(reqUrl.pathname || "/");
      if (relPath === "/" || relPath === "") {
        relPath = "/index.html";
      }

      const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, "");
      let filePath = path.join(distDir, normalized);

      if (!filePath.startsWith(distDir)) {
        return new Response("Forbidden", { status: 403 });
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        // SPA fallback only for extensionless navigation routes
        if (!path.extname(filePath)) {
          filePath = path.join(distDir, "index.html");
        } else {
          return new Response("Not Found", { status: 404 });
        }
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      const data = await fs.promises.readFile(filePath);

      return new Response(data, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
        },
      });
    } catch (err) {
      return new Response(`Internal error: ${String(err)}`, { status: 500 });
    }
  });
}

function setupPermissions() {
  const allowedPermissions = new Set([
    "media",
    "audioCapture",
    "fullscreen",
    "clipboard-sanitized-write",
  ]);

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return allowedPermissions.has(permission);
  });

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowedPermissions.has(permission));
  });
}

let mainWindow = null;

function createWindow() {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 620,
    title: "فرقان",
    icon: getWindowIconPath(),
    backgroundColor: "#f5f1e8",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  // Open external links (e.g., feedback form, tilawa.dev) in the OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  // Support F11 fullscreen and Ctrl+Shift+I DevTools in dev
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11") {
      event.preventDefault();
      mainWindow?.setFullScreen(!mainWindow.isFullScreen());
    } else if (DEV_URL && input.control && input.shift && input.key.toLowerCase() === "i") {
      mainWindow?.webContents.toggleDevTools();
    }
  });

  if (DEV_URL) {
    void mainWindow.loadURL(DEV_URL);
  } else {
    void mainWindow.loadURL(`${APP_SCHEME}://${APP_HOST}/`);
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// Single-instance lock so launching Furqan again focuses the running window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    setupPermissions();
    if (!DEV_URL) {
      registerLocalProtocol();
    }
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
