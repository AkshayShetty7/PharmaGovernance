import { useNavigate } from "react-router-dom";
import { Plus, ChevronRight, GitPullRequest } from "lucide-react";
import PageHeader from "../components/PageHeader";
import DonutChart from "../components/DonutChart";
import StatusBarChart from "../components/StatusBarChart";
import { RiskPill, StatusPill } from "../components/Pill";
import LoadState from "../components/LoadState";
import CountUp, { Trend } from "../components/CountUp";
import { api } from "../api/client";
import { useApi } from "../api/useApi";
import { formatDate } from "../utils/formatDate";

const PALETTE = ["var(--chart-blue)", "var(--chart-green)", "var(--chart-amber)", "var(--chart-slate)", "var(--chart-purple)", "var(--chart-cyan)", "var(--chart-pink)", "var(--chart-lime)"];

const STATUS_COLORS: Record<string, string> = {
  Submit: "var(--chart-slate-soft)",
  "Engineering Review": "var(--chart-blue)",
  "Quality Review": "var(--chart-blue-light)",
  "Regulatory Review": "var(--chart-blue-deep)",
  Analysis: "var(--chart-mint)",
  Approved: "var(--chart-green)",
  Rejected: "var(--chart-rose)",
};

const RISK_COLORS: Record<string, string> = {
  High: "var(--chart-red)",
  Medium: "var(--chart-amber)",
  Low: "var(--chart-green)",
  Pending: "var(--chart-slate-soft)",
};

