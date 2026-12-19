import { Router } from "express";
import { assistantRouter } from "./assistant.js";
import { entriesRouter } from "./entries.js";
import { healthRouter } from "./health.js";
import { organizationsRouter } from "./organizations.js";
import { reportRouter } from "./report.js";

export const routes = Router();
routes.use(healthRouter, organizationsRouter, entriesRouter, reportRouter, assistantRouter);
