import { useEffect, useId, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpRight, CheckCheck, CircleDot, Hash, Plus, RefreshCw, Sparkles, Trophy, Users } from "lucide-react";
import { STATISTICS_DAYS, STATISTICS_PERIODS, type StatisticsDay, type StatisticsRank, type WorkspaceStatistics } from "../../shared/statistics";
import { canCreateIssues } from "../../shared/access";
import { api, message } from "../lib/api";
import { useGloballyCreatedIssues, useIssueCreation } from "../lib/issue-creation";
import { canCreateInWorkspace, useWorkspace, workspacePath } from "../lib/workspace";
import { Button, ErrorNotice } from "../components/ui/primitives";
import "./statistics.css";

const number = (value: number) => value.toLocaleString();
const dateLabel = (date: string, full = false) => new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
  month: "short", day: "numeric", ...(full ? { year: "numeric" } as const : {}), timeZone: "UTC",
});
type Series = { key: "created" | "closed" | "reopened" | "openTotal" | "closedTotal"; label: string; color: string; dashed?: boolean };
const activitySeries: Series[] = [
  { key: "created", label: "Created", color: "var(--chart-created)" },
  { key: "closed", label: "Closed", color: "var(--chart-closed)", dashed: true },
  { key: "reopened", label: "Reopened", color: "var(--chart-reopened)", dashed: true },
];
const totalsSeries: Series[] = [
  { key: "openTotal", label: "Open", color: "var(--chart-created)" },
  { key: "closedTotal", label: "Closed", color: "var(--chart-closed)", dashed: true },
];

