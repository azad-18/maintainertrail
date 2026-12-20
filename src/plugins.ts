import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { realpathSync } from "node:fs";
import { RELAY_VERSION } from "./version.js";
import {
  RelayPluginFindingSchema,
  RelayPluginManifestSchema
} from "./plugin-schemas.js";
import type {
  PluginDirectoryEntry,
  PluginDirectoryResult,
  PluginExecutionError,
  PluginFileResult,
  PluginFinding,
  PluginRunReport,
  RelayPlugin,
  RelayPluginContext
} from "./plugin-types.js";

const MAX_PLUGIN_FILE_BYTES = 1024 * 1024;
interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[] | null;
}

function parseVersion(value: string): ParsedVersion {
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value);
  if (!match) throw new Error("Invalid semantic version.");
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : null
  };
}

function compareVersions(left: string, right: string): number {
  const a = parseVersion(left);
  const b = parseVersion(right);
  for (const key of ["major", "minor", "patch"] as const) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  }
  if (a.prerelease === null && b.prerelease === null) return 0;
  if (a.prerelease === null) return 1;
  if (b.prerelease === null) return -1;
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const av = a.prerelease[index];
    const bv = b.prerelease[index];
    if (av === undefined) return -1;
    if (bv === undefined) return 1;
    if (av === bv) continue;
    const an = /^\d+$/.test(av);
    const bn = /^\d+$/.test(bv);
    if (an && bn) return Number(av) < Number(bv) ? -1 : 1;
    if (an !== bn) return an ? -1 : 1;
    return av < bv ? -1 : 1;
  }
  return 0;
}

function assertCompatible(manifest: ReturnType<typeof RelayPluginManifestSchema.parse>): void {
  if (manifest.minRelayVersion && compareVersions(RELAY_VERSION, manifest.minRelayVersion) < 0) {
    throw new Error("Plugin " + manifest.id + " requires a newer RELAY version.");
  }
  if (manifest.maxRelayVersion && compareVersions(RELAY_VERSION, manifest.maxRelayVersion) > 0) {
    throw new Error("Plugin " + manifest.id + " does not support this RELAY version.");
  }
  if (manifest.minRelayVersion && manifest.maxRelayVersion
    && compareVersions(manifest.minRelayVersion, manifest.maxRelayVersion) > 0) {
    throw new Error("Plugin " + manifest.id + " has an invalid RELAY version range.");
  }
}

function safeSegments(path: string | undefined, allowRoot: boolean): string[] | null {
  if (path === undefined || path === "") return allowRoot ? [] : null;
  if (path.length > 1024 || path.includes("\0") || path.includes("\\")
    || path.startsWith("/") || isAbsolute(path) || /^[A-Za-z]:/.test(path)) return null;
  const segments = path.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return null;
  return segments;
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    && typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : undefined;
}

