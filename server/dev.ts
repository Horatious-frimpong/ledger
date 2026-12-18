import app from "./app.js";

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`Ledger is ready on http://localhost:${port}`));
