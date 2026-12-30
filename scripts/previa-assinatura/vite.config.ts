import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";

// npx vite build --config scripts/previa-assinatura/vite.config.ts --outDir <pasta>
const raiz = path.resolve(__dirname, "../..");
export default defineConfig({
  root: __dirname, base: "./", publicDir: false,
  define: { __FC_VERSAO__: JSON.stringify("previa"), __FC_VERSAO_EM__: JSON.stringify(new Date().toISOString()) },
  build: { target: "esnext", emptyOutDir: true, chunkSizeWarningLimit: 5000 },
  css: { postcss: { plugins: [tailwindcss({ config: path.join(raiz, "tailwind.config.ts") }), autoprefixer()] } },
  plugins: [react()],
  resolve: { alias: [{ find: "@/integrations/supabase/client", replacement: path.join(__dirname, "supabase-falso.ts") }, { find: "@/hooks/use-auth", replacement: path.join(__dirname, "auth-falso.ts") }, { find: "@", replacement: path.join(raiz, "src") }] },
});
