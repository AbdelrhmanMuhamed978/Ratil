/**
 * Development-only bridge: exposes the Tilawa engine on `window.__ratil` so a
 * spike can push reference audio through a session without opening the mic.
 * Vite removes this import from production builds (`import.meta.env.DEV`).
 */
import * as core from "@tilawa/core";
import { createTilawa, decodeWav } from "@tilawa/core/web";

export interface RatilDevBridge {
  core: typeof core;
  createTilawa: typeof createTilawa;
  decodeWav: typeof decodeWav;
}

declare global {
  interface Window {
    __ratil?: RatilDevBridge;
  }
}

export function installDevBridge() {
  window.__ratil = { core, createTilawa, decodeWav };
  console.info("[ratil] dev bridge ready: window.__ratil");
}
