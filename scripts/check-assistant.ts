// Tries one tiny question with your Gemini key and says plainly what is wrong:  npm run assistant:check
import { DEFAULT_MODEL, createModelClient } from "../server/assistant/model.js";

const model = createModelClient();
if (!model) {
  console.log("GEMINI_API_KEY is empty. Add your key to .env (or to the Vercel environment variables), then run this again.");
  console.log("Get a free key at https://aistudio.google.com/apikey");
  process.exit(1);
}

const name = process.env.ASSISTANT_MODEL?.trim() || DEFAULT_MODEL;
console.log(`Asking ${name} one small question...`);
try {
  const reply = await model.complete({ system: "Answer in one short sentence.", tools: [], messages: [{ role: "user", content: "Say hello." }] });
  const text = reply.content.map((block) => (block.type === "text" ? block.text : "")).join("").trim();
  if (!text) {
    console.log("Google answered, but with no text. Try another model, for example ASSISTANT_MODEL=gemini-3.8-flash");
    process.exit(1);
  }
  console.log(`It works. The model said: ${text}`);
} catch (error) {
  const { status, message } = error as { status?: number; message: string };
  console.log(`It failed: ${message}\n`);
  if (status === 404) console.log("Google says that model is not available to you. Remove ASSISTANT_MODEL from .env, or set it to gemini-3.6-flash or gemini-3.5-flash-lite.");
  else if (status === 400 || status === 401 || status === 403) console.log("Google rejected the key. Make a new key at https://aistudio.google.com/apikey and paste it with no spaces or quotes.");
  else if (status === 429) console.log("You have used up the free limit for now. Wait a minute and try again.");
  else console.log("Google could not be reached or had a problem. Check your internet connection and try again.");
  process.exit(1);
}