function createContext(target: string): RelayPluginContext {
  const root = realpathSync(resolve(target));
  const rootInfo = lstatSync(root);
  if (!rootInfo.isDirectory()) throw new Error("Plugin target is not a directory.");

  function readFile(path: string): PluginFileResult {
    const segments = safeSegments(path, false);
    if (!segments) return { status: "invalid-path", path };
    let current = root;
    let descriptor: number | undefined;
    try {
      for (let index = 0; index < segments.length; index += 1) {
        current = join(current, segments[index] ?? "");
        const info = lstatSync(current);
        if (info.isSymbolicLink()) return { status: "symlink", path };
        const final = index === segments.length - 1;
        if (!final && !info.isDirectory()) return { status: "not-directory", path };
        if (final && !info.isFile()) return { status: "not-file", path };
        if (final && info.size > MAX_PLUGIN_FILE_BYTES) return { status: "too-large", path };
      }

      descriptor = openSync(current, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const info = fstatSync(descriptor);
      if (!info.isFile()) return { status: "not-file", path };
      if (info.size > MAX_PLUGIN_FILE_BYTES) return { status: "too-large", path };
      return { status: "present", path, content: readFileSync(descriptor, "utf8") };
    } catch (error) {
      return { status: errorCode(error) === "ENOENT" ? "missing" : "unreadable", path };
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
    }
  }

  function listDirectory(path = ""): PluginDirectoryResult {
    const segments = safeSegments(path, true);
    if (!segments) return { status: "invalid-path", path };
    let current = root;
    try {
      for (const segment of segments) {
        const parentInfo = lstatSync(current);
        if (parentInfo.isSymbolicLink()) return { status: "symlink", path };
        if (!parentInfo.isDirectory()) return { status: "not-directory", path };
        current = join(current, segment);
      }
      const info = lstatSync(current);
      if (info.isSymbolicLink()) return { status: "symlink", path };
      if (!info.isDirectory()) return { status: "not-directory", path };
      const entries: PluginDirectoryEntry[] = readdirSync(current, { withFileTypes: true })
        .map((entry) => ({
          name: entry.name,
          type: entry.isSymbolicLink() ? "symlink"
            : entry.isDirectory() ? "directory"
              : entry.isFile() ? "file" : "other"
        }))
        .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      return { status: "present", path, entries };
    } catch (error) {
      return { status: errorCode(error) === "ENOENT" ? "missing" : "unreadable", path };
    }
  }

  return { target: root, readFile, listDirectory };
}

function validatePlugin(plugin: RelayPlugin): ReturnType<typeof RelayPluginManifestSchema.parse> {
  if (!plugin || typeof plugin !== "object") throw new Error("Plugin must be an object.");
  const parsed = RelayPluginManifestSchema.safeParse(plugin.manifest);
  if (!parsed.success) {
    throw new Error("Invalid RELAY plugin manifest.");
  }
  assertCompatible(parsed.data);
  if (safeSegments(parsed.data.entrypoint, false) === null) {
    throw new Error("Invalid RELAY plugin manifest.");
  }

  if (!Array.isArray(plugin.checks)) {
    throw new Error("Plugin checks must be an array.");
  }
  const declared = new Set(parsed.data.checks.map((check) => check.id));
  const actual = new Set<string>();
  for (const check of plugin.checks) {
    if (!check || typeof check.id !== "string" || typeof check.run !== "function"
      || !declared.has(check.id) || actual.has(check.id)) {
      throw new Error("Plugin check implementations must match unique manifest check IDs.");
    }
    actual.add(check.id);
  }
  if (actual.size !== declared.size) {
    throw new Error("Every declared plugin check must have exactly one implementation.");
  }
  return parsed.data;
}

export function runPlugins(target: string, plugins: readonly RelayPlugin[]): PluginRunReport {
  const context = createContext(target);
  const validated = plugins.map((plugin) => ({ plugin, manifest: validatePlugin(plugin) }))
    .sort((a, b) => a.manifest.id < b.manifest.id ? -1 : a.manifest.id > b.manifest.id ? 1 : 0);

  const pluginIds = validated.map((item) => item.manifest.id);
  if (new Set(pluginIds).size !== pluginIds.length) {
    throw new Error("Plugin IDs must be unique in a single run.");
  }

  const findings: PluginFinding[] = [];
  const errors: PluginExecutionError[] = [];
  const findingIds = new Set<string>();

  for (const { plugin, manifest } of validated) {
    const checks = [...plugin.checks].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const check of checks) {
      try {
        const raw = check.run(context);
        if (!Array.isArray(raw) || raw.length > 1000) {
          errors.push({
            pluginId: manifest.id,
            checkId: check.id,
            code: "invalid-output",
            message: "Plugin check returned too many or invalid findings."
          });
          continue;
        }
        const parsed = z.array(RelayPluginFindingSchema).safeParse(raw);
        if (!parsed.success) {
          errors.push({
            pluginId: manifest.id,
            checkId: check.id,
            code: "invalid-output",
            message: "Plugin check returned findings that do not match the RELAY plugin contract."
          });
          continue;
        }

        const localIds = new Set<string>();
        const staged: PluginFinding[] = [];
        let invalid = false;
        for (const finding of parsed.data) {
          if (localIds.has(finding.id)
            || (finding.path !== undefined && safeSegments(finding.path, false) === null)) {
            invalid = true;
            break;
          }
          localIds.add(finding.id);
          const id = "plugin." + manifest.id + "." + check.id + "." + finding.id;
          if (findingIds.has(id)) {
            invalid = true;
            break;
          }
          staged.push({
            id,
            localId: finding.id,
            pluginId: manifest.id,
            checkId: check.id,
            severity: finding.severity,
            title: finding.title,
            evidence: finding.evidence,
            recommendation: finding.recommendation,
            ...(finding.path === undefined ? {} : { path: finding.path })
          });
        }

        if (invalid) {
          errors.push({
            pluginId: manifest.id,
            checkId: check.id,
            code: "invalid-output",
            message: "Plugin check returned duplicate IDs or an unsafe repository path."
          });
          continue;
        }
        for (const finding of staged) {
          findingIds.add(finding.id);
          findings.push(finding);
        }
      } catch {
        errors.push({
          pluginId: manifest.id,
          checkId: check.id,
          code: "execution-failed",
          message: "Plugin check failed; raw exception details were omitted."
        });
      }
    }
  }

  findings.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  errors.sort((a, b) => {
    const pluginOrder = a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0;
    return pluginOrder || (a.checkId < b.checkId ? -1 : a.checkId > b.checkId ? 1 : 0);
  });

  return {
    schemaVersion: "1.0",
    target: context.target,
    plugins: pluginIds,
    findings,
    errors
  };
}
