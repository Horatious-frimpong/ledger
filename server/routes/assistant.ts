import { Router } from "express";
import { z } from "zod";
import { AppError, WORDS } from "../errors.js";
import { runAssistant } from "../assistant/run.js";
import { getModel } from "../assistant/model.js";
import { rateLimit } from "../security.js";
import { parse } from "../validation.js";
import { loadOrganization } from "./organizations.js";

export const assistantRouter = Router();

const bodySchema = z
  .object({
    messages: z
      .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1, "Required").max(1500, "Long") }))
      .min(1, "Required")
      .max(10, "Long"),
  })
  .transform((value, ctx) => {
    // A conversation always starts with the owner's message and ends with one.
    const messages = [...value.messages];
    while (messages[0]?.role === "assistant") messages.shift();
    if (messages.at(-1)?.role !== "user") {
      ctx.addIssue({ code: "custom", path: ["messages"], message: "Invalid" });
      return z.NEVER;
    }
    return { messages };
  });

// Each question costs money and there is no login, so each visitor is limited per hour (there is no overall daily limit).
const perVisitor = rateLimit("assistant", 20, 3600);

assistantRouter.post("/organizations/:orgId/assistant", perVisitor, async (req, res) => {
  const org = await loadOrganization(req);
  const model = getModel();
  if (!model) {
    console.error("The assistant is switched off because ANTHROPIC_API_KEY is not set. Add it to .env (or to the Vercel environment variables).");
    throw new AppError(503, WORDS.unavailable);
  }
  const { messages } = parse(bodySchema, req.body);

  res.json(await runAssistant({ model, organizationId: org.id, organizationName: org.name, history: messages }));
});
