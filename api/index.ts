// Vercel runs this file as the single serverless function behind every /api/* request
// (see the rewrite in vercel.json). All routing happens inside the Express app.
import app from "../server/app.js";

export default app;
