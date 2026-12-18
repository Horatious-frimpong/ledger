import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LIMITS } from "../../shared/constants";
import { Crumbs } from "../components/Crumbs";
import { Field } from "../components/Field";
import { api, toApiError } from "../lib/api";
import { useToast } from "../lib/toast";
import type { Organization } from "../lib/types";
import { usePageTitle } from "../lib/usePageTitle";

export default function NewOrganization() {
  usePageTitle("Add");
  const navigate = useNavigate();
  const notify = useToast();
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const { organization } = await api<{ organization: Organization }>("/organizations", { method: "POST", body: { name } });
      notify("Saved");
      navigate(`/o/${organization.id}`, { replace: true });
    } catch (error) {
      const failure = toApiError(error);
      if (Object.keys(failure.fields).length) setErrors(failure.fields);
      else notify(failure.message, "error");
      setBusy(false);
    }
  }

  return (
    <div className="container--narrow page">
      <Crumbs items={[{ label: "Organizations", to: "/" }, { label: "Add" }]} />
      <div className="page__head"><h1>Add</h1></div>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Name" error={errors.name}>
          {(props) => <input {...props} className="input" value={name} maxLength={LIMITS.nameMax} autoComplete="off" autoFocus onChange={(e) => setName(e.target.value)} />}
        </Field>
        <div className="btn-row">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />} Save
          </button>
          <Link to="/" className="btn btn--secondary">Cancel</Link>
        </div>
      </form>
    </div>
  );
}
