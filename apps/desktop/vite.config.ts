import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { parseDevPort } from "./src/lib/devPort";

const devPort = parseDevPort(process.env.WHIMBREL_DEV_PORT) ?? 1420;

export default defineConfig({
  root: __dirname,
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  clearScreen: false,
  server: {
    port: devPort,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**", "**/crates/**"],
    },
  },
  build: {
    outDir: path.resolve(__dirname, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("@codemirror")) return "codemirror";
          if (id.includes("lucide-vue-next")) return "icons";
          if (id.includes("reka-ui") || id.includes("@floating-ui")) return "ui-kit";
          if (id.includes("vue") || id.includes("pinia")) return "vue-core";
        },
      },
    },
  },
});
