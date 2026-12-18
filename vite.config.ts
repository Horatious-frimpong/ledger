import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: false,
        configure(proxy) {
          // If the API isn't running, tell the developer in the terminal and answer with one plain word.
          proxy.on("error", (_error, _req, res) => {
            console.error("\nThe API isn't running. Start everything with `npm run dev` and look for errors in that terminal (`npm run doctor` can help).\n");
            if ("writeHead" in res && !res.headersSent) {
              res.writeHead(503, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "Unavailable" }));
            }
          });
        },
      },
    },
  },
  build: { target: "es2022", sourcemap: false },
});
