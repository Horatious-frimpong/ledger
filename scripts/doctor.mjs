// Quick health check for local setup:  npm run doctor
import fs from "node:fs";
import pg from "pg";

const ok = (m) => console.log(`  ok   ${m}`);
const bad = (m) => { console.log(`  FIX  ${m}`); process.exitCode = 1; };

console.log("Checking your setup...\n");
Number(process.versions.node.split(".")[0]) >= 22 ? ok(`Node ${process.versions.node}`) : bad(`Node ${process.versions.node} is too old. Install Node 22 or newer.`);
fs.existsSync(".env") ? ok(".env file found") : bad("No .env file. Copy .env.example to .env and put your database connection string in it.");

try { process.loadEnvFile?.(".env"); } catch { /* no .env */ }
const raw = process.env.DATABASE_URL;
if (!raw) {
  bad("DATABASE_URL is empty. Add your Postgres connection string to .env.");
} else {
  const found = raw.trim().match(/postgres(?:ql)?:\/\/[^\s'"]+/i);
  if (!found) {
    bad("DATABASE_URL doesn't look like postgresql://user:password@host/dbname");
  } else {
    const url = new URL(found[0]);
    url.searchParams.delete("channel_binding");
    const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
    if (!local && !url.searchParams.has("sslmode")) url.searchParams.set("sslmode", "require");
    const client = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 15000 });
    try {
      await client.connect();
      await client.query("select 1");
      ok(`Connected to the database at ${url.hostname}`);
    } catch (error) {
      bad(`Could not connect to the database: ${error.message}`);
    } finally {
      await client.end().catch(() => {});
    }
  }
}
process.env.GEMINI_API_KEY?.trim()
  ? ok("GEMINI_API_KEY is set (the Assistant is on)")
  : console.log("  info GEMINI_API_KEY is empty, so the Assistant page will say Unavailable. Add a free key from https://aistudio.google.com/apikey to .env to turn it on.");
console.log(process.exitCode ? "\nFix the items marked FIX, then run this again." : "\nAll good. Run `npm run dev`.");
