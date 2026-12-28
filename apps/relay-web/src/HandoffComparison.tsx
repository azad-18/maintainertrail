import { Icon } from "./Icon";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { compareReports, comparisonMarkdown, countChanges, filterChanges, type SeverityFilter } from "./comparison";
import { compareInventory } from "../../../src/compare-inventory";
import { readRelayFile, type HandoffReportView } from "./report";

type Result = {
  name: string;
  inventory: ReturnType<typeof compareInventory>;
  changes: ReturnType<typeof compareReports>;
};

type ComparisonProps = {
  baseline: HandoffReportView;
  sample?: HandoffReportView;
  fileName: string;
  replace: () => void;
  children: ReactNode;
};

function buildResult(baseline: HandoffReportView, current: HandoffReportView, name: string): Result {
  return {
    changes: compareReports(baseline, current),
    inventory: compareInventory(baseline, current),
    name: name + " · v" + current.schemaVersion
  };
}

export function Comparison({ baseline, fileName, replace, children, sample }: ComparisonProps) {
  const currentButton = useRef<HTMLButtonElement>(null);
  const latestRead = useRef(0);
  const [revision, setRevision] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<Result | undefined>(() =>
    sample ? buildResult(baseline, sample, "after.json") : undefined);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function compare(file: File) {
    const read = ++latestRead.current;
    setError("");
    setLoading(true);
    try {
      const current = await readRelayFile(file);
      if (read !== latestRead.current) return;
      if (current.kind !== "handoff") throw new Error("Choose a handoff report for comparison.");
      setResult(buildResult(baseline, current, file.name));
      setRevision(value => value + 1);
    } catch (reason) {
      if (read !== latestRead.current) return;
      setError(reason instanceof Error ? reason.message : "Could not compare reports.");
    } finally {
      if (read === latestRead.current) setLoading(false);
    }
  }

  return <>
    {sample ? <div className="single flex-wrap">
      <span>Fictional project · Orchard</span>
      <button className="link" autoFocus onClick={replace}>Open my own report</button>
    </div> : <>
    <input ref={picker} type="file" hidden accept="application/json,.json"
      aria-label="Current handoff report" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void compare(file);
      }} />
    <div className="files">
      <button className="slot" onClick={replace} aria-label={"Replace baseline " + fileName}>
        <Icon name="file" /><span><small>Baseline</small>{fileName} · v{baseline.schemaVersion}</span>
        <Icon name="swap" />
      </button>
      <button className={"slot" + (result ? "" : " pending")} ref={currentButton} autoFocus
        aria-label={result ? "Replace current " + result.name : "Choose current report"}
        aria-disabled={loading} onClick={() => { if (!loading) picker.current?.click(); }}>
        <Icon name={result ? "file" : "plus"} />
        <span><small>Current</small>{result?.name ?? "Choose current report"}</span>
        {result && <Icon name="swap" />}
      </button>
    </div>
    </>}
    {loading && <p role="status">Reading current report…</p>}
    {error && <p role="alert">{error} {result && "Showing the previous comparison."}</p>}
    {result ? <>
      <div className="resultHead">
        <h2>Gap changes</h2>
        <button className="primary" onClick={() => downloadSummary(result.changes, Boolean(sample))}>
          <Icon name="download" />Download Markdown
        </button>
      </div>
      <div className="totals" role="status">
        <div><strong>{result.changes.added.length}</strong>New</div>
        <div><strong>{result.changes.noLongerReported.length}</strong>No longer reported</div>
        <div><strong>{result.changes.changed.length}</strong>Changed</div>
      </div>
      <div className="columns">
        <section aria-label="Gap changes"><Changes key={revision} changes={result.changes} /></section>
        <aside>
          <Inventory inventory={result.inventory} />
          <p className="note">Markdown includes all gap changes, even filtered ones. Paths, evidence and inventory are excluded.</p>
          {!sample && <button className="link" onClick={() => {
            latestRead.current++;
            setLoading(false);
            setResult(undefined);
            setError("");
            currentButton.current?.focus();
          }} disabled={loading}>Clear comparison</button>}
        </aside>
      </div>
      <details className="baseline"><summary>Baseline report</summary>{children}</details>
    </> : <>
      <p className="note">Choose a current handoff (v2.0, v2.1 or v2.2, up to 2 MB) to compare with this baseline.</p>
      <h2 className="baselineTitle mb-4">Baseline report</h2>
      {children}
    </>}
    <p className="note">Comparison uses report JSON only. Use the CLI to verify package checksums.</p>
  </>;
}

