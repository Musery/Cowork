import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8787" } },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("@ant-design/icons")) return "icons";
          if (id.includes("antd") || id.includes("@ant-design") || id.includes("rc-") || id.includes("dayjs")) return "antd";
          if (id.includes("react")) return "react";
          return "vendor";
        },
      },
    },
  },
});
