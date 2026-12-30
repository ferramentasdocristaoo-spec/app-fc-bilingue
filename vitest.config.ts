import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  define: { __FC_VERSAO__: JSON.stringify("teste"), __FC_VERSAO_EM__: JSON.stringify("2026-12-29T12:00:00Z") },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}", "cloudflare/**/test/*.test.ts"],
    exclude: ["**/node_modules/**"],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