function Inventory({ inventory: { workflows, transitions } }: Pick<Result, "inventory">) {
  const unchanged = workflows && !workflows.added.length && !workflows.removed.length && !transitions.length;
  return <section aria-label="Operational inventory changes" className="inventory space-y-4">
    <h3 className="text-base font-bold">Operational inventory changes</h3>
    {unchanged && <p>No operational inventory changes.</p>}
    {!workflows && <p className="text-amber-800">Workflow changes unknown. At least one inventory could not be compared.</p>}
    {workflows && (["added", "removed"] as const).map(action => workflows[action].length > 0 &&
      <div key={action}>
        <h4 className="font-semibold">Workflows {action} · {workflows[action].length}</h4>
        <ul>{workflows[action].map(path => <li key={path}><code>{path}</code></li>)}</ul>
      </div>)}
    {transitions.map(({ label, before, after }) =>
      <div key={label} className="grid gap-1">
        <strong>{label}</strong><span>{before} → {after}</span>
      </div>)}
  </section>;
}

function downloadSummary(changes: Result["changes"], sample: boolean) {
  const notice = sample ? "**SAMPLE · Fictional project Orchard**\n\n" : "";
  const blob = new Blob([notice, comparisonMarkdown(changes)], { type: "text/markdown;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = sample ? "relay-sample-comparison.md" : "relay-comparison.md";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Changes({ changes }: Pick<Result, "changes">) {
  const [severity, setSeverity] = useState<SeverityFilter>("all");
  const [query, setQuery] = useState("");
  const total = countChanges(changes);
  const visible = filterChanges(changes, severity, query);
  const shown = countChanges(visible);
  const { added, changed, noLongerReported } = visible;

  if (!total) return <p role="status" className="mt-4 font-semibold">No changes in reported gaps.</p>;
  return <>
    <div className="tools">
      <label><Icon name="search" /><input type="search" aria-label="Search comparison" placeholder="Search gaps"
        value={query} onChange={event => setQuery(event.target.value)} /></label>
      <select aria-label="Filter comparison by severity" value={severity}
        onChange={event => setSeverity(event.target.value as SeverityFilter)}>
        <option value="all">All severities</option>
        <option value="high">High</option>
        <option value="medium">Medium</option>
        <option value="low">Low</option>
      </select>
    </div>
    <div className="filterInfo">
      <p role="status">Showing {shown} of {total} changes
        {shown < total && <span> · {total - shown} filtered out</span>}
      </p>
      <button className="link" onClick={() => { setSeverity("all"); setQuery(""); }}>Reset filters</button>
    </div>
    {!shown && <p className="note">No changes match these filters. Reset filters to see all changes.</p>}
    {([["New", added], ["No longer reported", noLongerReported]] as const).map(([label, gaps]) =>
      gaps.length > 0 && <section key={label}>
        <h3 className="groupTitle">{label} · {gaps.length}</h3>
        {gaps.map(gap => <article key={gap.id} className="gapRow">
          <div><h4>{gap.title}</h4><code>{gap.id}</code></div>
          <span className={"level " + gap.severity}>{gap.severity}</span>
        </article>)}
      </section>)}
    {changed.length > 0 && <h3 className="groupTitle">Changed · {changed.length}</h3>}
    {changed.map(({ before, after, fields }) => <article key={after.id} className="mt-3 rounded-xl border border-slate-200 p-4">
      <code>{after.id}</code> · {before.severity === after.severity ? after.severity : before.severity + " → " + after.severity}
      {fields.map(field => <div key={field} className="mt-3">
        <h4 className="font-semibold capitalize">{field}</h4>
        <div className="mt-1 grid gap-2 whitespace-pre-wrap md:grid-cols-2">
          <p className="rounded-lg bg-slate-50 p-3"><strong>Before</strong><br />{before[field]}</p>
          <p className="rounded-lg bg-emerald-50 p-3"><strong>After</strong><br />{after[field]}</p>
        </div>
      </div>)}
    </article>)}
    <p className="note">Filters match either version. Confirm fixes separately for gaps no longer reported.</p>
  </>;
}
