import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, beforeEach, describe, it } from "node:test";
import { Client, addEntry, base, dayFromToday, entry, makeOrg, resetDb, startServer, stopServer } from "./helpers.js";
import { closePool, query } from "../server/db.js";

before(startServer);
after(stopServer);
beforeEach(resetDb);

const YEAR = "from=2026-01-01&to=2026-12-31";

function pdfText(bytes: Buffer): string | null {
  try {
    return execFileSync("pdftotext", ["-layout", "-", "-"], { input: bytes }).toString("utf8");
  } catch {
    return null; // pdftotext isn't installed here
  }
}

describe("organizations", () => {
  it("creates an organization and tidies the name", async () => {
    const c = new Client();
    const res = await c.post("/api/organizations", { name: "  Accra   Youth  Club " });
    assert.equal(res.status, 201);
    assert.equal(res.json.organization.name, "Accra Youth Club");
  });

  it("refuses bad names with one word", async () => {
    const c = new Client();
    assert.deepEqual((await c.post("/api/organizations", { name: "   " })).json, { error: "Check", fields: { name: "Required" } });
    assert.equal((await c.post("/api/organizations", {})).json.fields.name, "Required");
    assert.equal((await c.post("/api/organizations", { name: "A" })).json.fields.name, "Short");
    assert.equal((await c.post("/api/organizations", { name: "x".repeat(81) })).json.fields.name, "Long");
    assert.equal((await c.post("/api/organizations", { name: 42 })).status, 400);
  });

  it("does not allow two organizations with the same name, whatever the capitals", async () => {
    const c = new Client();
    await makeOrg(c, "Tema Co-op");
    const again = await c.post("/api/organizations", { name: "tema CO-OP" });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, "Exists");
  });

  it("lists organizations with their own totals and searches by name", async () => {
    const c = new Client();
    const a = await makeOrg(c, "Alpha");
    const b = await makeOrg(c, "Beta 100%");
    await addEntry(c, a, { amount: "500", kind: "revenue" });
    await addEntry(c, a, { amount: "120.50", kind: "expense", category: "Rent" });
    const list = await c.get("/api/organizations");
    assert.deepEqual(
      list.json.items.map((o: any) => [o.name, o.revenue, o.expenses, o.balance, o.result]),
      [["Alpha", 50000, 12050, 37950, "profit"], ["Beta 100%", 0, 0, 0, "even"]],
    );
    assert.equal(list.json.total, 2);
    // A % typed by someone is a plain character, not a wildcard.
    assert.equal((await c.get("/api/organizations?q=%25")).json.total, 1);
    assert.equal((await c.get("/api/organizations?q=alp")).json.items[0].id, a);
    assert.equal((await c.get(`/api/organizations?q=zzz`)).json.total, 0);
    void b;
  });

  it("renames and deletes", async () => {
    const c = new Client();
    const id = await makeOrg(c, "Old Name");
    await makeOrg(c, "Other");
    assert.equal((await c.patch(`/api/organizations/${id}`, { name: "Other" })).status, 409);
    assert.equal((await c.patch(`/api/organizations/${id}`, { name: "New Name" })).json.organization.name, "New Name");
    await addEntry(c, id);
    assert.equal((await c.delete(`/api/organizations/${id}`)).status, 200);
    assert.equal((await c.get(`/api/organizations/${id}`)).status, 404);
    assert.equal((await query<{ n: number }>("select count(*)::int as n from entries"))[0]?.n, 0);
  });

  it("answers missing for unknown or malformed ids", async () => {
    const c = new Client();
    for (const id of ["00000000-0000-4000-8000-000000000000", "nope", "1"]) {
      assert.equal((await c.get(`/api/organizations/${id}`)).status, 404);
      assert.equal((await c.get(`/api/organizations/${id}/summary`)).status, 404);
      assert.equal((await c.get(`/api/organizations/${id}/entries`)).status, 404);
      assert.equal((await c.post(`/api/organizations/${id}/entries`, entry())).status, 404);
      assert.equal((await c.get(`/api/organizations/${id}/report.pdf`)).status, 404);
    }
  });
});

