import { mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "vite";

// Use the same shell and Vite plugins as the normal build. Bundle the entry
// directly so no generated asset URLs or hashed filenames need rewriting.
const shell = await readFile("index.html", "utf8");
const entry = '<script type="module" src="/src/main.tsx"></script>';
const parts = shell.split(entry);
if (parts.length !== 2 || !parts[0].includes("</head>") || /<(script|link|style|img|iframe)\b/i.test(parts.join(""))) {
  throw new Error("Review the viewer HTML entry before building offline.");
}

const { output } = await build({
  build: {
    write: false,
    copyPublicDir: false,
    cssCodeSplit: false,
    rolldownOptions: { input: "src/main.tsx" }
  }
});
const js = output.find(item => item.type === "chunk" && item.isEntry);
const css = output.find(item => item.type === "asset" && item.fileName.endsWith(".css"));
if (output.length !== 2 || !js || !css || js.imports.length || js.dynamicImports.length) {
  throw new Error("Offline viewer requires one self-contained script and one stylesheet.");
}
const styles = Buffer.from(css.source).toString("utf8");
if (/<\/script|<!--/i.test(js.code) || /<\/style|@import|url\s*\(/i.test(styles)) {
  throw new Error("Viewer assets cannot be safely embedded in offline HTML.");
}

const html = parts[0].replace("</head>", () => `<style>${styles}</style>\n  </head>`)
  + `<script type="module">${js.code}\n</script>` + parts[1];
await mkdir("offline", { recursive: true });
await writeFile("offline/MaintainerTrail.html", html);
console.log("Built offline/MaintainerTrail.html");
