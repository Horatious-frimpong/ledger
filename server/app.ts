import express from "express";
import { errorHandler, notFound } from "./errorHandler.js";
import { sameOriginWrites, securityHeaders } from "./security.js";
import { routes } from "./routes/index.js";

const app = express();
app.disable("x-powered-by");

app.use("/api", securityHeaders, sameOriginWrites, express.json({ limit: "20kb" }), routes, notFound);
app.use(errorHandler);

export default app;
