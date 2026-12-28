import { sampleFiles } from "./sample";
import { Icon } from "./Icon";
import { Comparison } from "./HandoffComparison";
import { useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";
import { dragLeaveExitedDropZone } from "./drag-state";
import { readRelayFile, type AuditReportView, type HandoffReportView, type ContinuityReportView, type RelayDocument, type Severity } from "./report";

type Filter = "all" | Severity;

function Pill({ value }: { value: string }) {
  const color = value === "present" || value === "available" || value === "nodejs"
    ? "bg-emerald-50 text-emerald-700"
    : value === "missing" || value === "unreadable" || value === "not-file" || value === "not-directory"
      ? "bg-amber-50 text-amber-800"
      : "bg-slate-100 text-slate-600";
  return <span className={"rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wide " + color}>{value.replaceAll("-", " ")}</span>;
}

function Metric({ label, value, tone }: { label: string; value: number; tone: string }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4 ">
    <p className="text-xs font-semibold text-slate-600">{label}</p>
    <strong className={"mt-3 block text-3xl font-bold tracking-tight " + tone}>{value}</strong>
  </div>;
}

function AuditView({ report }: { report: AuditReportView }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const findings = useMemo(() => report.findings.filter((item) => {
    const severityMatches = filter === "all" || item.severity === filter;
    const text = [item.id, item.title, item.evidence, item.recommendation].join(" ").toLowerCase();
    return severityMatches && text.includes(query.toLowerCase());
  }), [report.findings, filter, query]);

  return <>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Metric label="Total findings" value={report.summary.total} tone="text-slate-900" />
      <Metric label="High severity" value={report.summary.high} tone="text-rose-700" />
      <Metric label="Medium severity" value={report.summary.medium} tone="text-amber-700" />
      <Metric label="Low severity" value={report.summary.low} tone="text-emerald-700" />
    </div>
    <section className="mt-5 rounded-lg border border-slate-200 bg-white p-5 ">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div><p className="text-xs font-bold uppercase tracking-[.16em] text-slate-600">Repository signals</p><h2 className="mt-1 text-xl font-bold text-slate-900">Audit findings <span className="ml-1 rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">{findings.length}</span></h2></div>
        <input aria-label="Search findings" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search findings" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 sm:max-w-56" />
      </div>
      <div className="mt-4 flex flex-wrap gap-2" aria-label="Filter findings by severity">
        {(["all", "high", "medium", "low"] as Filter[]).map((value) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={"rounded-lg border px-3 py-2 text-xs font-semibold capitalize " + (filter === value ? "border-blue-200 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{value === "all" ? "All findings" : value}</button>)}
      </div>
      <div className="mt-4 space-y-3">
        {findings.length === 0 && <p className="rounded-lg bg-slate-50 p-6 text-center text-sm text-slate-600">No findings match this filter.</p>}
        {findings.map((item) => <article key={item.id} className="rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center gap-2"><span className={"h-2 w-2 rounded-full " + (item.severity === "high" ? "bg-rose-500" : item.severity === "medium" ? "bg-amber-500" : "bg-emerald-500")} /><code className="text-xs text-slate-600">{item.id}</code><span className={"ml-auto text-xs font-bold uppercase tracking-wider " + (item.severity === "high" ? "text-rose-700" : item.severity === "medium" ? "text-amber-700" : "text-emerald-700")}>{item.severity}</span></div>
          <h3 className="mt-2 font-bold text-slate-800">{item.title}</h3>
          <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-[120px_1fr]"><span className="text-xs font-semibold text-slate-600">Evidence</span><p className="text-sm leading-relaxed text-slate-600">{item.evidence}</p><span className="text-xs font-semibold text-slate-600">Recommended action</span><p className="text-sm leading-relaxed text-emerald-900">{item.recommendation}</p></div>
        </article>)}
      </div>
    </section>
  </>;
}


function ContinuityView({ report }: { report: ContinuityReportView }) {
  return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Metric label="Areas" value={report.areas.length} tone="text-slate-900" />
      <Metric label="Maintainers" value={report.maintainers.length} tone="text-slate-900" />
      <Metric label="Knowledge records" value={report.knowledge.length} tone="text-slate-900" />
      <Metric label="Coverage findings" value={report.summary.total} tone="text-amber-700" />
    </div>
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="font-bold text-slate-900">Responsibility areas</h2>
      <div className="mt-3 space-y-3">{report.areas.length ? report.areas.map(area => <article key={area.id} className="rounded-lg border border-slate-100 p-3">
        <div className="flex flex-wrap justify-between gap-2"><strong>{area.title}</strong><Pill value={area.status} /></div>
        <p className="mt-1 text-sm text-slate-600">{area.description}</p>
        <p className="mt-2 text-xs text-slate-600">Primary: {area.primaryMaintainerId ?? "Not declared"} · Backups: {area.backupMaintainerIds.join(", ") || "None declared"}</p>
        <p className="mt-1 break-all text-xs text-slate-500">Runbooks: {area.runbookPaths.join(", ") || "None declared"}</p>
      </article>) : <p className="text-sm text-slate-600">No responsibility areas declared.</p>}</div>
    </section>
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="font-bold text-slate-900">Operational knowledge</h2>
      <div className="mt-3 space-y-2">{report.knowledge.length ? report.knowledge.map(item => <article key={item.id} className="rounded-lg border border-slate-100 p-3">
        <div className="flex flex-wrap justify-between gap-2"><strong>{item.title}</strong><Pill value={item.withdrawn ? "withdrawn" : item.type} /></div>
        <p className="mt-1 break-all text-xs text-slate-600">{item.paths.join(", ") || "No file references"}</p>
      </article>) : <p className="text-sm text-slate-600">No knowledge records declared.</p>}</div>
    </section>
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="font-bold text-slate-900">Continuity findings</h2>
      <p className="mt-1 text-xs text-slate-500">Manifest: {report.manifestStatus} · As of: {report.asOf ?? "No date-based checks"}</p>
      <div className="mt-3 space-y-3">{report.findings.length ? report.findings.map(item => <article key={item.id} className="rounded-lg border border-slate-100 p-3">
        <div className="flex flex-wrap justify-between gap-2"><code className="break-all text-xs">{item.id}</code><Pill value={item.severity} /></div>
        <strong className="mt-2 block text-sm">{item.title}</strong>
        <p className="mt-2 text-xs text-slate-600">Evidence: {item.evidence}</p>
        <p className="mt-1 text-xs text-slate-700">Recommended action: {item.recommendation}</p>
      </article>) : <p className="text-sm text-slate-600">No continuity gaps detected.</p>}</div>
    </section>
  </div>;
}

function HandoffView({ report }: { report: HandoffReportView }) {
  const documents = [["README", report.continuity.documents.readme], ["CONTRIBUTING", report.continuity.documents.contributing], ["SECURITY", report.continuity.documents.security], ["CHANGELOG", report.continuity.documents.changelog]] as const;
  return <div className="grid gap-4 md:grid-cols-2">
    <section className="rounded-lg border border-slate-200 bg-white p-5 ">
      <p className="text-xs font-bold uppercase tracking-[.16em] text-slate-600">Project profile</p><h2 className="mt-1 text-xl font-bold text-slate-900">Repository overview</h2>
      <div className="mt-4 flex items-center justify-between border-b border-slate-100 py-3 text-sm"><span className="text-slate-600">Legacy Node.js signal</span><Pill value={report.project.ecosystem} /></div>
      <div className="border-b border-slate-100 py-3">
        <h3 className="mb-2 text-xs font-bold text-slate-600">Detected ecosystems</h3>
        {report.project.ecosystems === undefined
          ? <span className="text-xs text-slate-600">Inventory unavailable for this report.</span>
          : report.project.ecosystems.length > 0
            ? <div className="space-y-2">{report.project.ecosystems.map((ecosystem) => <div key={ecosystem.id} className="rounded-lg bg-slate-50 p-2"><div className="text-xs font-semibold capitalize text-slate-700">{ecosystem.id}</div><p className="mt-1 break-all text-xs text-slate-600">{ecosystem.markers.join(", ")}</p></div>)}</div>
            : <span className="text-xs text-slate-600">No supported root markers detected.</span>}
      </div>
      <div className="flex items-center justify-between border-b border-slate-100 py-3 text-sm"><span className="text-slate-600">package.json</span><Pill value={report.project.packageJson} /></div>
      <div className="flex items-center justify-between py-3 text-sm"><span className="text-slate-600">CODEOWNERS</span><Pill value={report.maintainers.codeownersStatus} /></div>
      <p className="break-all text-xs text-slate-600">{report.maintainers.codeownersPath ?? "No supported CODEOWNERS file detected"}</p>
      <h3 className="mb-2 mt-5 text-xs font-bold text-slate-600">Recognized package scripts</h3>
      <div className="flex flex-wrap gap-2">{report.project.scripts.length ? report.project.scripts.map((script) => <code key={script} className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">{script}</code>) : <span className="text-xs text-slate-600">None detected</span>}</div>
    </section>
    <section className="rounded-lg border border-slate-200 bg-white p-5 ">
      <p className="text-xs font-bold uppercase tracking-[.16em] text-slate-600">Operational automation</p><h2 className="mt-1 text-xl font-bold text-slate-900">GitHub workflows</h2>
      <div className="mt-4 flex items-center justify-between border-b border-slate-100 pb-3 text-sm"><span className="text-slate-600">Workflow directory</span><Pill value={report.operations.workflowsDirectory} /></div>
      <ul className="mt-4 space-y-3">{report.operations.workflows.length ? report.operations.workflows.map((path) => <li key={path} className="break-all font-mono text-xs text-slate-600">↳ {path}</li>) : <li className="text-sm text-slate-600">No workflow files detected.</li>}</ul>
    </section>

    {report.gaps && report.gapSummary && <section className="rounded-lg border border-slate-200 bg-white p-5  md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-slate-600">Evidence-backed gaps</p><h2 className="mt-1 text-xl font-bold text-slate-900">Continuity actions</h2></div><strong className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">{report.gapSummary.total} total</strong></div>
      <div className="mt-4 grid grid-cols-3 gap-2"><div className="rounded-lg bg-rose-50 p-3"><span className="text-xs font-semibold text-rose-700">High</span><strong className="mt-1 block text-xl text-rose-800">{report.gapSummary.high}</strong></div><div className="rounded-lg bg-amber-50 p-3"><span className="text-xs font-semibold text-amber-700">Medium</span><strong className="mt-1 block text-xl text-amber-800">{report.gapSummary.medium}</strong></div><div className="rounded-lg bg-emerald-50 p-3"><span className="text-xs font-semibold text-emerald-700">Low</span><strong className="mt-1 block text-xl text-emerald-800">{report.gapSummary.low}</strong></div></div>
      <div className="mt-4 space-y-3">{report.gaps.length ? report.gaps.map((gap) => <article key={gap.id} className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap items-center gap-2"><code className="text-xs text-slate-600">{gap.id}</code><span className={"ml-auto text-xs font-bold uppercase " + (gap.severity === "high" ? "text-rose-700" : gap.severity === "medium" ? "text-amber-700" : "text-emerald-700")}>{gap.severity}</span></div><h3 className="mt-2 font-bold text-slate-800">{gap.title}</h3><p className="mt-2 text-xs leading-relaxed text-slate-600"><strong>Evidence:</strong> {gap.evidence}</p><p className="mt-2 text-xs leading-relaxed text-emerald-900"><strong>Recommendation:</strong> {gap.recommendation}</p></article>) : <p className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">No continuity gaps were detected by the current audit checks.</p>}</div>
    </section>}
    <section className="rounded-lg border border-slate-200 bg-white p-5  md:col-span-2">
      <p className="text-xs font-bold uppercase tracking-[.16em] text-slate-600">Knowledge continuity</p><h2 className="mt-1 text-xl font-bold text-slate-900">Documentation coverage</h2>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">{documents.map(([name, status]) => <div key={name} className="flex flex-col items-start gap-3 rounded-lg border border-slate-100 p-3"><span className="text-sm font-semibold text-slate-600">{name}</span><Pill value={status} /></div>)}</div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-sm"><span className="text-slate-600">License directory</span><Pill value={report.continuity.licenseDirectory} /></div>
      <p className="mt-2 break-all text-xs text-slate-600">{report.continuity.licensePath ?? "No recognized license file detected"}</p>
    </section>
    {report.maintainerContinuity && <div className="md:col-span-2"><ContinuityView report={report.maintainerContinuity} /></div>}
  </div>;
}

export default function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [sample, setSample] = useState<HandoffReportView>();
  const latestRead = useRef(0);
  const [report, setReport] = useState<RelayDocument | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);

  async function openFile(file: File | undefined, sampleCurrent?: File): Promise<void> {
    if (!file) return;
    setLoading(true);
    const read = ++latestRead.current;
    if (inputRef.current) inputRef.current.value = "";
    setError("");
    try {
      const parsed = await readRelayFile(file);
      const current = sampleCurrent && await readRelayFile(sampleCurrent);
      if (current && (current.kind !== "handoff" || parsed.kind !== "handoff")) {
        throw new Error("Sample handoffs unavailable.");
      }
      if (read !== latestRead.current) return;
      setSample(current);
      setRevision(read);
      setReport(parsed);
      setFileName(file.name);
    } catch (reason) {
      if (read !== latestRead.current) return;
      setError(reason instanceof Error ? reason.message : "Unable to read this report.");
    } finally {
      if (read === latestRead.current) setLoading(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragging(false);
    void openFile(event.dataTransfer.files[0]);
  }

  function reset(): void {
    latestRead.current++;
    setLoading(false);
    setSample(undefined);
    setReport(null);
    setFileName("");
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  const choose = () => inputRef.current?.click();
  const comparable = report?.kind === "handoff" && report.schemaVersion !== "1.0";
  return <div className="workspace">
    <header className="mast"><div className="frame">
      <div className="brand">MaintainerTrail</div>
      <span className="privacy">Local only</span>
      {report && <button className="link" onClick={reset}>{sample ? "Exit sample" : "Close report"}</button>}
    </div></header>
    <main className={report ? "frame" : "frame start"}>
      <input ref={inputRef} type="file" accept="application/json,.json" hidden aria-label="Open report JSON"
        onChange={event => void openFile(event.target.files?.[0])} />
      <h1>{!report ? "Open a repository report" : sample ? "Sample comparison" : comparable ? "Handoff review" :
        report.kind === "audit" ? "Audit findings" : report.kind === "continuity" ? "Maintainer continuity" : "Handoff report"}</h1>
      {error && <p role="alert">Could not open report. {error}</p>}
      {loading && <p role="status">Reading report…</p>}
      {!report ? <>
        <p className="intro">Review an audit or compare two handoffs. For a comparison, open the baseline first.</p>
        <div className={"drop" + (dragging ? " active" : "")} onDrop={handleDrop}
          onDragOver={event => { event.preventDefault(); setDragging(true); }}
          onDragLeave={event => {
            if (dragLeaveExitedDropZone(event.currentTarget, event.relatedTarget)) setDragging(false);
          }}>
          <button className="primary" autoFocus={revision > 0} onClick={choose}><Icon name="open" />Open JSON report</button>
          <span>or drop a JSON file here · up to 2 MB</span>
        </div>
        <button className="link block mx-auto mb-3" onClick={() => void openFile(...sampleFiles())}>Try sample comparison</button>
        <p className="privacy"><Icon name="lock" />Files stay in this browser tab. No uploads or saved history.</p>
      </> : <div key={revision}>
        {comparable ? <Comparison baseline={report} sample={sample} fileName={fileName} replace={choose}>
          <HandoffView report={report} />
        </Comparison> : <>
          <div className="single"><Icon name="file" /><strong>{fileName}</strong> · v{report.schemaVersion}
            <button className="link" autoFocus onClick={choose}>Replace</button></div>
          <p className="note">{report.target}</p>
          {report.kind === "audit" ? <AuditView report={report} /> : report.kind === "continuity" ? <ContinuityView report={report} /> : <>
            <p className="note">Schema 1.0 has no gaps to compare. Open a 2.0, 2.1, or 2.2 handoff as the baseline.</p>
            <HandoffView report={report} />
          </>}
        </>}
        <footer>Reports can contain local paths. Review before sharing.</footer>
      </div>}
    </main>
  </div>;
}
