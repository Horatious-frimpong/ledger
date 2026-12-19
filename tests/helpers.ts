import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import app from "../server/app.js";
import { closePool, query } from "../server/db.js";

// The tests empty every table, so they never use DATABASE_URL (which might point at real data).
// Point TEST_DATABASE_URL at a throwaway Postgres database instead.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5433/ledger_test";
(process.env as Record<string, string>).NODE_ENV = "test";

let server: Server;
export let base = "";

export async function startServer() {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function stopServer() {
  await new Promise((resolve) => server.close(resolve));
  await closePool();
}

export async function resetDb() {
  await query("truncate organizations, rate_limits restart identity cascade");
  // The built-in General space is part of every fresh database.
  await query("insert into organizations (name, is_personal) values ('General', true)");
}

let counter = 0;

/** A tiny HTTP client. Each one has its own address, so rate limits don't spill between tests. */
export class Client {
  constructor(public ip = `10.2.${Math.floor(++counter / 250)}.${(counter % 250) + 1}`) {}

  async request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        "x-forwarded-for": this.ip,
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    let json: any = null;
    try {
      json = bytes.length ? JSON.parse(bytes.toString("utf8")) : null;
    } catch {
      /* not JSON (e.g. a PDF) */
    }
    return { status: res.status, json, headers: res.headers, bytes };
  }
  get = (path: string) => this.request("GET", path);
  post = (path: string, body: unknown = {}) => this.request("POST", path, body);
  patch = (path: string, body: unknown) => this.request("PATCH", path, body);
  delete = (path: string) => this.request("DELETE", path);
}

export async function makeOrg(client: Client, name: string): Promise<string> {
  const res = await client.post("/api/organizations", { name });
  if (res.status !== 201) throw new Error(`makeOrg failed: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json.organization.id as string;
}

export const entry = (over: Record<string, unknown> = {}) => ({
  kind: "revenue",
  amount: "100",
  happenedOn: "2026-03-10",
  category: "Sales",
  note: "",
  ...over,
});

export async function addEntry(client: Client, orgId: string, over: Record<string, unknown> = {}) {
  const res = await client.post(`/api/organizations/${orgId}/entries`, entry(over));
  if (res.status !== 201) throw new Error(`addEntry failed: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json.entry as { id: string; amount: number };
}

export const dayFromToday = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
