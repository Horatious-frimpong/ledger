import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { Client, addEntry, makeOrg, resetDb, startServer, stopServer } from "./helpers.js";

before(startServer);
after(stopServer);
beforeEach(resetDb);

const YEAR = "?from=2026-01-01&to=2026-12-31";

async function personalId(c: Client): Promise<string> {
  const { json } = await c.get(`/api/overview${YEAR}`);
  return json.spaces.find((s: { personal: boolean }) => s.personal).id;
}

describe("general space", () => {
  it("exists once, is not listed with the organizations, and takes entries like any organization", async () => {
    const c = new Client();
    const list = await c.get("/api/organizations");
    assert.equal(list.json.total, 0);
    const id = await personalId(c);
    await addEntry(c, id, { kind: "expense", amount: "40", category: "Fuel" });
    const summary = await c.get(`/api/organizations/${id}/summary${YEAR}`);
    assert.equal(summary.json.summary.expenses, 4000);
    assert.equal((await c.get(`/api/organizations/${id}`)).json.organization.personal, true);
    assert.equal((await c.get("/api/organizations")).json.total, 0);
  });

  it("cannot be renamed or deleted, and its name cannot be taken by an organization", async () => {
    const c = new Client();
    const id = await personalId(c);
    assert.deepEqual((await c.patch(`/api/organizations/${id}`, { name: "Mine" })).json, { error: "Blocked" });
    assert.equal((await c.delete(`/api/organizations/${id}`)).status, 403);
    assert.equal((await c.post("/api/organizations", { name: "general" })).status, 409);
    const other = await makeOrg(c, "Other Org");
    assert.equal((await c.patch(`/api/organizations/${other}`, { name: " GENERAL " })).status, 409);
    assert.equal((await c.get(`/api/organizations/${id}`)).status, 200);
  });

  it("keeps its records apart from every organization", async () => {
    const c = new Client();
    const id = await personalId(c);
    const org = await makeOrg(c, "Alpha");
    await addEntry(c, id, { amount: "10", note: "mine" });
    await addEntry(c, org, { amount: "99", note: "theirs" });
    const mine = await c.get(`/api/organizations/${id}/entries${YEAR}`);
    assert.deepEqual(mine.json.items.map((e: { note: string }) => e.note), ["mine"]);
    const theirs = await c.get(`/api/organizations/${org}/entries${YEAR}`);
    assert.deepEqual(theirs.json.items.map((e: { note: string }) => e.note), ["theirs"]);
    // An entry of General cannot be reached through an organization's address.
    const entryId = mine.json.items[0].id;
    assert.equal((await c.get(`/api/organizations/${org}/entries/${entryId}`)).status, 404);
  });
});

describe("combined view", () => {
  it("adds every organization and General together, with a line for each", async () => {
    const c = new Client();
    const p = await personalId(c);
    const a = await makeOrg(c, "Alpha");
    const b = await makeOrg(c, "Beta");
    await addEntry(c, a, { kind: "revenue", amount: "1,000.50" });
    await addEntry(c, a, { kind: "expense", amount: "200" });
    await addEntry(c, b, { kind: "revenue", amount: "300" });
    await addEntry(c, b, { kind: "expense", amount: "900", category: "Rent" });
    await addEntry(c, p, { kind: "revenue", amount: "50.25" });
    await addEntry(c, p, { kind: "expense", amount: "10", happenedOn: "2025-12-31" }); // outside the period

    const { json } = await c.get(`/api/overview${YEAR}`);
    assert.equal(json.summary.revenue, 100050 + 30000 + 5025);
    assert.equal(json.summary.expenses, 20000 + 90000);
    assert.equal(json.summary.balance, 135075 - 110000);
    assert.equal(json.summary.result, "profit");
    assert.equal(json.summary.entryCount, 5);
    assert.deepEqual(json.spaces.map((s: { name: string }) => s.name), ["General", "Alpha", "Beta"]);
    const byName = Object.fromEntries(json.spaces.map((s: { name: string }) => [s.name, s]));
    assert.equal(byName.Beta.balance, -60000);
    assert.equal(byName.Beta.result, "loss");
    assert.equal(byName.General.revenue, 5025);
    assert.equal(byName.General.expenses, 0);
    // The lines add up to the combined figures.
    const sum = (key: string) => json.spaces.reduce((n: number, s: Record<string, number>) => n + s[key]!, 0);
    assert.equal(sum("revenue"), json.summary.revenue);
    assert.equal(sum("expenses"), json.summary.expenses);

    const wider = await c.get("/api/overview?from=2025-01-01&to=2026-12-31");
    assert.equal(wider.json.summary.expenses, 111000);
  });

  it("shows an empty account as Even, and an organization with no records as zeros", async () => {
    const c = new Client();
    await makeOrg(c, "Quiet");
    const { json } = await c.get(`/api/overview${YEAR}`);
    assert.equal(json.summary.result, "even");
    assert.equal(json.spaces.length, 2);
    assert.ok(json.spaces.every((s: { revenue: number }) => s.revenue === 0));
  });

  it("checks the period and downloads a combined statement", async () => {
    const c = new Client();
    assert.equal((await c.get("/api/overview?from=2026-05-01&to=2026-01-01")).status, 400);
    assert.equal((await c.get("/api/overview?from=nope")).status, 400);
    await addEntry(c, await personalId(c), { amount: "5" });
    const pdf = await c.get(`/api/overview/report.pdf${YEAR}`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
    assert.equal(pdf.bytes.subarray(0, 5).toString(), "%PDF-");
    assert.match(pdf.headers.get("content-disposition") ?? "", /Statement%20All%20accounts%202026-01-01%20to%202026-12-31\.pdf/);
  });

  it("never changes what one organization sees on its own screens", async () => {
    const c = new Client();
    const a = await makeOrg(c, "Alpha");
    const b = await makeOrg(c, "Beta");
    await addEntry(c, a, { amount: "100" });
    await addEntry(c, b, { amount: "700" });
    assert.equal((await c.get(`/api/organizations/${a}/summary${YEAR}`)).json.summary.revenue, 10000);
    assert.equal((await c.get(`/api/organizations/${b}/summary${YEAR}`)).json.summary.revenue, 70000);
    const list = await c.get("/api/organizations");
    assert.deepEqual(list.json.items.map((o: { name: string; revenue: number }) => [o.name, o.revenue]), [["Alpha", 10000], ["Beta", 70000]]);
  });
});
