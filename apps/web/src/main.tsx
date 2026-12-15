/// <reference types="vite-plugin-pwa/client" />

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import "./styles.css";

const container = document.getElementById("root");
if (!container) throw new Error("Root element #root not found");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

registerSW({
  immediate: true,
  onOfflineReady() {
    window.dispatchEvent(new Event("ratil:offline-ready"));
  },
});

if (import.meta.env.DEV) {
  void import("./dev/bridge").then((bridge) => bridge.installDevBridge());
}
