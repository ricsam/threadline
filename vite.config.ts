import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // Lower light-dark() for the existing Tailwind 4 browser baseline, including
    // Safari 16.4 / the macOS companion's WKWebView.
    cssMinify: "lightningcss",
    cssTarget: ["chrome111", "safari16.4", "firefox128"],
    // Keep all bundled .woff2 fonts as self-hosted files so strict CSP `font-src 'self'` allows every subset.
    assetsInlineLimit: (filePath) => (filePath.endsWith(".woff2") ? false : undefined),
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/lexical/") ||
            id.includes("node_modules/@lexical/")
          )
            return "lexical";
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:3000",
      "/mcp": "http://127.0.0.1:3000",
      "/healthz": "http://127.0.0.1:3000",
    },
  },
});
