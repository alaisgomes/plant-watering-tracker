import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The dev server proxies the API to Express, so the browser sees one origin
// and no CORS setup is needed. `npm run build` writes to client/dist, which
// index.js serves in production.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3000",
    },
  },
});
