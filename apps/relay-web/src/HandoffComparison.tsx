import { useRef, useState } from "react";
import { compareReports, comparisonMarkdown, countChanges, filterChanges, type SeverityFilter } from "./comparison";
import { readRelayFile, type HandoffReportView } from "./report";

type Result = {
  name: string;
  changes: ReturnType<typeof compareReports>;
};

export function Comparison({ baseline }: { baseline: HandoffReportView }) {
  const picker = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function compare(file: File) {
    setResult(undefined);
    setError("");
    setLoading(true);
    try {
      const current = await readRelayFile(file);
      setResult({
        name: file.name + " · schema " + current.schemaVersion + " · " + current.target,
        changes: compareReports(baseline, current)
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not compare reports.");
    } finally {
      setLoading(false);
    }
  }

  if (baseline.schemaVersion === "1.0") {
    return <p className="mb-5 text-sm">Schema 1.0 has no gaps to compare. Open a 2.0 or 2.1 handoff as the baseline.</p>;
  }
  return <section className="mb-5 rounded-2xl border border-blue-200 bg-white p-5 text-sm [overflow-wrap:anywhere]">
    <h2 className="text-xl font-bold">Compare handoff gaps</h2>
    <p className="mt-2 text-slate-600">Use the report above as your baseline. Choose a current handoff JSON (2.0 or 2.1, up to 2 MB). Files stay local. This compares reports without verifying package checksums.</p>
    <input ref={picker} type="file" className="hidden" accept="application/json,.json"
      aria-label="Current handoff report" onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void compare(file);
      }} />
    <div className="mt-4 flex flex-wrap gap-3">
      <button type="button" disabled={loading} className="rounded-lg bg-blue-900 px-4 py-3 font-semibold text-white"
        onClick={() => picker.current?.click()}>{loading ? "Reading…" : "Choose current report"}</button>
      {result && <button type="button" className="rounded-lg border px-4 py-3" onClick={() => setResult(undefined)}>Clear comparison</button>}
    </div>
    {error && <p role="alert" className="mt-3 text-rose-800">{error}</p>}
    {result && <div className="mt-4">
      <p role="status"><strong>Current</strong> · {result.name}</p>
      <Changes changes={result.changes} />
      <p className="mt-4 text-xs text-slate-600">A gap may disappear because checks changed. Confirm fixes separately. Details below describe the baseline.</p>
    </div>}
  </section>;
}

function downloadSummary(changes: Result["changes"]) {
  const blob = new Blob([comparisonMarkdown(changes)], { type: "text/markdown;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "relay-comparison.md";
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
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <input type="search" aria-label="Search comparison" placeholder="Search comparison"
        className="min-w-0 w-full rounded-lg border border-slate-300 p-3 sm:w-auto sm:flex-1"
        value={query} onChange={event => setQuery(event.target.value)} />
      <select aria-label="Filter comparison by severity" className="rounded-lg border border-slate-300 p-3"
        value={severity} onChange={event => setSeverity(event.target.value as SeverityFilter)}>
        <option value="all">All severities</option>
        <option value="high">High</option>
        <option value="medium">Medium</option>
        <option value="low">Low</option>
      </select>
      <button type="button" className="p-3 font-semibold text-blue-900"
        onClick={() => { setSeverity("all"); setQuery(""); }}>Reset filters</button>
    </div>
    <p className="mt-2 text-xs text-slate-600">Search and severity match either version of a gap.</p>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <p role="status" className="font-semibold">Showing {shown} of {total} changes
        {shown < total && <span> · {total - shown} filtered out</span>}
      </p>
      <button type="button" className="rounded-lg border border-blue-200 px-3 py-3 text-blue-900"
        onClick={() => downloadSummary(changes)}>Download all {total} changes (.md)</button>
    </div>
    {!shown ? <p className="mt-4 rounded-lg bg-amber-50 p-4">No changes match these filters. Reset filters to see all changes.</p> : <>
    <div className="mt-4 grid gap-3 md:grid-cols-2">
      {([["New gaps", added], ["No longer reported", noLongerReported]] as const).map(([label, gaps]) =>
        <div key={label} className="rounded-xl bg-slate-50 p-4">
          <h3 className="font-bold">{label} · {gaps.length}</h3>
          {gaps.map(gap => <p key={gap.id} className="mt-2"><code>{gap.id}</code> · {gap.severity} · {gap.title}</p>)}
        </div>)}
    </div>
    <h3 className="mt-4 font-bold">Changed gaps · {changed.length}</h3>
    {changed.map(({ before, after, fields }) => <article key={after.id} className="mt-3 rounded-xl border border-slate-200 p-4">
      <code>{after.id}</code> · {before.severity === after.severity ? after.severity : before.severity + " → " + after.severity}
      {fields.map(field => <div key={field} className="mt-3">
        <h4 className="font-semibold capitalize">{field}</h4>
        <div className="mt-1 grid gap-2 whitespace-pre-wrap md:grid-cols-2">
          <p className="rounded-lg bg-slate-50 p-3"><strong>Before</strong><br />{before[field]}</p>
          <p className="rounded-lg bg-blue-50 p-3"><strong>After</strong><br />{after[field]}</p>
        </div>
      </div>)}
    </article>)}
    </>}
  </>;
}
