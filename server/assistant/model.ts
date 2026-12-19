import Anthropic from "@anthropic-ai/sdk";

/** A small, library-independent description of one conversation with the model. */
export type TextBlock = { type: "text"; text: string };
export type ToolUseBlock = { type: "tool_use"; id: string; name: string; input: unknown };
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

export const DEFAULT_MODEL = "claude-sonnet-5-5";

/** The real model. Returns null when no API key has been set, which switches the assistant off. */
export function createModelClient(): ModelClient | null {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 40_000 });
  const model = process.env.ASSISTANT_MODEL?.trim() || DEFAULT_MODEL;
  return {
    async complete(request) {
      const response = await client.messages.create({
        model,
        max_tokens: 1500,
        system: request.system,
        tools: request.tools as Anthropic.Tool[],
        messages: request.messages as Anthropic.MessageParam[],
      });
      const content: ModelReply["content"] = [];
      for (const block of response.content) {
        if (block.type === "text") content.push({ type: "text", text: block.text });
        else if (block.type === "tool_use") content.push({ type: "tool_use", id: block.id, name: block.name, input: block.input });
      }
      return { content, stopReason: response.stop_reason };
    },
  };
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
  return status === 429 || status === 529;
}