function TrendChart({ daily, series, title, description }: { daily: StatisticsDay[]; series: Series[]; title: string; description: string }) {
  const id = useId();
  const width = 620, height = 220, left = 48, right = 14, top = 16, bottom = 30;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const highest = Math.max(1, ...daily.flatMap(day => series.map(item => day[item.key])));
  const tick = Math.max(1, Math.ceil(highest / 4)), maximum = tick * 4;
  const x = (index: number) => left + (index / Math.max(1, daily.length - 1)) * plotWidth;
  const y = (value: number) => top + plotHeight - (value / maximum) * plotHeight;
  return <section className="statistics-panel statistics-chart" aria-labelledby={`${id}-heading`}>
    <header><h2 id={`${id}-heading`}>{title}</h2><p>{description}</p></header>
    <div className="statistics-legend">{series.map(item => <span key={item.key}><i style={{ background: item.color }} />{item.label}{item.dashed && <span className="statistics-dash">(dashed)</span>}</span>)}</div>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby={`${id}-title ${id}-description`}>
      <title id={`${id}-title`}>{title}</title>
      <desc id={`${id}-description`}>{description} {daily.length} daily points. Exact values are in the expandable data table below.</desc>
      {[0, 1, 2, 3, 4].map(index => <g key={index}>
        <line x1={left} x2={width - right} y1={y(index * tick)} y2={y(index * tick)} className="statistics-gridline" />
        <text x={left - 9} y={y(index * tick) + 4} textAnchor="end">{Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(index * tick)}</text>
      </g>)}
      {series.map(item => <g key={item.key}>
        <polyline points={daily.map((day, index) => `${x(index)},${y(day[item.key])}`).join(" ")} fill="none" stroke={item.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={item.dashed ? "5 5" : undefined} />
        {daily.length <= 7 && daily.map((day, index) => <circle key={day.date} cx={x(index)} cy={y(day[item.key])} r="3" fill={item.color} />)}
      </g>)}
      {[...new Set([0, Math.floor((daily.length - 1) / 2), daily.length - 1])].map(index => daily[index] && <text key={index} x={x(index)} y={height - 5} textAnchor={index === 0 ? "start" : index === daily.length - 1 ? "end" : "middle"}>{dateLabel(daily[index]!.date)}</text>)}
    </svg>
    <details className="statistics-table-details"><summary>View {title.toLowerCase()} data</summary>
      <div className="statistics-table-scroll" role="region" aria-label={`${title} data`} tabIndex={0}>
        <table><caption>{title} · daily counts in UTC</caption><thead><tr><th scope="col">Date (UTC)</th>{series.map(item => <th scope="col" key={item.key}>{item.label}</th>)}</tr></thead>
          <tbody>{daily.map(day => <tr key={day.date}><th scope="row">{day.date}</th>{series.map(item => <td key={item.key}>{number(day[item.key])}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  </section>;
}

function Leaderboard({ title, description, rows, empty, icon, currentUserId, renderName, renderDetail, unit = "issues", tone = "purple" }: {
  title: string; description: string; rows: StatisticsRank[]; empty: string; icon: ReactNode; currentUserId?: string;
  renderName?: (row: StatisticsRank) => ReactNode; renderDetail?: (row: StatisticsRank) => ReactNode;
  unit?: string; tone?: "purple" | "green" | "amber";
}) {
  const id = useId();
  return <section className={`statistics-panel statistics-leaderboard statistics-tone-${tone}`} aria-labelledby={id}>
    <header><span className="statistics-section-icon" aria-hidden="true">{icon}</span><div><h2 id={id}>{title}</h2><p>{description}</p></div></header>
    {rows.length ? <ol>{rows.map(row => {
      const rank = rows.findIndex(other => other.count === row.count) + 1;
      return <li key={row.id} className={row.id === currentUserId ? "is-you" : ""}>
        <span className={`statistics-rank${rank === 1 ? " is-first" : ""}`} aria-label={`Rank ${rank}`}>{rank}</span>
        <div className="statistics-rank-main"><div className="statistics-rank-name">{renderName ? renderName(row) : <span>{row.name}</span>}{row.id === currentUserId && <small className="statistics-you">You</small>}</div>
          {renderDetail && <small className="statistics-rank-detail">{renderDetail(row)}</small>}
          <div className="statistics-rank-track" aria-hidden="true"><span style={{ width: `${row.count / rows[0]!.count * 100}%` }} /></div>
        </div>
        <span className="statistics-rank-count" aria-label={`${number(row.count)} ${unit}`}><strong>{number(row.count)}</strong><small>{unit}</small></span>
      </li>;
    })}</ol> : <p className="statistics-empty-board">{empty}</p>}
  </section>;
}

function StatisticsContent({ data, projectId }: { data: WorkspaceStatistics; projectId: string | null }) {
  const { workspace, user, projects } = useWorkspace();
  const createIssue = useIssueCreation();
  const canCreate = canCreateInWorkspace(workspace) || projects.some(project => !project.archivedAt && canCreateIssues(project.access));
  const { summary, personal, leaderboards } = data;
  const selectedProject = projects.find(project => project.id === projectId);
  const openIssuesPath = selectedProject
    ? workspacePath(workspace!.slug, `/projects/${encodeURIComponent(selectedProject.slug)}?state=open`)
    : workspacePath(workspace!.slug, "/issues?state=open");
  const empty = summary.openNow + summary.closedNow === 0;
  const period = `${dateLabel(data.startDate, true)} – ${dateLabel(data.endDate, true)} · UTC`;
  return <>
    <div className="statistics-period-note"><span>{period}</span><span><span className="statistics-activity-dot" />{number(summary.activeDays)} active {summary.activeDays === 1 ? "day" : "days"} of {data.days}</span></div>
    <div className="statistics-metrics">
      {[
        { label: "Issues created", value: summary.created, note: "Ideas and work made visible", icon: <Plus size={18} />, tone: "purple" },
        { label: "Close actions", value: summary.closed, note: "Closures during this period", icon: <CheckCheck size={18} />, tone: "green" },
        { label: "Open now", value: summary.openNow, note: "Across all time · not just this period", icon: <CircleDot size={18} />, tone: "amber" },
        { label: "Contributors", value: summary.contributors, note: "Created, closed, or reopened issues", icon: <Users size={18} />, tone: "purple" },
      ].map(metric => <section key={metric.label} className={`statistics-metric statistics-tone-${metric.tone}`} aria-label={metric.label}><span className="statistics-metric-label">{metric.label}<span className="statistics-section-icon" aria-hidden="true">{metric.icon}</span></span><strong>{number(metric.value)}</strong><small>{metric.note}</small></section>)}
    </div>
    {empty ? <section className="statistics-welcome"><Sparkles size={24} aria-hidden="true" /><div><h2>Your next idea starts the story</h2><p>No published issues are visible in this selection yet. Capture a task, add a tag, and bring a teammate into the conversation.</p></div>{canCreate && <Button onClick={createIssue}><Plus size={16} />Create an issue</Button>}</section>
      : <section className="statistics-personal" aria-label="Your contribution"><div><Sparkles size={21} aria-hidden="true" /><div><h2>Your contribution</h2><p>Every useful issue and thoughtful collaboration counts.</p></div></div><dl>
        <div><dt>Created</dt><dd>{number(personal.created)}</dd></div><div><dt>Issues closed</dt><dd>{number(personal.closed)}</dd></div><div><dt>Tagged in</dt><dd>{number(personal.tagged)}</dd></div>
      </dl></section>}
    <div className="statistics-charts">
      <TrendChart daily={data.daily} series={activitySeries} title="Daily activity" description="Issues created each day, alongside close and reopen actions." />
      <TrendChart daily={data.daily} series={totalsSeries} title="Open vs. closed over time" description={`End-of-day totals. Right now: ${number(summary.openNow)} open · ${number(summary.closedNow)} closed.`} />
    </div>
    <div className="statistics-section-heading"><div><h2><Trophy size={20} aria-hidden="true" />Celebrate the contributions</h2><p>Top 10 in this period. Different ways to move work forward—not a productivity score.</p></div></div>
    <div className="statistics-people">
      <Leaderboard title="Issue creators" description="Making ideas and work visible" rows={leaderboards.creators} empty="No issues created in this period. Your next idea could start something." icon={<Plus size={19} />} currentUserId={user.id} />
      <Leaderboard title="Issue closers" description="Distinct issues closed by each person" rows={leaderboards.closers} empty="No issues closed in this period. Progress starts with the next small step." icon={<CheckCheck size={19} />} currentUserId={user.id} tone="green" />
      <Leaderboard title="Most tagged teammates" description="Distinct issues created in this period" rows={leaderboards.tagged} empty="No teammates tagged yet. Use @mentions to invite someone into an issue." icon={<Users size={19} />} currentUserId={user.id} tone="amber" />
    </div>
    <div className="statistics-discovery">
      <Leaderboard title="Popular tags" description="Current tags on issues created in this period" rows={leaderboards.tags} empty="No tags yet. Add #tags to issue content to make shared themes easier to find." icon={<Hash size={19} />} renderName={row => <span className="statistics-tag">#{row.name}</span>} />
      <Leaderboard title="Projects with the most todos" description="Right now · open issues in the shared Todo lane" rows={leaderboards.projects} empty="No open todos on active project boards. Add an issue to a project's Todo lane to plan your next step." icon={<CircleDot size={19} />} tone="amber" unit="todos"
        renderName={row => { const project = leaderboards.projects.find(project => project.id === row.id)!; return <Link to={workspacePath(workspace!.slug, `/projects/${encodeURIComponent(project.slug)}/board`)}>{row.name}<ArrowUpRight size={14} aria-hidden="true" /></Link>; }}
        renderDetail={row => `${number(leaderboards.projects.find(project => project.id === row.id)!.openCount)} open issues in total`} />
    </div>
    <section className="statistics-next"><div><h2>Keep the momentum going</h2><p>Capture the next idea, celebrate a finished task, or help a teammate move forward.</p></div><div>{canCreate && <Button onClick={createIssue}><Plus size={16} />Create an issue</Button>}<Link className="btn btn-secondary" to={openIssuesPath}>Explore open issues<ArrowUpRight size={16} aria-hidden="true" /></Link></div></section>
    <details className="statistics-method"><summary>How these numbers work</summary><div>
      <p>Only published issues you can currently read in this workspace are counted. The project filter applies to every chart, summary, and leaderboard using each issue's current project, including its earlier activity before any move. Personal drafts are excluded, even your own. Other teammates may see different totals because of their permissions.</p>
      <p>Dates use UTC. Rolling day ranges and current calendar periods include today so far; last calendar periods cover the entire previous period. Weeks start Monday, quarters start in January, April, July, and October, and half-years start in January and July. Open now and Todo rankings always describe the current snapshot. Created counts use the original creation date, including for issues published from drafts. Archived projects and unlinked issues count toward activity and people; the Todo ranking includes only active shared project boards, never personal boards. A renamed built-in Todo lane still counts; custom lanes do not.</p>
      <p>Close actions count each open-to-closed transition, including Completed, Not planned, and Duplicate. Reopening and closing again adds another action. The closer leaderboard and your contribution count each issue only once per person in this period, credited to the person who actually closed it, not its creator. Tied counts share a rank.</p>
      <p>Tags and tagged teammates use current associations on issues created in this period, not the date a tag or mention was added. Each tag or teammate counts once per issue; mentions in comments count too.</p>
      <p>{data.historyNotice}</p>
    </div></details>
  </>;
}

export function StatisticsPage() {
  const { workspace, projects } = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("days");
  const days = STATISTICS_DAYS.find(value => String(value) === requested) ?? 30;
  const period = STATISTICS_PERIODS.find(option => option.value === searchParams.get("period"))?.value;
  const projectId = searchParams.get("projectId");
  const selectedProject = projects.find(project => project.id === projectId);
  const unavailableProject = projectId !== null && projectId !== "none" && !selectedProject;
  const scopeName = projectId === null ? "All projects" : projectId === "none" ? "No project" : selectedProject?.name ?? "Unavailable project";
  const projectOptions = [...projects].sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const created = useGloballyCreatedIssues();
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string; data?: WorkspaceStatistics; error?: string } | null>(null);
  const requestKey = JSON.stringify([workspace!.id, period ?? days, projectId, revision, created.length]);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams(period ? { period } : { days: String(days) });
    if (projectId !== null) query.set("projectId", projectId);
    void api<WorkspaceStatistics>(`/api/statistics?${query}`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setState({ key: requestKey, data }); })
      .catch(cause => { if (!controller.signal.aborted && cause?.name !== "AbortError") setState({ key: requestKey, error: message(cause) }); });
    return () => controller.abort();
  }, [requestKey, days, period, projectId]);
  const current = state?.key === requestKey ? state : null;
  const loading = !current;
  return <div className="statistics-page">
    <header className="statistics-heading"><div><h1>Workspace statistics</h1><p>Small steps. Shared progress. See what your team is making happen.</p></div>
      <div className="statistics-controls"><label className="statistics-project-filter">Project<select aria-label="Statistics project" value={projectId ?? ""} onChange={event => {
        const next = new URLSearchParams(searchParams);
        if (event.target.value) next.set("projectId", event.target.value); else next.delete("projectId");
        setSearchParams(next, { replace: true });
      }}>
        <option value="">All projects</option><option value="none">No project</option>
        {unavailableProject && <option value={projectId!} disabled>Unavailable project</option>}
        {projectOptions.map(project => <option key={project.id} value={project.id}>{project.name}{project.archivedAt ? " (archived)" : ""}</option>)}
      </select></label><label>Time period<select aria-label="Statistics time period" value={period ?? String(days)} onChange={event => {
        const next = new URLSearchParams(searchParams);
        next.delete("days"); next.delete("period");
        next.set(STATISTICS_DAYS.some(value => String(value) === event.target.value) ? "days" : "period", event.target.value);
        setSearchParams(next, { replace: true });
      }}>
        <optgroup label="Rolling days">{STATISTICS_DAYS.map(value => <option key={value} value={value}>Last {value} days</option>)}</optgroup>
        <optgroup label="Calendar periods (UTC)">{STATISTICS_PERIODS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>
      </select></label><Button variant="secondary" aria-label="Refresh statistics" disabled={loading} onClick={() => setRevision(value => value + 1)}><RefreshCw size={16} aria-hidden="true" />Refresh</Button></div>
    </header>
    <p className="statistics-scope"><strong>{scopeName}</strong> · Based on published issues you can access · Personal drafts excluded</p>
    {loading ? <div className="statistics-loading" role="status"><RefreshCw size={20} className="animate-spin" aria-hidden="true" />Loading workspace statistics…</div>
      : current.error ? <section className="statistics-error"><ErrorNotice error={current.error} />{projectId !== null && <Button variant="secondary" onClick={() => { const next = new URLSearchParams(searchParams); next.delete("projectId"); setSearchParams(next, { replace: true }); }}>Show all projects</Button>}<Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Retry statistics</Button></section>
      : current.data && <StatisticsContent data={current.data} projectId={projectId} />}
  </div>;
}
