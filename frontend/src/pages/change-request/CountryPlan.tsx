import { useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import ChangeRequestHeader from "../../components/ChangeRequestHeader";
import { WithChangeRequest } from "../../components/WithChangeRequest";
import LoadState from "../../components/LoadState";
import { confirmDialog } from "../../components/ConfirmDialog";
import { AffectedSkus, SkuMatrix } from "../../components/ScalePanel";
import { SharedPartsNote } from "../../components/SharedComponentImpact";
import ApprovalDocuments from "../../components/ApprovalDocuments";
import { api, type CountryAssessment, type CountryPlan as Plan } from "../../api/client";
import { useApi } from "../../api/useApi";
import type { ChangeRequestDetail } from "../../data/types";
import { formatDate } from "../../utils/formatDate";
import Select from "../../components/Select";

const ACTION_STATUSES = ["Not started", "In progress", "Complete", "Not needed"];
const ACTION_TYPES = ["Submission", "Notification", "Documentation", "Internal", "Other"];

export default function CountryPlan() {
  const { id = "" } = useParams();
  return <WithChangeRequest id={id}>{(detail) => <CountryPlanView id={id} detail={detail} />}</WithChangeRequest>;
}

/** Shared busy/error state for every save on this page; each save returns the fresh plan. */
function useMutation(onPlan: (p: Plan) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<Plan>) => {
    setBusy(true);
    setError(null);
    try {
      onPlan(await fn());
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function CountryPlanView({ id, detail }: { id: string; detail: ChangeRequestDetail }) {
  const { data, loading, error, reload } = useApi(() => api.getCountryPlan(id), [id]);
  const [edited, setEdited] = useState<Plan | null>(null);
  const plan = edited ?? data;
  const mutation = useMutation(setEdited);
  const refresh = async () => {
    try {
      setEdited(await api.getCountryPlan(id));
    } catch {
      /* keep the current view */
    }
  };

  const header = (
    <ChangeRequestHeader
      id={id}
      crumb={`Change Request · ${id} — ${detail.title.toUpperCase()}`}
      title="Country Plan"
      subtitle="Impact, timeline and regulatory actions for every country / health authority."
      active="countries"
    />
  );

  if (!plan) {
    return (
      <div>
        {header}
        <LoadState loading={loading} error={error} onRetry={reload} compact />
      </div>
    );
  }

  // The country table (row picker) was removed, so the actions card shows the US.
  const country = plan.countries.find((c) => c.country === "US") ?? plan.countries[0];

  return (
    <div>
      {header}

      <SharedPartsNote id={id} variant="country-plan" />

      {mutation.error && (
        <div className="alert-box" style={{ marginBottom: 12 }}>
          <AlertTriangle /> {mutation.error}
        </div>
      )}

      {country && <ActionsCard key={country.id + country.updatedAt} id={id} country={country} mutation={mutation} />}

      <SkuMatrix plan={plan} />
      <div className="card"><ApprovalDocuments id={id} /></div>
      <AffectedSkus id={id} plan={plan} onChanged={refresh} />
    </div>
  );
}

type Mutation = ReturnType<typeof useMutation>;

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="field" style={{ marginBottom: 12 }}>
      <div className="field-label">{label}</div>
      {children}
      {hint && <div className="muted-note" style={{ marginTop: 4 }}>{hint}</div>}
    </div>
  );
}

function ActionsCard({ id, country, mutation }: { id: string; country: CountryAssessment; mutation: Mutation }) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState("Documentation");
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState("");

  const add = async () => {
    if (title.trim().length < 2) return;
    const ok = await mutation.run(() =>
      api.addCountryAction(id, country.country, { title: title.trim(), actionType: type, owner: owner || null, dueDate: due || null }),
    );
    if (ok) {
      setTitle("");
      setOwner("");
      setDue("");
    }
  };

  const remove = async (actionId: string, actionTitle: string) => {
    const ok = await confirmDialog({
      title: "Delete this action?",
      message: actionTitle,
      confirmLabel: "Delete",
      danger: true,
    });
    if (ok) mutation.run(() => api.deleteCountryAction(id, country.country, actionId));
  };

  return (
    <div className="card">
      <div className="card-title" style={{ marginBottom: 6 }}>Regulatory actions — {country.countryName}</div>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Action</th>
              <th>Type</th>
              <th>Owner</th>
              <th>Due</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {country.actions.map((a) => (
              <tr key={a.id}>
                <td>
                  {a.title}
                  {a.source === "ai" && <span className="estimate-badge">AI</span>}
                  {a.notes && <div className="muted-note">{a.notes}</div>}
                </td>
                <td>{a.actionType ?? "—"}</td>
                <td>{a.owner ?? "—"}</td>
                <td>{formatDate(a.dueDate)}</td>
                <td>
                  <Select
                    className="inline-select"
                    value={a.status}
                    disabled={mutation.busy}
                    onChange={(e) => mutation.run(() => api.updateCountryAction(id, country.country, a.id, { status: e.target.value }))}
                  >
                    {ACTION_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </Select>
                </td>
                <td>
                  <button
                    className="btn btn-ghost"
                    style={{ padding: 4 }}
                    title="Delete action"
                    disabled={mutation.busy}
                    onClick={() => remove(a.id, a.title)}
                  >
                    <Trash2 />
                  </button>
                </td>
              </tr>
            ))}
            {country.actions.length === 0 && (
              <tr>
                <td colSpan={6} style={{ color: "var(--ink-500)" }}>No actions yet for {country.countryName}.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="filter-grid" style={{ marginTop: 14, alignItems: "end" }}>
        <Field label="New action">
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Update risk management file" maxLength={300} />
        </Field>
        <Field label="Type">
          <Select value={type} onChange={(e) => setType(e.target.value)}>
            {ACTION_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Owner">
          <input type="text" value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={200} />
        </Field>
        <Field label="Due date">
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="btn btn-secondary" disabled={mutation.busy || title.trim().length < 2} onClick={add}>
          <Plus /> Add action
        </button>
      </div>
    </div>
  );
}
