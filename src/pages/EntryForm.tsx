import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { CATEGORIES, KINDS, LIMITS, type Kind } from "../../shared/constants";
import { toInputValue } from "../../shared/money";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Crumbs } from "../components/Crumbs";
import { Field } from "../components/Field";
import { ErrorState, Loading } from "../components/States";
import { api, toApiError } from "../lib/api";
import { today } from "../lib/format";
import { useToast } from "../lib/toast";
import type { Entry, UsedCategories } from "../lib/types";
import { useAsync } from "../lib/useAsync";
import { useOrganization } from "../lib/useOrganization";
import { usePageTitle } from "../lib/usePageTitle";
import NotFound from "./NotFound";

const KIND_WORD: Record<Kind, string> = { revenue: "Revenue", expense: "Expense" };

function Form({ orgId, entry, startKind, back }: { orgId: string; entry?: Entry; startKind: Kind; back: string }) {
  const navigate = useNavigate();
  const notify = useToast();
  const form = useRef<HTMLFormElement>(null);
  const [kind, setKind] = useState<Kind>(entry?.kind ?? startKind);
  const [amount, setAmount] = useState(entry ? toInputValue(entry.amount) : "");
  const [date, setDate] = useState(entry?.happenedOn ?? today());
  const [category, setCategory] = useState(entry?.category ?? "");
  const [note, setNote] = useState(entry?.note ?? "");
  const [description, setDescription] = useState(entry?.description ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // After a failed save, move focus to the first field that needs attention.
  useEffect(() => {
    if (Object.keys(errors).length) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  // Quick picks: the standard ones plus any this organization has used before. Typing your own is always allowed.
  const used = useAsync((signal) => api<UsedCategories>(`/organizations/${orgId}/categories`, { signal }), [orgId]);
  const suggestions = [...new Set([...CATEGORIES[kind], ...(used.data?.[kind] ?? [])])];

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    const body = { kind, amount, happenedOn: date, category, note, description };
    try {
      if (entry) await api(`/organizations/${orgId}/entries/${entry.id}`, { method: "PATCH", body });
      else await api(`/organizations/${orgId}/entries`, { method: "POST", body });
      notify("Saved");
      navigate(back, { replace: true });
    } catch (error) {
      const failure = toApiError(error);
      if (Object.keys(failure.fields).length) setErrors(failure.fields);
      else notify(failure.message, "error");
      setBusy(false);
    }
  }

  async function remove() {
    if (!entry) return;
    setBusy(true);
    try {
      await api(`/organizations/${orgId}/entries/${entry.id}`, { method: "DELETE" });
      notify("Deleted");
      navigate(back, { replace: true });
    } catch (error) {
      notify(toApiError(error).message, "error");
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <>
      <form className="form" ref={form} onSubmit={submit} noValidate>
        <fieldset className="field">
          <legend className="field__label">Type</legend>
          <div className="choice">
            {KINDS.map((option) => (
              <label key={option}>
                <input type="radio" name="kind" value={option} checked={kind === option} onChange={() => setKind(option)} />
                {KIND_WORD[option]}
              </label>
            ))}
          </div>
          {errors.kind && <p className="field__error">{errors.kind}</p>}
        </fieldset>

        <div className="form-row">
          <Field label="Amount" error={errors.amount}>
            {(props) => (
              <div className="input-affix">
                <span className="input-affix__mark" aria-hidden="true">GH₵</span>
                <input {...props} className="input num" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
            )}
          </Field>
          <Field label="Date" error={errors.happenedOn}>
            {(props) => <input {...props} className="input" type="date" value={date} min={LIMITS.earliestDate} max={today()} onChange={(e) => setDate(e.target.value)} />}
          </Field>
        </div>

        <Field label="Category" error={errors.category}>
          {(props) => (
            <>
              <input {...props} className="input" value={category} maxLength={LIMITS.categoryMax} autoComplete="off" onChange={(e) => setCategory(e.target.value)} />
              <div className="chips" role="group" aria-label="Suggestions">
                {suggestions.map((name) => (
                  <button key={name} type="button" className="chip" aria-pressed={category.trim().toLowerCase() === name.toLowerCase()} onClick={() => setCategory(name)}>
                    {name}
                  </button>
                ))}
              </div>
            </>
          )}
        </Field>

        <Field label="Note" error={errors.note}>
          {(props) => <input {...props} className="input" value={note} maxLength={LIMITS.noteMax} autoComplete="off" onChange={(e) => setNote(e.target.value)} />}
        </Field>

        <Field label="Description" error={errors.description}>
          {(props) => <textarea {...props} className="input textarea" rows={4} value={description} maxLength={LIMITS.descriptionMax} onChange={(e) => setDescription(e.target.value)} />}
        </Field>

        <div className="btn-row">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />} Save
          </button>
          <Link to={back} className="btn btn--secondary">Cancel</Link>
        </div>
      </form>
      {entry && (
        <div className="danger-zone">
          <button type="button" className="btn btn--danger" onClick={() => setConfirming(true)}>Delete</button>
          <ConfirmDialog open={confirming} title="Delete" busy={busy} onConfirm={remove} onCancel={() => setConfirming(false)} />
        </div>
      )}
    </>
  );
}

export default function EntryForm() {
  const { orgId = "", entryId } = useParams();
  const location = useLocation();
  const { organization, error: orgError, reload: reloadOrg } = useOrganization(orgId);
  const entryState = useAsync(
    (signal) => (entryId ? api<{ entry: Entry }>(`/organizations/${orgId}/entries/${entryId}`, { signal }) : Promise.resolve(null)),
    [orgId, entryId],
  );
  usePageTitle(entryId ? "Edit" : "Add");

  const startKind: Kind = (location.state as { kind?: Kind } | null)?.kind === "expense" ? "expense" : "revenue";
  const back = `/o/${orgId}${location.search}`;

  const error = orgError ?? entryState.error;
  if (error?.status === 404) return <NotFound />;

  const ready = organization && (!entryId || entryState.data);
  return (
    <div className="container--narrow page">
      <Crumbs items={[{ label: "Organizations", to: "/" }, { label: organization?.name ?? "…", to: back }, { label: entryId ? "Edit" : "Add" }]} />
      <div className="page__head"><h1>{entryId ? "Edit" : "Add"}</h1></div>
      {error ? (
        <ErrorState error={error} onRetry={() => { reloadOrg(); entryState.reload(); }} />
      ) : !ready ? (
        <Loading />
      ) : (
        <Form orgId={orgId} entry={entryState.data?.entry} startKind={startKind} back={back} />
      )}
    </div>
  );
}
