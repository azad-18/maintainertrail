// Only inventory fields from validated CLI or viewer snapshots are needed.
type Snapshot = {
  operations: { workflowsDirectory: string; workflows: readonly string[] };
  maintainers: { codeownersStatus: string; codeownersPath: string | null };
  continuity: { documents: Record<string, string> };
};

type Transition = { label: string; before: string; after: string };

function workflowFiles({ workflowsDirectory, workflows }: Snapshot["operations"]) {
  // A missing directory is known empty. An unreadable or ambiguous one is not.
  if (workflowsDirectory === "missing" && !workflows.length) return new Set<string>();
  if (workflowsDirectory !== "available" ||
      !workflows.every(path => /^\.github\/workflows\/[^/\\\r\n]+\.ya?ml$/i.test(path))) return null;
  return new Set(workflows);
}

export function ownershipPath({ codeownersStatus, codeownersPath }: Snapshot["maintainers"]) {
  const paths = ["CODEOWNERS", ".github/CODEOWNERS", "docs/CODEOWNERS"];
  return codeownersStatus === "present" && codeownersPath && paths.includes(codeownersPath)
    ? codeownersPath : null;
}

function ownership(maintainers: Snapshot["maintainers"]) {
  if (maintainers.codeownersStatus !== "present") return maintainers.codeownersStatus;
  return "present · " + (ownershipPath(maintainers) ?? "path unavailable");
}

export function compareInventory(baseline: Snapshot, current: Snapshot) {
  const before = workflowFiles(baseline.operations);
  const after = workflowFiles(current.operations);
  const workflows = before && after ? {
    added: [...after].filter(path => !before.has(path)).sort(),
    removed: [...before].filter(path => !after.has(path)).sort()
  } : null;

  const transitions: Transition[] = [];
  function record(label: string, from: string, to: string) {
    if (from !== to) transitions.push({ label, before: from, after: to });
  }
  record("CODEOWNERS", ownership(baseline.maintainers), ownership(current.maintainers));
  for (const key of ["readme", "contributing", "security", "changelog"]) {
    record(key.toUpperCase(), baseline.continuity.documents[key] ?? "unknown", current.continuity.documents[key] ?? "unknown");
  }
  return { workflows, transitions };
}
