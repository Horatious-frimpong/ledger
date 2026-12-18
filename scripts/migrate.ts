// Creates the database tables:  npm run db:migrate
// The server also does this by itself the first time it starts, so this is only a handy check.
import { closePool, databaseProblem, ensureSchema } from "../server/db.js";

try {
  await ensureSchema();
  console.log("Your database is ready.");
} catch (error) {
  console.error(databaseProblem(error) ?? "We couldn't set up the database.");
  console.error(`(Details: ${(error as Error).message})`);
  process.exitCode = 1;
} finally {
  await closePool();
}