export default function Dashboard() {
  const navigate = useNavigate();
  const dash = useApi(api.getDashboard);
  const recent = useApi(api.listChangeRequests);

  const d = dash.data;
  const byProductLine = (d?.byProductLine ?? []).map((x, i) => ({ ...x, color: PALETTE[i % PALETTE.length] }));
  const byStatus = (d?.byStatus ?? []).map((x, i) => ({
    ...x,
    color: STATUS_COLORS[x.label] ?? PALETTE[i % PALETTE.length],
  }));
  const riskTotal = (d?.byRisk ?? []).reduce((s, x) => s + x.value, 0) || 1;
  const byRisk = (d?.byRisk ?? []).map((x) => ({ ...x, color: RISK_COLORS[x.label] ?? "var(--chart-slate)" }));

  return (
    <div>
      <PageHeader
        breadcrumb="Overview"
        title="Product Change Dashboard"
        subtitle="Monitor, assess and track the regulatory impact of every proposed product change."
        action={
          <button className="btn btn-primary" onClick={() => navigate("/change-requests/new")}>
            <Plus /> New Change Request
          </button>
        }
      />

      <LoadState loading={dash.loading} error={dash.error} onRetry={dash.reload} skeleton="stats">
        {d && (
          <>
            <div className="stat-grid">
              <div className="stat-card">
                <div className="stat-label">Total Requests</div>
                <div className="stat-value"><CountUp value={d.stats.totalRequests.value} /></div>
                <Trend text={d.stats.totalRequests.delta} />
              </div>
              <div className="stat-card">
                <div className="stat-label">Pending Review</div>
                <div className="stat-value"><CountUp value={d.stats.pendingReview.value} /></div>
                <Trend text={d.stats.pendingReview.sub} goodWhenUp={false} />
              </div>
              <div className="stat-card">
                <div className="stat-label">High-Risk Changes</div>
                <div className="stat-value red"><CountUp value={d.stats.highRisk.value} /></div>
                <Trend text={d.stats.highRisk.sub} goodWhenUp={false} />
              </div>
              <div className="stat-card">
                <div className="stat-label">Regulatory Reviews</div>
                <div className="stat-value"><CountUp value={d.stats.regulatoryReviews.value} /></div>
                <Trend text={d.stats.regulatoryReviews.sub} />
              </div>
              <div className="stat-card">
                <div className="stat-label">Recently Approved</div>
                <div className="stat-value green"><CountUp value={d.stats.recentlyApproved.value} /></div>
                <Trend text={d.stats.recentlyApproved.sub} />
              </div>
            </div>

            <div className="chart-row">
              <div className="card">
                <div className="card-title" style={{ marginBottom: 14 }}>Changes by Product Line</div>
                {byProductLine.length === 0 ? (
                  <NoData />
                ) : (
                  <>
                    <div style={{ display: "flex", justifyContent: "center" }}>
                      <DonutChart data={byProductLine} />
                    </div>
                    <div className="legend">
                      {byProductLine.map((x) => (
                        <div className="legend-item" key={x.label}>
                          <span className="legend-swatch" style={{ background: x.color }} />
                          {x.label} · {x.value}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <div className="card">
                <div className="card-title" style={{ marginBottom: 14 }}>Changes by Status</div>
                {byStatus.length === 0 ? <NoData /> : <StatusBarChart data={byStatus} />}
              </div>

              <div className="card">
                <div className="card-title" style={{ marginBottom: 14 }}>Changes by Regulatory Impact</div>
                {byRisk.length === 0 ? (
                  <NoData />
                ) : (
                  <>
                    <div style={{ display: "flex", justifyContent: "center" }}>
                      <DonutChart data={byRisk} />
                    </div>
                    <div className="legend">
                      {byRisk.map((x) => (
                        <div className="legend-item" key={x.label}>
                          <span className="legend-swatch" style={{ background: x.color }} />
                          <strong>{x.label}</strong>&nbsp;· {Math.round((x.value / riskTotal) * 100)}%
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <div className="card">
                <div className="card-title" style={{ marginBottom: 14 }}>Impact by Health Authority</div>
                {d.byAuthority.length === 0 ? (
                  <NoData />
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Authority</th>
                        <th style={{ color: "var(--red-600)" }}>H</th>
                        <th style={{ color: "var(--amber-600)" }}>M</th>
                        <th style={{ color: "var(--green-600)" }}>L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.byAuthority.map((a) => (
                        <tr key={a.authority} title={a.region}>
                          <td>{a.authority}</td>
                          <td>{a.high}</td>
                          <td>{a.medium}</td>
                          <td>{a.low}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </>
        )}
      </LoadState>

      {/* If the dashboard itself failed, its error already covers the page — don't repeat it here. */}
      {!dash.loading && !dash.error && (
      <div className="card">
        <div className="card-header">
          <div className="card-title">Recent Change Requests</div>
          <span className="btn-ghost" style={{ cursor: "pointer" }} onClick={() => navigate("/change-requests")}>
            View all →
          </span>
        </div>
        <LoadState
          inline
          skeleton="table"
          skeletonRows={5}
          skeletonCols={6}
          loading={recent.loading}
          error={recent.error}
          onRetry={recent.reload}
          empty={recent.data && recent.data.length === 0 ? "No change requests yet" : undefined}
          emptyHint="Submit a product change to see it here with its risk and status."
          emptyIcon={GitPullRequest}
          emptyAction={{ label: "New Change Request", icon: Plus, onClick: () => navigate("/change-requests/new") }}
        >
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Change ID</th>
                  <th>Product</th>
                  <th>Change Type</th>
                  <th>Risk</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(recent.data ?? []).slice(0, 5).map((row) => (
                  <tr
                    key={row.id}
                    className="clickable"
                    onClick={() => navigate(`/change-requests/${encodeURIComponent(row.id)}`)}
                  >
                    <td className="mono">{row.id}</td>
                    <td>{row.product}</td>
                    <td>{row.changeType}</td>
                    <td><RiskPill level={row.risk} /></td>
                    <td><StatusPill status={row.status} /></td>
                    <td>{formatDate(row.submitted)}</td>
                    <td><ChevronRight className="row-chevron" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </LoadState>
      </div>
      )}
    </div>
  );
}

function NoData() {
  return <p style={{ fontSize: 13, color: "var(--ink-500)" }}>No data yet.</p>;
}