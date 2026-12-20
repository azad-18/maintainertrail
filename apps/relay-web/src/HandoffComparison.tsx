import { useRef, useState } from "react";
import { compareReports } from "./comparison";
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

function Changes({ changes: { added, changed, noLongerReported } }: Pick<Result, "changes">) {
  if (!added.length && !changed.length && !noLongerReported.length) {
    return <p className="mt-4 font-semibold">No changes in reported gaps.</p>;
  }
  return <>
    <div className="mt-4 grid gap-3 md:grid-cols-2">
      {([["New gaps", added], ["No longer reported", noLongerReported]] as const).map(([label, gaps]) =>
        <div key={label} className="rounded-xl bg-slate-50 p-4">
          <h3 className="font-bold">{label} · {gaps.length}</h3>
          {gaps.map(gap => <p key={gap.id} className="mt-2"><code>{gap.id}</code> · {gap.severity} · {gap.title}</p>)}
        </div>)}
    </div>
    <h3 className="mt-4 font-bold">Changed gaps · {changed.length}</h3>
    {changed.map(({ before, after, fields }) => <article key={after.id} className="mt-3 rounded-xl border border-slate-200 p-4">
      <code>{after.id}</code>
      {fields.map(field => <div key={field} className="mt-3">
        <h4 className="font-semibold capitalize">{field}</h4>
        <div className="mt-1 grid gap-2 whitespace-pre-wrap md:grid-cols-2">
          <p className="rounded-lg bg-slate-50 p-3"><strong>Before</strong><br />{before[field]}</p>
          <p className="rounded-lg bg-blue-50 p-3"><strong>After</strong><br />{after[field]}</p>
        </div>
      </div>)}
    </article>)}
  </>;
}