describe("entries", () => {
  it("records one-time revenue and expenses", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    const res = await c.post(`/api/organizations/${org}/entries`, entry({ amount: "1,234.50", note: "  Grant  " }));
    assert.equal(res.status, 201);
    assert.equal(res.json.entry.amount, 123450);
    assert.equal(res.json.entry.note, "Grant");
    assert.equal(res.json.entry.happenedOn, "2026-03-10");
    const exp = await c.post(`/api/organizations/${org}/entries`, entry({ kind: "expense", category: "Rent", amount: "80" }));
    assert.equal(exp.json.entry.kind, "expense");
  });

  it("refuses wrong values with one word per field", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    const post = async (over: Record<string, unknown>) => (await c.post(`/api/organizations/${org}/entries`, entry(over))).json;
    assert.equal((await post({ amount: "12,50" })).fields.amount, "Invalid");
    assert.equal((await post({ amount: "0" })).fields.amount, "Invalid");
    assert.equal((await post({ amount: "" })).fields.amount, "Required");
    assert.equal((await post({ amount: 50 })).fields.amount, "Required");
    assert.equal((await post({ amount: "1,000,000,000" })).fields.amount, "Large");
    assert.equal((await post({ happenedOn: dayFromToday(10) })).fields.happenedOn, "Future");
    assert.equal((await post({ happenedOn: "1999-12-31" })).fields.happenedOn, "Early");
    assert.equal((await post({ happenedOn: "2026-02-30" })).fields.happenedOn, "Invalid");
    assert.equal((await post({ happenedOn: "" })).fields.happenedOn, "Required");
    assert.equal((await post({ category: "" })).fields.category, "Required");
    assert.equal((await post({ category: "   " })).fields.category, "Required");
    assert.equal((await post({ category: "x".repeat(41) })).fields.category, "Long");
    assert.equal((await post({ description: "x".repeat(1001) })).fields.description, "Long");
    assert.equal((await post({ kind: "gift" })).fields.kind, "Invalid");
    assert.equal((await post({ note: "x".repeat(201) })).fields.note, "Long");
    assert.equal((await query<{ n: number }>("select count(*)::int as n from entries"))[0]?.n, 0);
  });

  it("lets you type your own category and keeps its spelling consistent", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    const other = await makeOrg(c, "Beta");
    const post = async (id: string, over: Record<string, unknown>) => (await c.post(`/api/organizations/${id}/entries`, entry(over))).json.entry.category;
    assert.equal(await post(org, { kind: "expense", category: "  Fuel   for  the van " }), "Fuel for the van");
    assert.equal(await post(org, { kind: "expense", category: "FUEL FOR THE VAN" }), "Fuel for the van"); // reuses the first spelling
    assert.equal(await post(org, { kind: "expense", category: "rent" }), "Rent"); // matches a quick pick
    assert.equal(await post(org, { kind: "revenue", category: "Church offering" }), "Church offering");
    assert.equal(await post(org, { kind: "revenue", category: "Rent" }), "Rent"); // any text is fine for either type
    assert.equal(await post(org, { kind: "expense", category: "Ghana cedi coins ₵" }), "Ghana cedi coins ₵");
    const s = (await c.get(`/api/organizations/${org}/summary?${YEAR}`)).json.summary;
    assert.deepEqual(s.expensesByCategory.map((r: any) => [r.category, r.count]).sort(), [["Fuel for the van", 2], ["Ghana cedi coins ₵", 1], ["Rent", 1]]);
    // Another organization does not see this organization's own categories, and spelling is not shared.
    const used = (await c.get(`/api/organizations/${org}/categories`)).json;
    assert.deepEqual(used.revenue, ["Church offering", "Rent"]);
    assert.ok(used.expense.includes("Fuel for the van"));
    assert.deepEqual((await c.get(`/api/organizations/${other}/categories`)).json, { revenue: [], expense: [] });
    assert.equal(await post(other, { kind: "expense", category: "fuel for the van" }), "fuel for the van");
    assert.equal((await c.get(`/api/organizations/00000000-0000-4000-8000-000000000000/categories`)).status, 404);
  });

  it("keeps a longer description and finds entries by it", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    const text = "Paid to the caterer.\nThree trays of jollof, two of waakye.";
    const res = await c.post(`/api/organizations/${org}/entries`, entry({ kind: "expense", category: "Catering", description: `  ${text}  ` }));
    assert.equal(res.status, 201);
    assert.equal(res.json.entry.description, text);
    await addEntry(c, org, { note: "plain" });
    assert.equal((await c.post(`/api/organizations/${org}/entries`, entry())).json.entry.description, ""); // optional
    assert.equal((await c.get(`/api/organizations/${org}/entries?q=waakye`)).json.total, 1);
    const id = res.json.entry.id;
    const edited = await c.patch(`/api/organizations/${org}/entries/${id}`, entry({ kind: "expense", category: "Catering", description: "Changed" }));
    assert.equal(edited.json.entry.description, "Changed");
    assert.equal((await c.get(`/api/organizations/${org}/entries/${id}`)).json.entry.description, "Changed");
  });

  it("edits and deletes an entry, including switching its type", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    const e = await addEntry(c, org);
    const edited = await c.patch(`/api/organizations/${org}/entries/${e.id}`, entry({ kind: "expense", category: "Rent", amount: "75.25" }));
    assert.equal(edited.status, 200);
    assert.deepEqual([edited.json.entry.kind, edited.json.entry.amount], ["expense", 7525]);
    assert.equal((await c.delete(`/api/organizations/${org}/entries/${e.id}`)).status, 200);
    assert.equal((await c.get(`/api/organizations/${org}/entries/${e.id}`)).status, 404);
    assert.equal((await c.delete(`/api/organizations/${org}/entries/${e.id}`)).status, 404);
  });

  it("lists newest first, filters, searches and pages", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    await addEntry(c, org, { happenedOn: "2026-01-05", note: "old one" });
    await addEntry(c, org, { happenedOn: "2026-05-05", kind: "expense", category: "Rent", note: "100% hall" });
    await addEntry(c, org, { happenedOn: "2026-09-05", category: "Donations" });
    const all = await c.get(`/api/organizations/${org}/entries`);
    assert.deepEqual(all.json.items.map((i: any) => i.happenedOn), ["2026-09-05", "2026-05-05", "2026-01-05"]);
    assert.equal((await c.get(`/api/organizations/${org}/entries?kind=expense`)).json.total, 1);
    assert.equal((await c.get(`/api/organizations/${org}/entries?category=Donations`)).json.total, 1);
    assert.equal((await c.get(`/api/organizations/${org}/entries?from=2026-02-01&to=2026-06-01`)).json.total, 1);
    assert.equal((await c.get(`/api/organizations/${org}/entries?q=%25`)).json.total, 1);
    assert.equal((await c.get(`/api/organizations/${org}/entries?q=OLD`)).json.total, 1);
    const paged = await c.get(`/api/organizations/${org}/entries?limit=2&page=2`);
    assert.equal(paged.json.items.length, 1);
    assert.equal(paged.json.total, 3);
    assert.equal((await c.get(`/api/organizations/${org}/entries?limit=999`)).status, 400);
  });
});

