import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The browser talks only to this address; /api is forwarded to the server.
    proxy: { "/api": "http://127.0.0.1:3001" },
  },
});