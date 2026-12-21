import { Comparison } from "./HandoffComparison";
import { useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";
import { dragLeaveExitedDropZone } from "./drag-state";
import { readRelayFile, type AuditReportView, type HandoffReportView, type RelayDocument, type Severity } from "./report";

type Filter = "all" | Severity;

function Pill({ value }: { value: string }) {
  const color = value === "present" || value === "available" || value === "nodejs"
    ? "bg-emerald-50 text-emerald-700"
    : value === "missing" || value === "unreadable" || value === "not-file" || value === "not-directory"
      ? "bg-amber-50 text-amber-800"
      : "bg-slate-100 text-slate-600";
  return <span className={"rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide " + color}>{value.replaceAll("-", " ")}</span>;
}

function Metric({ label, value, tone }: { label: string; value: number; tone: string }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <p className="text-xs font-semibold text-slate-500">{label}</p>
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
    <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Repository signals</p><h2 className="mt-1 text-xl font-bold text-slate-900">Audit findings <span className="ml-1 rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-500">{findings.length}</span></h2></div>
        <input aria-label="Search findings" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search findings" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 sm:max-w-56" />
      </div>
      <div className="mt-4 flex flex-wrap gap-2" aria-label="Filter findings by severity">
        {(["all", "high", "medium", "low"] as Filter[]).map((value) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={"rounded-lg border px-3 py-2 text-xs font-semibold capitalize " + (filter === value ? "border-blue-200 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-500 hover:bg-slate-50")}>{value === "all" ? "All findings" : value}</button>)}
      </div>
      <div className="mt-4 space-y-3">
        {findings.length === 0 && <p className="rounded-lg bg-slate-50 p-6 text-center text-sm text-slate-500">No findings match this filter.</p>}
        {findings.map((item) => <article key={item.id} className="rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center gap-2"><span className={"h-2 w-2 rounded-full " + (item.severity === "high" ? "bg-rose-500" : item.severity === "medium" ? "bg-amber-500" : "bg-emerald-500")} /><code className="text-xs text-slate-400">{item.id}</code><span className={"ml-auto text-[10px] font-bold uppercase tracking-wider " + (item.severity === "high" ? "text-rose-700" : item.severity === "medium" ? "text-amber-700" : "text-emerald-700")}>{item.severity}</span></div>
          <h3 className="mt-2 font-bold text-slate-800">{item.title}</h3>
          <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-[120px_1fr]"><span className="text-xs font-semibold text-slate-400">Evidence</span><p className="text-sm leading-relaxed text-slate-600">{item.evidence}</p><span className="text-xs font-semibold text-slate-400">Recommended action</span><p className="text-sm leading-relaxed text-blue-900">{item.recommendation}</p></div>
        </article>)}
      </div>
    </section>
  </>;
}

function HandoffView({ report }: { report: HandoffReportView }) {
  const documents = [["README", report.continuity.documents.readme], ["CONTRIBUTING", report.continuity.documents.contributing], ["SECURITY", report.continuity.documents.security], ["CHANGELOG", report.continuity.documents.changelog]] as const;
  return <div className="grid gap-4 md:grid-cols-2">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Project profile</p><h2 className="mt-1 text-xl font-bold text-slate-900">Repository overview</h2>
      <div className="mt-4 flex items-center justify-between border-b border-slate-100 py-3 text-sm"><span className="text-slate-500">Legacy Node.js signal</span><Pill value={report.project.ecosystem} /></div>
      <div className="border-b border-slate-100 py-3">
        <h3 className="mb-2 text-xs font-bold text-slate-600">Detected ecosystems</h3>
        {report.project.ecosystems === undefined
          ? <span className="text-xs text-slate-400">Inventory unavailable for this report.</span>
          : report.project.ecosystems.length > 0
            ? <div className="space-y-2">{report.project.ecosystems.map((ecosystem) => <div key={ecosystem.id} className="rounded-lg bg-slate-50 p-2"><div className="text-xs font-semibold capitalize text-slate-700">{ecosystem.id}</div><p className="mt-1 break-all text-[11px] text-slate-500">{ecosystem.markers.join(", ")}</p></div>)}</div>
            : <span className="text-xs text-slate-400">No supported root markers detected.</span>}
      </div>
      <div className="flex items-center justify-between border-b border-slate-100 py-3 text-sm"><span className="text-slate-500">package.json</span><Pill value={report.project.packageJson} /></div>
      <div className="flex items-center justify-between py-3 text-sm"><span className="text-slate-500">CODEOWNERS</span><Pill value={report.maintainers.codeownersStatus} /></div>
      <p className="break-all text-xs text-slate-400">{report.maintainers.codeownersPath ?? "No supported CODEOWNERS file detected"}</p>
      <h3 className="mb-2 mt-5 text-xs font-bold text-slate-600">Recognized package scripts</h3>
      <div className="flex flex-wrap gap-2">{report.project.scripts.length ? report.project.scripts.map((script) => <code key={script} className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">{script}</code>) : <span className="text-xs text-slate-400">None detected</span>}</div>
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Operational automation</p><h2 className="mt-1 text-xl font-bold text-slate-900">GitHub workflows</h2>
      <div className="mt-4 flex items-center justify-between border-b border-slate-100 pb-3 text-sm"><span className="text-slate-500">Workflow directory</span><Pill value={report.operations.workflowsDirectory} /></div>
      <ul className="mt-4 space-y-3">{report.operations.workflows.length ? report.operations.workflows.map((path) => <li key={path} className="break-all font-mono text-xs text-slate-600">↳ {path}</li>) : <li className="text-sm text-slate-400">No workflow files detected.</li>}</ul>
    </section>

    {report.gaps && report.gapSummary && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Evidence-backed gaps</p><h2 className="mt-1 text-xl font-bold text-slate-900">Continuity actions</h2></div><strong className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">{report.gapSummary.total} total</strong></div>
      <div className="mt-4 grid grid-cols-3 gap-2"><div className="rounded-lg bg-rose-50 p-3"><span className="text-[10px] font-semibold text-rose-700">High</span><strong className="mt-1 block text-xl text-rose-800">{report.gapSummary.high}</strong></div><div className="rounded-lg bg-amber-50 p-3"><span className="text-[10px] font-semibold text-amber-700">Medium</span><strong className="mt-1 block text-xl text-amber-800">{report.gapSummary.medium}</strong></div><div className="rounded-lg bg-emerald-50 p-3"><span className="text-[10px] font-semibold text-emerald-700">Low</span><strong className="mt-1 block text-xl text-emerald-800">{report.gapSummary.low}</strong></div></div>
      <div className="mt-4 space-y-3">{report.gaps.length ? report.gaps.map((gap) => <article key={gap.id} className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap items-center gap-2"><code className="text-xs text-slate-400">{gap.id}</code><span className={"ml-auto text-[10px] font-bold uppercase " + (gap.severity === "high" ? "text-rose-700" : gap.severity === "medium" ? "text-amber-700" : "text-emerald-700")}>{gap.severity}</span></div><h3 className="mt-2 font-bold text-slate-800">{gap.title}</h3><p className="mt-2 text-xs leading-relaxed text-slate-600"><strong>Evidence:</strong> {gap.evidence}</p><p className="mt-2 text-xs leading-relaxed text-blue-900"><strong>Recommendation:</strong> {gap.recommendation}</p></article>) : <p className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">No continuity gaps were detected by the current audit checks.</p>}</div>
    </section>}
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:col-span-2">
      <p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Knowledge continuity</p><h2 className="mt-1 text-xl font-bold text-slate-900">Documentation coverage</h2>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">{documents.map(([name, status]) => <div key={name} className="flex flex-col items-start gap-3 rounded-lg border border-slate-100 p-3"><span className="text-sm font-semibold text-slate-600">{name}</span><Pill value={status} /></div>)}</div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-sm"><span className="text-slate-500">License directory</span><Pill value={report.continuity.licenseDirectory} /></div>
      <p className="mt-2 break-all text-xs text-slate-400">{report.continuity.licensePath ?? "No recognized license file detected"}</p>
    </section>
  </div>;
}

export default function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  const latestRead = useRef(0);
  const [report, setReport] = useState<RelayDocument | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);

  async function openFile(file: File | undefined): Promise<void> {
    if (!file) return;
    const read = ++latestRead.current;
    if (inputRef.current) inputRef.current.value = "";
    setError("");
    try {
      const parsed = await readRelayFile(file);
      if (read !== latestRead.current) return;
      setReport(parsed);
      setFileName(file.name);
    } catch (reason) {
      if (read !== latestRead.current) return;
      setError(reason instanceof Error ? reason.message : "Unable to read this report.");
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragging(false);
    void openFile(event.dataTransfer.files[0]);
  }

  function reset(): void {
    setReport(null);
    setFileName("");
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  return <div className="min-h-screen [overflow-wrap:anywhere] bg-slate-50 text-slate-800">
    <header className="flex min-h-16 items-center justify-between border-b border-slate-800 bg-slate-950 px-4 text-white sm:px-8">
      <a href="./" className="flex items-center gap-3 font-extrabold tracking-widest"><span className="grid h-8 w-8 place-items-center rounded-lg border border-blue-300/40 text-blue-200">R</span>RELAY <span className="hidden border-l border-slate-700 pl-3 text-xs font-medium tracking-normal text-slate-400 sm:inline">Continuity Console</span></a>
      <div className="flex items-center gap-3"><span className="flex items-center gap-2 text-[10px] font-bold tracking-widest text-emerald-300"><span className="h-2 w-2 rounded-full bg-emerald-400" />LOCAL ONLY</span>{report && <button type="button" onClick={reset} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-slate-500">Close report</button>}</div>
    </header>
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-8 sm:py-14">
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="mb-2 text-[10px] font-extrabold tracking-[.2em] text-blue-700">MAINTAINER INTELLIGENCE</p><h1 className="max-w-3xl text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">{report ? "Repository report" : "Understand what keeps a project maintainable."}</h1><p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-500">{report ? "A structured view of the evidence RELAY collected from this repository." : "Review audit findings and handoff readiness without sending repository data to a server."}</p></div>
        <span className="whitespace-nowrap text-xs text-slate-500">● Audit v1.0 · Handoff v2.1</span>
      </div>
      <input ref={inputRef} type="file" accept="application/json,.json" className="hidden" aria-label="Choose a RELAY JSON report" onChange={(event) => void openFile(event.target.files?.[0])} />
      {!report ? <div onDrop={handleDrop} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={(event) => {
          if (dragLeaveExitedDropZone(event.currentTarget, event.relatedTarget)) {
            setDragging(false);
          }
        }} className={"flex min-h-80 flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-12 text-center transition " + (dragging ? "border-blue-500 bg-blue-50" : "border-slate-300 bg-white")}>
        <span className="mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-3xl text-blue-800">↥</span><p className="text-[10px] font-extrabold tracking-[.18em] text-slate-400">LOCAL REPORT VIEWER</p><h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">Bring your repository signals into view.</h2><p className="mt-3 max-w-lg text-sm leading-relaxed text-slate-500">Open a RELAY audit report or maintainer handoff JSON file. For comparison, open the baseline handoff first.</p><button type="button" onClick={() => inputRef.current?.click()} className="mt-6 rounded-lg bg-blue-900 px-5 py-3 text-xs font-bold text-white shadow-sm hover:bg-blue-800">Choose JSON report</button><span className="mt-4 text-[11px] text-slate-400">or drop a .json file here · up to 2 MB</span>
      </div> : <>
        <div className="mb-5 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-blue-50 text-[9px] font-black text-blue-800">JSON</span><div className="min-w-0"><strong className="block break-all text-sm text-slate-800">{fileName}</strong><span className="text-xs text-slate-400">{report.kind === "audit" ? "Audit report" : "Maintainer handoff report"} · schema {report.schemaVersion}</span></div>{report.schemaVersion === "1.0" && <div className="min-w-0 sm:ml-auto sm:max-w-[42%] sm:text-right"><span className="block text-[9px] font-bold tracking-widest text-slate-400">INSPECTED TARGET</span><strong title={report.target} className="block truncate text-xs font-medium text-slate-500">{report.target}</strong></div>}</div>
        {report.kind === "audit" ? <AuditView report={report} /> : <><Comparison baseline={report} /><HandoffView report={report} /></>}
        <p className="mt-4 text-xs leading-relaxed text-slate-500">ⓘ This report can contain absolute local paths. Review them before sharing or publishing.</p>
      </>}
      {error && <div role="alert" className="mt-5 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><strong className="block">Could not open report</strong><span>{error}</span></div>}
    </main>
    <footer className="flex flex-col justify-between gap-2 border-t border-slate-200 bg-white px-4 py-5 text-[10px] text-slate-400 sm:flex-row sm:px-8"><span>RELAY · Open-source Maintainer Continuity Infrastructure</span><span>Parsed locally. No upload, account, or external API.</span></footer>
  </div>;
}