describe("profit and loss", () => {
  it("shows a profit, a loss and a break-even", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    const summary = async () => (await c.get(`/api/organizations/${org}/summary?${YEAR}`)).json.summary;

    let s = await summary();
    assert.deepEqual([s.revenue, s.expenses, s.balance, s.result, s.entryCount], [0, 0, 0, "even", 0]);

    await addEntry(c, org, { amount: "1,000.00", kind: "revenue" });
    await addEntry(c, org, { amount: "250.25", kind: "expense", category: "Rent" });
    s = await summary();
    assert.deepEqual([s.revenue, s.expenses, s.balance, s.result], [100000, 25025, 74975, "profit"]);

    await addEntry(c, org, { amount: "2,000", kind: "expense", category: "Salaries" });
    s = await summary();
    assert.deepEqual([s.balance, s.result], [100000 - 25025 - 200000, "loss"]);

    await addEntry(c, org, { amount: "1,250.25", kind: "revenue", category: "Grants" });
    s = await summary();
    assert.deepEqual([s.balance, s.result], [0, "even"]);
  });

  it("adds cents exactly", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    await addEntry(c, org, { amount: "0.10" });
    await addEntry(c, org, { amount: "0.20" });
    await addEntry(c, org, { amount: "0.30", kind: "expense", category: "Rent" });
    const s = (await c.get(`/api/organizations/${org}/summary?${YEAR}`)).json.summary;
    assert.equal(s.revenue, 30);
    assert.equal(s.balance, 0);
    assert.equal(s.result, "even");
  });

  it("counts one-time entries once, groups by category, and includes both end dates", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    await addEntry(c, org, { happenedOn: "2026-01-01", amount: "10" }); // first day
    await addEntry(c, org, { happenedOn: "2026-03-31", amount: "20" }); // last day
    await addEntry(c, org, { happenedOn: "2026-04-01", amount: "999" }); // outside
    await addEntry(c, org, { happenedOn: "2025-12-31", amount: "999" }); // outside
    await addEntry(c, org, { happenedOn: "2026-02-01", amount: "5", category: "Fees" });
    const s = (await c.get(`/api/organizations/${org}/summary?from=2026-01-01&to=2026-03-31`)).json.summary;
    assert.equal(s.revenue, 3500);
    assert.equal(s.entryCount, 3);
    assert.deepEqual(s.revenueByCategory, [{ category: "Sales", total: 3000, count: 2 }, { category: "Fees", total: 500, count: 1 }]);
    assert.deepEqual(s.expensesByCategory, []);
  });

  it("uses this year when no period is given and refuses a bad one", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    const year = new Date().toISOString().slice(0, 4);
    const s = (await c.get(`/api/organizations/${org}/summary`)).json.summary;
    assert.deepEqual([s.from, s.to], [`${year}-01-01`, `${year}-12-31`]);
    assert.equal((await c.get(`/api/organizations/${org}/summary?from=2026-05-01&to=2026-04-01`)).status, 400);
    assert.equal((await c.get(`/api/organizations/${org}/summary?from=nope&to=2026-04-01`)).status, 400);
  });
});

