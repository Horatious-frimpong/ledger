import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useParams } from "react-router-dom";
import { Crumbs } from "../components/Crumbs";
import { api, toApiError } from "../lib/api";
import { formatDate } from "../lib/format";
import { useToast } from "../lib/toast";
import type { Proposal, ProposedFields } from "../lib/types";
import { useOrganization } from "../lib/useOrganization";
import { usePageTitle } from "../lib/usePageTitle";
import { formatCedis, parseAmount } from "../../shared/money";
import NotFound from "./NotFound";

type Status = "pending" | "saving" | "saved" | "skipped" | "failed";
type Tracked = { proposal: Proposal; status: Status; error?: string };
type Message = { id: number; role: "user" | "assistant"; text: string; proposals?: Tracked[] };
type Turn = { role: "user" | "assistant"; content: string };

const MAX = 1500;

const STARTERS: { label: string; prompt: string }[] = [
  { label: "Summary", prompt: "Give me a short summary of this year so far: revenue, expenses, and whether there is a profit or a loss, and the main reasons." },
  { label: "Problems", prompt: "Check my records for anything unusual: very large entries, possible duplicates, months with no entries, or categories that look like the same thing spelled differently." },
  { label: "Advice", prompt: "Based on this year's figures, what practical steps could improve the balance?" },
];
const ADD_EXAMPLE = "Paid GH₵ 200 for fuel yesterday";

const KIND: Record<ProposedFields["kind"], string> = { revenue: "Revenue", expense: "Expense" };

/** The fields in the order they are shown, each with a function that makes the value readable. */
const FIELDS: { key: keyof ProposedFields; label: string; show: (v: string) => string }[] = [
  { key: "kind", label: "Type", show: (v) => KIND[v as ProposedFields["kind"]] ?? v },
  { key: "amount", label: "Amount", show: (v) => formatCedis(parseAmount(v) ?? 0) },
  { key: "happenedOn", label: "Date", show: formatDate },
  { key: "category", label: "Category", show: (v) => v },
  { key: "note", label: "Note", show: (v) => v },
  { key: "description", label: "Description", show: (v) => v },
];

function ProposalCard({ item, onConfirm, onSkip }: { item: Tracked; onConfirm: () => void; onSkip: () => void }) {
  const { proposal, status } = item;
  const busy = status === "saving";
  return (
    <article className={`proposal proposal--${status}`} aria-label={proposal.action === "add" ? "Add" : "Edit"}>
      <h3>{proposal.action === "add" ? "Add" : "Edit"}</h3>
      <dl className="proposal__fields">
        {FIELDS.map(({ key, label, show }) => {
          const now = proposal.entry[key];
          const was = proposal.before?.[key];
          const changed = was !== undefined && was !== now;
          if (!now && !was) return null;
          return (
            <div key={key} className={changed ? "is-changed" : undefined}>
              <dt>{label}</dt>
              <dd className={key === "amount" ? "num" : undefined}>
                {changed && was && <s className="proposal__was">{show(was)}</s>}
                {now ? show(now) : "—"}
              </dd>
            </div>
          );
        })}
      </dl>
      {status === "saved" ? (
        <p className="proposal__state proposal__state--saved" role="status">Saved</p>
      ) : status === "skipped" ? (
        <p className="proposal__state">Skipped</p>
      ) : (
        <div className="btn-row">
          <button type="button" className="btn btn--primary btn--small" onClick={onConfirm} disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />} Confirm
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={onSkip} disabled={busy}>Skip</button>
          {status === "failed" && <span className="field__error" role="alert">{item.error ?? "Failed"}</span>}
        </div>
      )}
    </article>
  );
}

