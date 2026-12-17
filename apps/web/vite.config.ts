import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => {
  const base = mode === "github-pages" ? "/Ratil/" : "/";
  const audioPath = `${base.replace(/\//g, "\\/")}__audio\\/.*\\.mp3$`;

  return {
    base,
    plugins: [
      react(),
      VitePWA({
        registerType: "autoUpdate",
        manifest: {
          name: "رَتِيل — متابعة التلاوة والتسميع",
          short_name: "رَتِيل",
          lang: "ar",
          dir: "rtl",
          theme_color: "#0F3D3E",
          background_color: "#FAF7F0",
          display: "standalone",
          icons: [
            { src: `${base}icons/icon.svg`, sizes: "any", type: "image/svg+xml" },
            { src: `${base}icons/icon-192.png`, sizes: "192x192", type: "image/png" },
            { src: `${base}icons/icon-512.png`, sizes: "512x512", type: "image/png" },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{html,js,css,ico,png,svg,json,txt,woff2,wasm,mp3,jpg,jpeg}"],
          globIgnores: ["**/tilawa/ref-v3.json"],
          maximumFileSizeToCacheInBytes: 100 * 1024 * 1024,
          navigateFallback: `${base}index.html`,
          runtimeCaching: [
            {
              urlPattern: new RegExp(audioPath, "i"),
              handler: "CacheFirst",
              options: {
                cacheName: "ratil-audio",
                expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
          ],
        },
      }),
    ],
    server: {
      host: true,
      port: 5173,
    },
    preview: {
      host: true,
      port: 4173,
    },
    build: {
      target: "es2022",
    },
  };
});
