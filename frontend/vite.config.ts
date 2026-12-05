import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The backend holds the API key; the browser only ever talks to /api.
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
});
