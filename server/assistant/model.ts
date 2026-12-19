/** A small, library-independent description of one conversation with the model. */
export type TextBlock = { type: "text"; text: string };
export type ToolUseBlock = { type: "tool_use"; id: string; name: string; input: unknown; /** Gemini asks for this to be sent back with the call. */ signature?: string };
export type ToolResultBlock = { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };
export type Turn =
  | { role: "user"; content: string | ToolResultBlock[] }
  | { role: "assistant"; content: (TextBlock | ToolUseBlock)[] };

export type ToolSpec = {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
};

export type ModelRequest = { system: string; tools: ToolSpec[]; messages: Turn[] };
export type ModelReply = { content: (TextBlock | ToolUseBlock)[]; stopReason: string | null };
export interface ModelClient {
  complete(request: ModelRequest): Promise<ModelReply>;
}

// Google has stopped offering the older gemini-2.5 models to new keys (they answer "not found"), so the default is a current free one.
export const DEFAULT_MODEL = "gemini-3.6-flash";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

type GeminiPart = {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { name: string; args?: unknown };
  functionResponse?: { name: string; response: Record<string, unknown> };
};
type GeminiContent = { role: "user" | "model"; parts: GeminiPart[] };

/** Gemini wants upper-case type names in a tool's description of its inputs. */
function geminiSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(geminiSchema);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, key === "type" && typeof inner === "string" ? inner.toUpperCase() : geminiSchema(inner)]),
    );
  }
  return value;
}

/** Turn the app's conversation into Gemini's format. Gemini has no tool-call ids, so results are matched back to calls by name. */
export function toGeminiContents(messages: Turn[]): GeminiContent[] {
  const names = new Map<string, string>();
  const contents: GeminiContent[] = [];
  for (const turn of messages) {
    if (turn.role === "assistant") {
      const parts: GeminiPart[] = [];
      for (const block of turn.content) {
        if (block.type === "text") parts.push({ text: block.text });
        else {
          names.set(block.id, block.name);
          parts.push({ functionCall: { name: block.name, args: block.input ?? {} }, ...(block.signature ? { thoughtSignature: block.signature } : {}) });
        }
      }
      contents.push({ role: "model", parts });
    } else if (typeof turn.content === "string") {
      contents.push({ role: "user", parts: [{ text: turn.content }] });
    } else {
      contents.push({
        role: "user",
        parts: turn.content.map((result) => ({
          functionResponse: { name: names.get(result.tool_use_id) ?? "unknown", response: result.is_error ? { error: result.content } : { result: result.content } },
        })),
      });
    }
  }
  return contents;
}

const failure = (status: number, message: string) => Object.assign(new Error(message), { status });

/** The real model: Google's Gemini, called over plain HTTPS so no extra library is needed. */
export function createGeminiClient(options: { apiKey: string; model?: string; fetchImpl?: typeof fetch }): ModelClient {
  const { apiKey, model = DEFAULT_MODEL, fetchImpl = fetch } = options;
  const url = `${ENDPOINT}/${encodeURIComponent(model)}:generateContent`;
  return {
    async complete(request) {
      const body = JSON.stringify({
        systemInstruction: { parts: [{ text: request.system }] },
        contents: toGeminiContents(request.messages),
        ...(request.tools.length ? { tools: [{ functionDeclarations: request.tools.map((t) => ({ name: t.name, description: t.description, parameters: geminiSchema(t.input_schema) })) }] } : {}),
        generationConfig: { maxOutputTokens: 4096, temperature: 0.3 },
      });

      let response: Response | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          // The key goes in a header, never in the address, so it cannot end up in a log line.
          response = await fetchImpl(url, {
            method: "POST",
            headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
            body,
            signal: AbortSignal.timeout(40_000),
          });
        } catch (error) {
          if (attempt === 1) throw failure(0, `Could not reach Gemini (${(error as Error).message})`);
          continue;
        }
        if (response.status !== 503 || attempt === 1) break;
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      if (!response) throw failure(0, "Could not reach Gemini");
      if (!response.ok) {
        const detail = (await response.text().catch(() => "")).slice(0, 300);
        throw failure(response.status, `Gemini answered ${response.status}: ${detail}`);
      }

      const data = (await response.json()) as { candidates?: { content?: { parts?: GeminiPart[] } }[] };
      const content: ModelReply["content"] = [];
      let calls = 0;
      for (const part of data.candidates?.[0]?.content?.parts ?? []) {
        if (part.thought) continue; // the model's private reasoning is never shown
        if (part.functionCall) {
          content.push({ type: "tool_use", id: `${part.functionCall.name}:${calls++}`, name: part.functionCall.name, input: part.functionCall.args ?? {}, ...(part.thoughtSignature ? { signature: part.thoughtSignature } : {}) });
        } else if (typeof part.text === "string" && part.text) {
          content.push({ type: "text", text: part.text });
        }
      }
      return { content, stopReason: calls > 0 ? "tool_use" : "end" };
    },
  };
}

/** The real model. Returns null when no API key has been set, which switches the assistant off. */
export function createModelClient(): ModelClient | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return createGeminiClient({ apiKey, model: process.env.ASSISTANT_MODEL?.trim() || DEFAULT_MODEL });
}

let override: ModelClient | null | undefined;

/** Lets the tests swap in a scripted model so they never call the real service. */
export function setModelForTests(model: ModelClient | null | undefined) {
  override = model;
}

export function getModel(): ModelClient | null {
  return override !== undefined ? override : createModelClient();
}

/** Did the model service reject our setup (bad key, unknown model)? Those are problems for the owner, not the visitor. */
export function isConfigurationProblem(error: unknown): boolean {
  const status = (error as { status?: number })?.status;
  return status === 400 || status === 401 || status === 403 || status === 404;
}

export function isBusy(error: unknown): boolean {
  const status = (error as { status?: number })?.status;
  return status === 429 || status === 503 || status === 529;
}
