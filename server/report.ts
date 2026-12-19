import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import { APP_NAME } from "../shared/constants.js";
import { utcDay } from "../shared/dates.js";
import { formatCedis } from "../shared/money.js";
import type { CategoryTotal, Summary } from "./summary.js";

/** Find a bundled file whether the server runs from the project root or from a serverless bundle. */
function resource(...parts: string[]): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const found = [path.join(process.cwd(), "server", ...parts), path.join(here, ...parts)].find((p) => fs.existsSync(p));
  if (!found) throw new Error(`Bundled file is missing: ${parts.join("/")}`);
  return found;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function longDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** A safe file name: letters, digits, spaces and . _ - only. */
export function statementFileName(organizationName: string, from: string, to: string): string {
  const clean = organizationName.replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s+/g, " ").trim() || "Organization";
  return `Statement ${clean} ${from} to ${to}.pdf`;
}

const INK = "#14201a";
const GREY = "#5b675f";
const LINE = "#d9e0d6";
const GREEN = "#8ec446";
const GREEN_DARK = "#2f6b12";
const RED = "#b3261e";
const TINT = "#eef5e6";

/** Build the profit and loss statement for one organization as a PDF. */
export async function renderStatement(org: { id: string; name: string }, summary: Summary, preparedAt: Date): Promise<Buffer> {
  const REGULAR = resource("fonts", "LiberationSans-Regular.ttf");
  const BOLD = resource("fonts", "LiberationSans-Bold.ttf");
  const preparedOn = utcDay(preparedAt);
  const reference = `PL-${org.id.slice(0, 8).toUpperCase()}-${summary.from.replaceAll("-", "")}-${summary.to.replaceAll("-", "")}`;

  const doc = new PDFDocument({
    size: "A4",
    margin: 50,
    bufferPages: true,
    font: REGULAR,
    info: {
      Title: `Profit and Loss Statement - ${org.name}`,
      Author: APP_NAME,
      Subject: `${longDate(summary.from)} to ${longDate(summary.to)}`,
      CreationDate: preparedAt,
    },
  });
  doc.registerFont("Regular", REGULAR);
  doc.registerFont("Bold", BOLD);

  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const L = 50;
  const R = doc.page.width - 50;
  const W = R - L;
  const BOTTOM = 760;
  let y = 44;

  const ensureSpace = (height: number) => {
    if (y + height > BOTTOM) {
      doc.addPage();
      y = 50;
    }
  };

  // Heading
  doc.image(resource("assets", "logo.png"), L, y, { width: 44 });
  doc.font("Bold").fontSize(18).fillColor(INK).text(APP_NAME, L + 56, y + 13, { lineBreak: false });
  doc.font("Regular").fontSize(9.5).fillColor(GREY).text(`Prepared ${longDate(preparedOn)}`, L, y + 17, { width: W, align: "right", lineBreak: false });
  y += 58;
  doc.moveTo(L, y).lineTo(R, y).lineWidth(2.5).strokeColor(GREEN).stroke();
  y += 22;

  doc.font("Bold").fontSize(22).fillColor(INK).text("Profit and Loss Statement", L, y, { width: W });
  y = doc.y + 8;
  doc.font("Bold").fontSize(15).fillColor(INK).text(org.name, L, y, { width: W });
  y = doc.y + 6;
  doc.font("Regular").fontSize(11).fillColor(INK).text(`For the period ${longDate(summary.from)} to ${longDate(summary.to)}`, L, y, { width: W });
  y = doc.y + 3;
  doc.font("Regular").fontSize(9).fillColor(GREY).text("All amounts are in Ghana cedis (GH₵).", L, y, { width: W });
  y = doc.y + 20;

  const amountX = R - 150;
  const entriesX = L + 250;

  function section(title: string, totalLabel: string, rows: CategoryTotal[], total: number, emptyText: string) {
    ensureSpace(70);
    doc.rect(L, y, W, 24).fill(TINT);
    doc.font("Bold").fontSize(11.5).fillColor(INK).text(title, L + 8, y + 7, { lineBreak: false });
    doc.font("Regular").fontSize(9).fillColor(GREY).text("Entries", entriesX, y + 8, { width: 80, align: "right", lineBreak: false });
    doc.text("Amount", amountX, y + 8, { width: 142, align: "right", lineBreak: false });
    y += 24;

    if (rows.length === 0) {
      doc.font("Regular").fontSize(10.5).fillColor(GREY).text(emptyText, L + 8, y + 6, { lineBreak: false });
      y += 24;
    }
    for (const row of rows) {
      ensureSpace(22);
      doc.font("Regular").fontSize(10.5).fillColor(INK).text(row.category, L + 8, y + 6, { width: 220, lineBreak: false, ellipsis: true });
      doc.fillColor(GREY).text(String(row.count), entriesX, y + 6, { width: 80, align: "right", lineBreak: false });
      doc.fillColor(INK).text(formatCedis(row.total), amountX, y + 6, { width: 142, align: "right", lineBreak: false });
      y += 22;
      doc.moveTo(L, y).lineTo(R, y).lineWidth(0.5).strokeColor(LINE).stroke();
    }
    ensureSpace(28);
    doc.moveTo(L, y + 2).lineTo(R, y + 2).lineWidth(1).strokeColor(INK).stroke();
    doc.font("Bold").fontSize(11).fillColor(INK).text(totalLabel, L + 8, y + 9, { lineBreak: false });
    doc.text(formatCedis(total), amountX, y + 9, { width: 142, align: "right", lineBreak: false });
    y += 36;
  }

  section("Revenue", "Total revenue", summary.revenueByCategory, summary.revenue, "No revenue recorded");
  section("Expenses", "Total expenses", summary.expensesByCategory, summary.expenses, "No expenses recorded");

  // Result
  ensureSpace(90);
  const colour = summary.result === "profit" ? GREEN_DARK : summary.result === "loss" ? RED : INK;
  const label = summary.result === "profit" ? "Net profit" : summary.result === "loss" ? "Net loss" : "Break even";
  const figure = formatCedis(Math.abs(summary.balance));
  doc.rect(L, y, W, 66).lineWidth(1.2).strokeColor(INK).stroke();
  doc.font("Bold").fontSize(15).fillColor(colour).text(label, L + 14, y + 14, { lineBreak: false });
  doc.font("Regular").fontSize(9).fillColor(GREY).text("Total revenue less total expenses", L + 14, y + 36, { lineBreak: false });
  doc.font("Bold").fontSize(19).fillColor(colour);
  const figureWidth = doc.widthOfString(figure);
  doc.text(figure, R - 14 - figureWidth, y + 14, { lineBreak: false });
  // Two lines under the final figure: the accountant's mark for a closing balance.
  doc.lineWidth(1).strokeColor(colour);
  doc.moveTo(R - 14 - figureWidth, y + 41).lineTo(R - 14, y + 41).stroke();
  doc.moveTo(R - 14 - figureWidth, y + 44).lineTo(R - 14, y + 44).stroke();
  y += 84;

  ensureSpace(40);
  doc.font("Regular").fontSize(9).fillColor(GREY).text(
    `This statement lists only the records entered for ${org.name}. It covers entries dated from ${longDate(summary.from)} to ${longDate(summary.to)}, both days included. ${summary.entryCount} ${summary.entryCount === 1 ? "entry is" : "entries are"} included.`,
    L,
    y,
    { width: W },
  );

  // Footer on every page
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // lets the footer sit below the normal text area without adding a page
    doc.moveTo(L, 796).lineTo(R, 796).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.font("Regular").fontSize(8.5).fillColor(GREY);
    doc.text(`Reference ${reference}`, L, 804, { width: W / 2, lineBreak: false });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, L + W / 2, 804, { width: W / 2, align: "right", lineBreak: false });
  }

  doc.end();
  return done;
}
