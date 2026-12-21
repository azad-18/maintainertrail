import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const viewer = new URL("./offline/MaintainerTrail.html", import.meta.url);
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }
);

try {
  const page = await browser.newPage({
    offline: true,
    viewport: { width: 360, height: 800 },
    acceptDownloads: true
  });
  const requests = [];
  page.on("request", request => requests.push(request.url()));
  await page.goto(viewer.href);
  const button = name => page.getByRole("button", { name, exact: true });
  await button("Try sample comparison").click();
  const download = button("Download Markdown");
  await download.waitFor();
  const totals = page.getByRole("status").filter({ hasText: "No longer reported" });
  assert.match(await totals.innerText(), /^1\s*New\s*2\s*No longer reported\s*0\s*Changed$/);

  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  assert.equal(file.suggestedFilename(), "relay-sample-comparison.md");
  const markdown = await readFile(await file.path(), "utf8");
  assert.match(markdown, /^\*\*SAMPLE · Fictional project Orchard\*\*/);
  assert.deepEqual(markdown.match(/^## .+$/gm), [
    "## New gaps (1)", "## No longer reported (2)", "## Changed gaps (0)"
  ]);
  assert.deepEqual(markdown.match(/^- .+$/gm), [
    "- `python.tests-not-detected` (low)",
    "- `docs.readme` (high)",
    "- `maintainers.codeowners-missing` (medium)"
  ]);
  await button("Exit sample").click();
  const workspace = await mkdtemp(join(tmpdir(), "relay offline "));
  try {
    await checkPackages(page, workspace);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
  assert.deepEqual(requests, [viewer.href]);
} finally {
  await browser.close();
}

async function checkPackages(page, workspace) {
  const cli = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
  const handoff = (...args) => execFileSync(process.execPath, [cli, "handoff", ...args], {
    cwd: workspace, encoding: "utf8"
  });
  const project = join(workspace, "project");
  await mkdir(project);
  handoff(project, "--output", "before");
  await writeFile(join(project, "README.md"), "# Example\n");
  await writeFile(join(project, "CODEOWNERS"), "* @example\n");
  await writeFile(join(project, "pyproject.toml"), '[project]\nname = "example"\n');
  await mkdir(join(project, "SECURITY.md")); // Missing → non-file changes the same gap.
  handoff(project, "--output", "after");
  handoff("verify", "before");
  handoff("verify", "after");
  const result = JSON.parse(handoff("compare", "before", "after", "--json"));
  assert.deepEqual(result.counts, { added: 1, noLongerReported: 2, changed: 1 });

  const button = name => page.getByRole("button", { name, exact: true });
  async function choose(name, path) {
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), button(name).click()]);
    await picker.setFiles(path);
  }
  await choose("Open JSON report", join(workspace, "before", "handoff.json"));
  await choose("Choose current report", join(workspace, "after", "handoff.json"));
  const download = button("Download Markdown");
  await download.waitFor();
  const totals = page.getByRole("status").filter({ hasText: "No longer reported" });
  assert.match(await totals.innerText(), /^1\s*New\s*2\s*No longer reported\s*1\s*Changed$/);
  const changes = page.getByRole("region", { name: "Gap changes" });
  const rows = changes.getByRole("article");
  const gaps = [...result.added, ...result.noLongerReported, ...result.changed];
  assert.deepEqual(await rows.locator("code").allTextContents(), gaps.map(gap => gap.id));
  const [changed] = result.changed;
  assert.deepEqual(await rows.last().getByRole("heading").allTextContents(), changed.fields);

  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  assert.equal(file.suggestedFilename(), "relay-comparison.md");
  const markdown = await readFile(await file.path(), "utf8");
  assert.ok(!markdown.includes("SAMPLE") && !markdown.includes(project));
  const line = gap => "- `" + gap.id + "` (" + gap.severity + ")";
  assert.deepEqual(markdown.split("\n").filter(line => line.startsWith("## ") || line.startsWith("- ")), [
    "## New gaps (1)", ...result.added.map(line),
    "## No longer reported (2)", ...result.noLongerReported.map(line),
    "## Changed gaps (1)",
    "- `" + changed.id + "` (" + changed.beforeSeverity + " → " + changed.afterSeverity + ") — " + changed.fields.join(", ")
  ]);

  // Project a 1.0 viewer fixture without altering either verified package.
  await button("Close report").click();
  const legacy = JSON.parse(await readFile(join(workspace, "before", "handoff.json"), "utf8"));
  legacy.schemaVersion = "1.0";
  delete legacy.project.ecosystems;
  delete legacy.gaps;
  delete legacy.gapSummary;
  const legacyPath = join(workspace, "legacy.json");
  await writeFile(legacyPath, JSON.stringify(legacy));
  await choose("Open JSON report", legacyPath);
  await page.getByText("Schema 1.0 has no gaps to compare.", { exact: false }).waitFor();
  assert.equal(await button("Choose current report").count(), 0);
  assert.equal(await download.count(), 0);
}