export default function Assistant() {
  const { orgId = "" } = useParams();
  const { organization, error: orgError } = useOrganization(orgId);
  const notify = useToast();
  usePageTitle(organization ? `Assistant ${organization.name}` : "Assistant");

  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const nextId = useRef(1);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const lastHistory = useRef<Turn[] | null>(null);
  const savedNotes = useRef<string[]>([]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, busy, failure]);

  if (orgError?.status === 404) return <NotFound />;

  async function ask(history: Turn[]) {
    lastHistory.current = history;
    setBusy(true);
    setFailure(null);
    try {
      const result = await api<{ reply: string; proposals: Proposal[] }>(`/organizations/${orgId}/assistant`, { method: "POST", body: { messages: history } });
      setMessages((list) => [
        ...list,
        { id: nextId.current++, role: "assistant", text: result.reply, proposals: result.proposals.map((proposal) => ({ proposal, status: "pending" as Status })) },
      ]);
    } catch (error) {
      setFailure(toApiError(error).message);
    } finally {
      setBusy(false);
    }
  }

  function send(raw: string) {
    const typed = raw.trim();
    if (!typed || busy) return;
    // Tell the assistant about changes the owner confirmed since the last message, so it doesn't offer them twice.
    const note = savedNotes.current.length ? `(Saved since my last message: ${savedNotes.current.join("; ")}.)\n` : "";
    savedNotes.current = [];
    const content = `${note}${typed}`.slice(0, MAX);
    const earlier: Turn[] = messages.map((m) => ({ role: m.role, content: m.text.slice(0, MAX) }));
    const history: Turn[] = [...earlier, { role: "user", content }];
    setMessages((list) => [...list, { id: nextId.current++, role: "user", text: typed }]);
    setText("");
    void ask(history.slice(-10));
  }

  function setStatus(messageId: number, proposalId: string, status: Status, error?: string) {
    setMessages((list) =>
      list.map((m) =>
        m.id === messageId ? { ...m, proposals: m.proposals?.map((t) => (t.proposal.id === proposalId ? { ...t, status, error } : t)) } : m,
      ),
    );
  }

  async function confirm(messageId: number, proposal: Proposal) {
    setStatus(messageId, proposal.id, "saving");
    try {
      const path = proposal.action === "add" ? `/organizations/${orgId}/entries` : `/organizations/${orgId}/entries/${proposal.entryId}`;
      await api(path, { method: proposal.action === "add" ? "POST" : "PATCH", body: proposal.entry });
      setStatus(messageId, proposal.id, "saved");
      const e = proposal.entry;
      savedNotes.current.push(`${proposal.action === "add" ? "added" : "changed to"} ${e.kind} GH₵ ${e.amount}, ${e.category}, ${e.happenedOn}`);
      notify("Saved");
    } catch (error) {
      const failed = toApiError(error);
      const detail = Object.values(failed.fields)[0] ?? failed.message;
      setStatus(messageId, proposal.id, "failed", detail);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(text);
    }
  }

  return (
    <div className="container page">
      <Crumbs items={[{ label: "Organizations", to: "/" }, { label: organization?.name ?? "…", to: `/o/${orgId}` }, { label: "Assistant" }]} />
      <div className="page__head"><h1>Assistant</h1></div>

      <div className="chat">
        <div className="chat__log" aria-live="polite" aria-relevant="additions">
          {messages.length === 0 && (
            <div className="chat__starters" role="group" aria-label="Start">
              {STARTERS.map((s) => (
                <button key={s.label} type="button" className="chip" onClick={() => send(s.prompt)} disabled={busy}>{s.label}</button>
              ))}
              <button type="button" className="chip" onClick={() => { setText(ADD_EXAMPLE); input.current?.focus(); }}>Add</button>
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={`bubble bubble--${m.role}`}>
              <p className="bubble__text">{m.text}</p>
              {m.proposals?.map((item) => (
                <ProposalCard
                  key={item.proposal.id}
                  item={item}
                  onConfirm={() => void confirm(m.id, item.proposal)}
                  onSkip={() => setStatus(m.id, item.proposal.id, "skipped")}
                />
              ))}
            </div>
          ))}
          {busy && (
            <p className="muted chat__thinking" role="status"><span className="spinner" aria-hidden="true" /> Thinking</p>
          )}
          {failure && (
            <div className="alert" role="alert">
              <strong>{failure}</strong>
              {lastHistory.current && (
                <button type="button" className="btn btn--secondary btn--small" onClick={() => void ask(lastHistory.current!)} disabled={busy}>Retry</button>
              )}
            </div>
          )}
          <div ref={end} className="chat__end" />
        </div>

        <form className="chat__composer" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <label className="sr-only" htmlFor="chat-message">Message</label>
          <textarea
            id="chat-message"
            ref={input}
            className="input textarea"
            rows={2}
            maxLength={MAX - 200}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button type="submit" className="btn btn--primary" disabled={busy || !text.trim()}>Send</button>
        </form>
      </div>
    </div>
  );
}
