import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const target = process.env.MIKROBO_URL ?? "http://localhost:4242";

export default defineConfig({
  root: here("."),
  base: "/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@client": here("../ui/client"), "@": here(".") },
  },
  build: { outDir: here("../../dist/web"), emptyOutDir: true, assetsDir: "assets" },
  server: {
    proxy: {
      "/api": {
        target,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on("proxyReq", (req) => req.setHeader("origin", target));
        },
      },
    },
  },
});
