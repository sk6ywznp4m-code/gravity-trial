import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const apiTarget = process.env.VITE_DEV_API_PROXY ?? "http://localhost:3000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: true,
    // В разработке запросы к /v1 проксируются на локальный API — без CORS и без хардкода адреса.
    proxy: { "/v1": { target: apiTarget, changeOrigin: true } },
  },
  preview: { proxy: { "/v1": { target: apiTarget, changeOrigin: true } } },
  build: { target: "es2022", sourcemap: true },
});