describe("organizations never see each other's records", () => {
  it("keeps entries, totals and lists apart", async () => {
    const c = new Client();
    const a = await makeOrg(c, "Alpha");
    const b = await makeOrg(c, "Beta");
    const ea = await addEntry(c, a, { amount: "1,000", note: "alpha secret" });
    await addEntry(c, b, { amount: "7", kind: "expense", category: "Rent", note: "beta secret" });

    const listA = (await c.get(`/api/organizations/${a}/entries`)).json;
    assert.deepEqual(listA.items.map((i: any) => i.id), [ea.id]);
    assert.equal(listA.total, 1);
    assert.equal((await c.get(`/api/organizations/${a}/entries?q=beta`)).json.total, 0);

    const sumA = (await c.get(`/api/organizations/${a}/summary?${YEAR}`)).json.summary;
    const sumB = (await c.get(`/api/organizations/${b}/summary?${YEAR}`)).json.summary;
    assert.deepEqual([sumA.revenue, sumA.expenses, sumA.result], [100000, 0, "profit"]);
    assert.deepEqual([sumB.revenue, sumB.expenses, sumB.result], [0, 700, "loss"]);

    const orgs = (await c.get("/api/organizations")).json.items;
    assert.deepEqual(orgs.map((o: any) => [o.name, o.balance]), [["Alpha", 100000], ["Beta", -700]]);
  });

  it("refuses to read, change or delete another organization's entry through the wrong address", async () => {
    const c = new Client();
    const a = await makeOrg(c, "Alpha");
    const b = await makeOrg(c, "Beta");
    const ea = await addEntry(c, a, { amount: "1,000" });

    assert.equal((await c.get(`/api/organizations/${b}/entries/${ea.id}`)).status, 404);
    assert.equal((await c.patch(`/api/organizations/${b}/entries/${ea.id}`, entry({ amount: "1" }))).status, 404);
    assert.equal((await c.delete(`/api/organizations/${b}/entries/${ea.id}`)).status, 404);

    const still = (await c.get(`/api/organizations/${a}/entries/${ea.id}`)).json.entry;
    assert.equal(still.amount, 100000); // untouched
    assert.equal((await c.get(`/api/organizations/${b}/entries`)).json.total, 0);
  });

  it("deleting one organization leaves the other's records alone", async () => {
    const c = new Client();
    const a = await makeOrg(c, "Alpha");
    const b = await makeOrg(c, "Beta");
    await addEntry(c, a);
    await addEntry(c, b);
    await addEntry(c, b);
    await c.delete(`/api/organizations/${a}`);
    assert.equal((await c.get(`/api/organizations/${b}/entries`)).json.total, 2);
  });

  it("puts only that organization's figures in its report", async () => {
    const c = new Client();
    const a = await makeOrg(c, "Alpha Club");
    const b = await makeOrg(c, "Beta Society");
    await addEntry(c, a, { amount: "1,111.11", category: "Donations" });
    await addEntry(c, b, { amount: "9,999.99", category: "Grants" });
    const pdf = await c.get(`/api/organizations/${a}/report.pdf?${YEAR}`);
    const text = pdfText(pdf.bytes);
    if (text === null) return; // no PDF reader installed
    assert.match(text, /Alpha Club/);
    assert.match(text, /1,111\.11/);
    assert.doesNotMatch(text, /Beta Society|9,999\.99|Grants/);
  });
});

