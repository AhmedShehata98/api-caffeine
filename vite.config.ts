import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Tauri expects a fixed dev port and does not want the screen cleared.
// The repo root also holds the Flutter app and the migration spikes, so the entry page, the watcher
// and the tests are limited to this app.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**", "**/flutter/**", "**/migration/**", "**/supabase/**"] } },
  optimizeDeps: { entries: ["index.html"] },
  build: {
    target: "es2023",
    sourcemap: false,
    // `call.html` is the page the user's browser opens for a call on Linux.
    rollupOptions: { input: ["index.html", "call.html"] },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    // Tests with many clicks take up to 5 s, the default limit, on a busy CI machine.
    testTimeout: 15_000,
    restoreMocks: true,
  },
});
