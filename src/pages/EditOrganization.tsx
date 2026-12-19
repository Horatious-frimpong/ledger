import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { LIMITS } from "../../shared/constants";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Crumbs } from "../components/Crumbs";
import { Field } from "../components/Field";
import { ErrorState, Loading } from "../components/States";
import { api, toApiError } from "../lib/api";
import { useToast } from "../lib/toast";
import type { Organization } from "../lib/types";
import { useOrganization } from "../lib/useOrganization";
import { usePageTitle } from "../lib/usePageTitle";
import NotFound from "./NotFound";

function Form({ organization }: { organization: Organization }) {
  const navigate = useNavigate();
  const notify = useToast();
  const [name, setName] = useState(organization.name);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api(`/organizations/${organization.id}`, { method: "PATCH", body: { name } });
      notify("Saved");
      navigate(`/o/${organization.id}`, { replace: true });
    } catch (error) {
      const failure = toApiError(error);
      if (Object.keys(failure.fields).length) setErrors(failure.fields);
      else notify(failure.message, "error");
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api(`/organizations/${organization.id}`, { method: "DELETE" });
      notify("Deleted");
      navigate("/", { replace: true });
    } catch (error) {
      notify(toApiError(error).message, "error");
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Name" error={errors.name}>
          {(props) => <input {...props} className="input" value={name} maxLength={LIMITS.nameMax} autoComplete="off" onChange={(e) => setName(e.target.value)} />}
        </Field>
        <div className="btn-row">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />} Save
          </button>
          <Link to={`/o/${organization.id}`} className="btn btn--secondary">Cancel</Link>
        </div>
      </form>
      <div className="danger-zone">
        <button type="button" className="btn btn--danger" onClick={() => setConfirming(true)}>Delete</button>
      </div>
      <ConfirmDialog open={confirming} title="Delete" busy={busy} onConfirm={remove} onCancel={() => setConfirming(false)} />
    </>
  );
}

export default function EditOrganization() {
  const { orgId = "" } = useParams();
  const { organization, error, reload } = useOrganization(orgId);
  usePageTitle(organization ? `Edit ${organization.name}` : "Edit");

  if (error?.status === 404 || organization?.personal) return <NotFound />;
  return (
    <div className="container--narrow page">
      <Crumbs items={[{ label: "Organizations", to: "/" }, { label: organization?.name ?? "…", to: `/o/${orgId}` }, { label: "Edit" }]} />
      <div className="page__head"><h1>Edit</h1></div>
      {error ? <ErrorState error={error} onRetry={reload} /> : !organization ? <Loading /> : <Form organization={organization} />}
    </div>
  );
}