describe("report", () => {
  it("downloads a PDF statement with the right result", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Accra Youth Club");
    await addEntry(c, org, { amount: "500", kind: "revenue" });
    await addEntry(c, org, { amount: "800.50", kind: "expense", category: "Rent" });
    const res = await c.get(`/api/organizations/${org}/report.pdf?${YEAR}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/pdf");
    assert.match(res.headers.get("content-disposition") ?? "", /^attachment; filename="statement\.pdf"; filename\*=UTF-8''Statement%20Accra%20Youth%20Club%202026-01-01%20to%202026-12-31\.pdf$/);
    assert.equal(res.bytes.subarray(0, 5).toString(), "%PDF-");
    assert.equal(res.headers.get("content-length"), String(res.bytes.length));
    const text = pdfText(res.bytes);
    if (text) {
      assert.match(text, /Profit and Loss Statement/);
      assert.match(text, /Net loss/);
      assert.match(text, /GH₵\s*300\.50/);
      assert.match(text, /Total revenue\s+GH₵\s*500\.00/);
      assert.match(text, /Total expenses\s+GH₵\s*800\.50/);
    }
  });

  it("says profit, loss or break even", async () => {
    const c = new Client();
    const org = await makeOrg(c, "Alpha");
    const label = async () => pdfText((await c.get(`/api/organizations/${org}/report.pdf?${YEAR}`)).bytes);
    if ((await label()) === null) return;
    assert.match((await label())!, /Break even/);
    await addEntry(c, org, { amount: "10" });
    assert.match((await label())!, /Net profit/);
  });

  it("refuses a bad period and keeps the file name safe", async () => {
    const c = new Client();
    const org = await makeOrg(c, "R&D / Lab #1 \"Test\"");
    assert.equal((await c.get(`/api/organizations/${org}/report.pdf?from=2026-05-01&to=2026-04-01`)).status, 400);
    const res = await c.get(`/api/organizations/${org}/report.pdf?${YEAR}`);
    assert.match(res.headers.get("content-disposition") ?? "", /Statement%20RD%20Lab%201%20Test/);
  });
});

describe("safety", () => {
  it("sends protective headers and never caches", async () => {
    const res = await new Client().get("/api/health");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("x-powered-by"), null);
  });

  it("blocks writes that come from another website", async () => {
    const c = new Client();
    const res = await c.request("POST", "/api/organizations", { name: "Sneaky" }, { origin: "https://evil.example" });
    assert.equal(res.status, 403);
    assert.equal(res.json.error, "Blocked");
    const ok = await c.request("POST", "/api/organizations", { name: "Fine" }, { origin: new URL(base).origin });
    assert.equal(ok.status, 201);
  });

  it("answers bad requests with one plain word", async () => {
    const c = new Client();
    const broken = await c.request("POST", "/api/organizations", "{not json", {});
    assert.deepEqual([broken.status, broken.json.error], [400, "Check"]);
    const huge = await c.request("POST", "/api/organizations", { name: "x".repeat(70_000) });
    assert.deepEqual([huge.status, huge.json.error], [413, "Large"]);
    const nothing = await c.get("/api/nothing-here");
    assert.deepEqual([nothing.status, nothing.json.error], [404, "Missing"]);
  });

  it("slows down someone who writes too fast, without affecting others", async () => {
    const fast = new Client();
    let last = 0;
    for (let i = 0; i < 125; i++) last = (await fast.post("/api/organizations", {})).status;
    assert.equal(last, 429);
    const blocked = await fast.post("/api/organizations", {});
    assert.equal(blocked.json.error, "Wait");
    assert.ok(Number(blocked.headers.get("retry-after")) >= 1);
    assert.equal((await new Client().post("/api/organizations", { name: "Other person" })).status, 201);
  });
});

describe("first start and connection problems", () => {
  it("creates its tables by itself on an empty database", async () => {
    await closePool();
    await query("drop table if exists entries, organizations, rate_limits cascade");
    await closePool(); // forget that the tables were already checked
    const res = await new Client().post("/api/organizations", { name: "First Visitor" });
    assert.equal(res.status, 201);
    const tables = await query<{ n: number }>(
      "select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_name in ('organizations','entries','rate_limits')",
    );
    assert.equal(tables[0]?.n, 3);
  });

  it("adds the description column to a database made by the first version", async () => {
    await closePool();
    await query("alter table entries drop column description");
    await closePool();
    const res = await new Client().post("/api/organizations", { name: "Upgrade Check" });
    assert.equal(res.status, 201);
    const org = res.json.organization.id;
    const added = await new Client().post(`/api/organizations/${org}/entries`, entry({ description: "after upgrade" }));
    assert.equal(added.json.entry.description, "after upgrade");
  });

  it("shows one plain word when the records can't be reached", async () => {
    const saved = process.env.DATABASE_URL;
    await closePool();
    process.env.DATABASE_URL = "postgres://nobody:nothing@127.0.0.1:1/none";
    try {
      const res = await fetch(`${base}/api/organizations`);
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), { error: "Unavailable" });
    } finally {
      process.env.DATABASE_URL = saved;
      await closePool();
    }
  });

  it("shows one plain word when the connection string is missing", async () => {
    const saved = process.env.DATABASE_URL;
    await closePool();
    delete process.env.DATABASE_URL;
    try {
      const res = await fetch(`${base}/api/organizations`);
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), { error: "Unavailable" });
    } finally {
      process.env.DATABASE_URL = saved;
      await closePool();
    }
  });
});
