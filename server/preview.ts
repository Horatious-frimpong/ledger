// Serves the production build (dist/) and the API together on one port, with the same security
// headers vercel.json sends. Use it to try the built site locally:  npm run build && npm run preview:full
import fs from "node:fs";
import path from "node:path";
import express from "express";
import app from "./app.js";

const root = path.resolve(import.meta.dirname, "..");
const config = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8")) as {
  headers: { headers: { key: string; value: string }[] }[];
};

const site = express();
site.disable("x-powered-by");
site.use((_req, res, next) => {
  for (const header of config.headers[0]?.headers ?? []) res.setHeader(header.key, header.value);
  next();
});
site.use(app);
site.use(express.static(path.join(root, "dist"), { index: false }));
site.use((_req, res) => res.sendFile(path.join(root, "dist", "index.html")));

const port = Number(process.env.PORT ?? 4010);
site.listen(port, () => console.log(`Ledger preview on http://localhost:${port}`));
