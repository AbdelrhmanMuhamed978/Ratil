const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("furqanDesktop", {
  isDesktop: true,
  platform: process.platform,
});
