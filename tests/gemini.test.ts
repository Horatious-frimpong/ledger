import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createGeminiClient, isBusy, isConfigurationProblem, toGeminiContents, type ModelRequest } from "../server/assistant/model.js";
import { TOOLS } from "../server/assistant/tools.js";

type Sent = { url: string; headers: Record<string, string>; body: any };

/** A stand-in for Google's server that records what it was sent. */
function fakeGoogle(replies: (Response | Error)[]) {
  const sent: Sent[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const next = replies[Math.min(sent.length - 1, replies.length - 1)]!;
    if (next instanceof Error) throw next;
    return next.clone();
  }) as unknown as typeof fetch;
  return { sent, fetchImpl };
}
const ok = (parts: unknown[]) => new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts } }] }), { status: 200 });
const request = (over: Partial<ModelRequest> = {}): ModelRequest => ({ system: "Be brief.", tools: TOOLS, messages: [{ role: "user", content: "Hello" }], ...over });

describe("Gemini client", () => {
  it("sends the key in a header, the system text, the tools and the conversation", async () => {
    const { sent, fetchImpl } = fakeGoogle([ok([{ text: "Hi there" }])]);
    const client = createGeminiClient({ apiKey: "SECRET-KEY", model: "gemini-test", fetchImpl });
    const reply = await client.complete(request());
    assert.deepEqual(reply, { content: [{ type: "text", text: "Hi there" }], stopReason: "end" });
    const call = sent[0]!;
    assert.equal(call.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent");
    assert.equal(call.headers["x-goog-api-key"], "SECRET-KEY");
    assert.ok(!call.url.includes("SECRET-KEY"));
    assert.equal(call.body.systemInstruction.parts[0].text, "Be brief.");
    assert.deepEqual(call.body.contents, [{ role: "user", parts: [{ text: "Hello" }] }]);
    const declared = call.body.tools[0].functionDeclarations;
    assert.deepEqual(declared.map((t: { name: string }) => t.name), TOOLS.map((t) => t.name));
    assert.equal(declared[0].parameters.type, "OBJECT");
    assert.equal(declared[0].parameters.properties.from.type, "STRING");
    assert.equal(declared[2].parameters.properties.limit.type, "INTEGER");
    assert.equal(declared[2].parameters.properties.kind.enum[0], "revenue"); // values are not upper-cased
  });

  it("leaves the tools out when there are none", async () => {
    const { sent, fetchImpl } = fakeGoogle([ok([{ text: "Hello" }])]);
    await createGeminiClient({ apiKey: "k", fetchImpl }).complete(request({ tools: [] }));
    assert.equal("tools" in sent[0]!.body, false);
  });

  it("turns function calls into tool calls and keeps the signature", async () => {
    const { fetchImpl } = fakeGoogle([ok([{ thought: true, text: "private" }, { functionCall: { name: "get_summary", args: { from: "2026-01-01", to: "2026-12-31" } }, thoughtSignature: "sig1" }, { functionCall: { name: "monthly_totals", args: {} } }])]);
    const reply = await createGeminiClient({ apiKey: "k", fetchImpl }).complete(request());
    assert.equal(reply.stopReason, "tool_use");
    assert.deepEqual(reply.content, [
      { type: "tool_use", id: "get_summary:0", name: "get_summary", input: { from: "2026-01-01", to: "2026-12-31" }, signature: "sig1" },
      { type: "tool_use", id: "monthly_totals:1", name: "monthly_totals", input: {} },
    ]);
  });

  it("sends tool results back matched to their calls by name", () => {
    const contents = toGeminiContents([
      { role: "user", content: "Totals?" },
      { role: "assistant", content: [{ type: "text", text: "Looking." }, { type: "tool_use", id: "get_summary:0", name: "get_summary", input: { a: 1 }, signature: "sig1" }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "get_summary:0", content: "{\"revenue\":\"10.00\"}" }, { type: "tool_result", tool_use_id: "zzz", content: "bad", is_error: true }] },
    ]);
    assert.deepEqual(contents[1], { role: "model", parts: [{ text: "Looking." }, { functionCall: { name: "get_summary", args: { a: 1 } }, thoughtSignature: "sig1" }] });
    assert.deepEqual(contents[2]!.parts, [
      { functionResponse: { name: "get_summary", response: { result: "{\"revenue\":\"10.00\"}" } } },
      { functionResponse: { name: "unknown", response: { error: "bad" } } },
    ]);
  });

  it("returns nothing when Gemini blocks or returns nothing", async () => {
    const { fetchImpl } = fakeGoogle([new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 })]);
    const reply = await createGeminiClient({ apiKey: "k", fetchImpl }).complete(request());
    assert.deepEqual(reply.content, []);
  });

  it("reports errors with their status and never includes the key", async () => {
    const { fetchImpl } = fakeGoogle([new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 400 })]);
    await assert.rejects(createGeminiClient({ apiKey: "SECRET-KEY", fetchImpl }).complete(request()), (error: Error & { status?: number }) => {
      assert.equal(error.status, 400);
      assert.ok(!error.message.includes("SECRET-KEY"));
      assert.equal(isConfigurationProblem(error), true);
      return true;
    });
    const limited = fakeGoogle([new Response("{}", { status: 429 })]);
    await assert.rejects(createGeminiClient({ apiKey: "k", fetchImpl: limited.fetchImpl }).complete(request()), (error) => isBusy(error));
  });

  it("tries once more when Gemini is overloaded or the network drops", async () => {
    const busy = fakeGoogle([new Response("{}", { status: 503 }), ok([{ text: "Back" }])]);
    assert.equal((await createGeminiClient({ apiKey: "k", fetchImpl: busy.fetchImpl }).complete(request())).content[0]?.type, "text");
    assert.equal(busy.sent.length, 2);
    const dropped = fakeGoogle([new Error("socket hang up"), ok([{ text: "Back" }])]);
    assert.equal((await createGeminiClient({ apiKey: "k", fetchImpl: dropped.fetchImpl }).complete(request())).content.length, 1);
    const down = fakeGoogle([new Error("offline")]);
    await assert.rejects(createGeminiClient({ apiKey: "k", fetchImpl: down.fetchImpl }).complete(request()), /Could not reach Gemini/);
  });
});
