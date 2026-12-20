import type { RelayPluginManifest } from "./plugin-schemas.js";

export type PluginFileResult =
  | { status: "present"; path: string; content: string }
  | { status: "missing" | "not-file" | "not-directory" | "symlink" | "unreadable" | "too-large" | "invalid-path"; path: string };

export interface PluginDirectoryEntry {
  name: string;
  type: "file" | "directory" | "symlink" | "other";
}

export type PluginDirectoryResult =
  | { status: "present"; path: string; entries: PluginDirectoryEntry[] }
  | { status: "missing" | "not-directory" | "symlink" | "unreadable" | "invalid-path"; path: string };

export interface RelayPluginContext {
  /** Canonical absolute path of the explicitly selected target repository. */
  target: string;
  /** Read a bounded UTF-8 file through a repository-relative POSIX path. */
  readFile(path: string): PluginFileResult;
  /** List direct entries in a directory. Entries are sorted and symlinks are never followed. */
  listDirectory(path?: string): PluginDirectoryResult;
}

export interface RelayPluginFinding {
  /** Stable local finding ID; the host adds the plugin and check namespace. */
  id: string;
  severity: "low" | "medium" | "high";
  title: string;
  evidence: string;
  recommendation: string;
  path?: string;
}

export interface RelayPluginCheck {
  id: string;
  run(context: RelayPluginContext): readonly RelayPluginFinding[];
}

export interface RelayPlugin {
  manifest: RelayPluginManifest;
  checks: readonly RelayPluginCheck[];
}

export interface PluginFinding extends Omit<RelayPluginFinding, "id"> {
  id: string;
  localId: string;
  pluginId: string;
  checkId: string;
}

export interface PluginExecutionError {
  pluginId: string;
  checkId: string;
  code: "execution-failed" | "invalid-output";
  /** Deliberately generic; raw plugin exceptions may contain secrets or local data. */
  message: string;
}

export interface PluginRunReport {
  schemaVersion: "1.0";
  target: string;
  plugins: string[];
  findings: PluginFinding[];
  errors: PluginExecutionError[];
}
