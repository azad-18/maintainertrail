import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
  assert.deepEqual(requests, [viewer.href]);
} finally {
  await browser.close();
}
