# Ledger

Record revenue and expenses for each organization, see whether each one is in profit or loss, and
download a Profit and Loss Statement as a PDF. Amounts are in Ghana cedis (GH₵).

What it does

- **General**: a built-in space for records that belong to no organization. It works like an organization (totals, report, assistant) but can't be renamed or deleted.
- **All**: one screen with the combined revenue, expenses and balance of every organization and General, a line for each, and a combined report to download.
- **Organizations**: add as many as you like. Each one keeps its own records, and the server only ever
  reads or changes records through the organization's own address, so one organization can never see
  another's revenue or expenses (the tests prove this).
- **Entries**: one-time revenue and expenses with an amount, date, category (pick a quick one or type your own), and an optional short note and longer description.
- **Profit or loss**: revenue minus expenses for any period (month, quarter, year, all, or your own dates).
  The result is Profit, Loss or Even. The sums are done in the database on whole pesewas, so there is no
  rounding drift (GH₵ 0.10 + GH₵ 0.20 is exactly GH₵ 0.30).
- **Report**: a Profit and Loss Statement for the chosen period, shown on screen and downloadable as a PDF
  with a reference number.
- **Assistant**: a chat page for each organization. It can answer questions, spot problems (large or
  duplicate entries, missing months, near-identical categories), explain a profit or loss, and prepare new
  entries or changes from a typed message such as "Paid GH₵ 200 for fuel yesterday". It only ever
  suggests: nothing is saved until you press Confirm. It can see only the organization you opened, and
  it cannot delete anything.
- **Screen words**: every label, button and message is one word.
- There is no login, by design (you are the only user). Anyone who can open the site can see and change
  everything, so keep it on your own computer or behind a private address.

## Run it on your computer

You need Node 22+ and a Postgres database (a free Neon database works well).

1. `npm install`
2. Copy `.env.example` to `.env` and put your database connection string in it.
3. `npm run doctor` checks the setup. `npm run dev` starts it at http://localhost:5173.

The tables are created automatically the first time the server starts (`npm run db:migrate` does it on demand).

## Test it

Tests wipe their database, so use a separate one:

    TEST_DATABASE_URL=postgres://user:pass@localhost:5432/ledger_test npm test
    npm run typecheck

`npm run build && npm run preview:full` serves the production build with the same security headers as Vercel.

## Put it online (Vercel)

1. Push the folder to GitHub and import it in Vercel.
2. Add `DATABASE_URL` under Settings, Environment Variables (use Neon's pooled connection string).
3. Deploy. `vercel.json` already sets the API route, the security headers and the PDF fonts.

## How it is built

- `shared/`: amounts, dates, categories used by both sides.
- `server/`: Express API (`routes/`), PDF statement (`report.ts`), Postgres access (`db.ts`, `schema.ts`),
  security headers, same-site write check and rate limiting (`security.ts`).
- `src/`: React screens and styles. `api/index.ts` is the Vercel entry point.

Security: strict Content-Security-Policy, HSTS, no framing, locked-down Permissions-Policy, parameterised SQL
only, input checked on the server, writes rate limited, one-word error messages (no technical detail leaks).
The PDF fonts are Liberation Sans (SIL Open Font License).

The assistant uses Google Gemini (set `GEMINI_API_KEY`, a free key from https://aistudio.google.com/apikey; optional `ASSISTANT_MODEL`, default `gemini-2.5-flash`). When you use it, the questions and the records it looks up for the open organization
are sent to Google to produce the answer. The free Gemini plan has its own limits, and Google may use free-plan content to improve its products, so keep that in mind for private figures. Because there is no login, each visitor is limited to 20 questions
an hour, so a stranger can't run up your bill. There is no daily limit. The tests use a
scripted stand-in, so they never call the real service.

Ideas for later: repeating (recurring) entries, a password, CSV export.
