const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("ratilDesktop", {
  isDesktop: true,
  platform: process.platform,
});
