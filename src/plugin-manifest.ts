import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { RELAY_VERSION } from "./version.js";

export const PLUGIN_MANIFEST_SCHEMA_VERSION = "1.0" as const;
export const RELAY_PLUGIN_API_VERSION = "1.0" as const;
export const MAX_PLUGIN_PACKAGES_PER_VALIDATION = 64 as const;

export type PluginCapability = "repository.read" | "report.findings";

export interface RelayPluginCheckManifest {
  readonly id: string;
  readonly description: string;
}

export interface RelayPluginManifest {
  readonly schemaVersion: typeof PLUGIN_MANIFEST_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly apiVersion: typeof RELAY_PLUGIN_API_VERSION;
  readonly description: string;
  readonly entrypoint: string;
  readonly capabilities: readonly PluginCapability[];
  readonly checks: readonly RelayPluginCheckManifest[];
  readonly minRelayVersion?: string;
  readonly maxRelayVersion?: string;
  readonly license?: string;
  readonly repository?: string;
  readonly tags?: readonly string[];
}

export interface ValidatedPluginPackage {
  readonly rootDirectory: string;
  readonly manifestPath: string;
  readonly entrypointPath: string;
  readonly manifest: RelayPluginManifest;
}

interface ParsedSemVer {
  major: string;
  minor: string;
  patch: string;
  prerelease: string[] | null;
}

const manifestFileName = "relay-plugin.json";
const maxManifestBytes = 1024 * 1024;
const semVerPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const pluginIdPattern = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const checkIdPattern = /^[a-z][a-z0-9-]*$/;
const entrypointPattern = /^[A-Za-z0-9._/-]+$/;
const supportedCapabilities = new Set<PluginCapability>([
  "repository.read",
  "report.findings"
]);
const allowedManifestProperties = new Set([
  "schemaVersion",
  "id",
  "name",
  "version",
  "apiVersion",
  "description",
  "entrypoint",
  "capabilities",
  "checks",
  "minRelayVersion",
  "maxRelayVersion",
  "license",
  "repository",
  "tags"
]);

function fail(reason: string): never {
  throw new Error("Invalid RELAY plugin manifest: " + reason);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown, maximum: number): value is string {
  return typeof value === "string"
    && value.trim().length > 0
    && value.length <= maximum;
}

function parseSemVer(value: string, field: string): ParsedSemVer {
  const match = semVerPattern.exec(value);
  if (!match) {
    fail(field + " must be a valid SemVer version.");
  }

  return {
    major: match[1] ?? "0",
    minor: match[2] ?? "0",
    patch: match[3] ?? "0",
    prerelease: match[4] === undefined ? null : match[4].split(".")
  };
}

function compareNumericIdentifiers(left: string, right: string): number {
  if (left.length !== right.length) {
    return left.length < right.length ? -1 : 1;
  }
  return left === right ? 0 : left < right ? -1 : 1;
}

function compareSemVer(left: ParsedSemVer, right: ParsedSemVer): number {
  for (const key of ["major", "minor", "patch"] as const) {
    const comparison = compareNumericIdentifiers(left[key], right[key]);
    if (comparison !== 0) return comparison;
  }

  if (left.prerelease === null && right.prerelease === null) return 0;
  if (left.prerelease === null) return 1;
  if (right.prerelease === null) return -1;

  const count = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < count; index += 1) {
    const leftPart = left.prerelease[index];
    const rightPart = right.prerelease[index];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;
    if (leftPart === rightPart) continue;

    const leftNumeric = /^\d+$/.test(leftPart);
    const rightNumeric = /^\d+$/.test(rightPart);
    if (leftNumeric && rightNumeric) {
      return compareNumericIdentifiers(leftPart, rightPart);
    }
    if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1;
    }
    return leftPart < rightPart ? -1 : 1;
  }

  return 0;
}

function validateEntrypoint(value: unknown): string[] {
  if (!isNonEmptyString(value, 256)
    || !entrypointPattern.test(value)
    || isAbsolute(value)
    || value.includes("\\")) {
    fail("entrypoint must be a package-relative POSIX path.");
  }

  const segments = value.split("/");
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
    fail("entrypoint must not contain empty, current-directory, or parent-directory segments.");
  }

  return segments;
}

function validateRepositoryUri(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (!isNonEmptyString(value, 2048)) {
    fail("repository must be a non-empty absolute URI.");
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    fail("repository must be a valid absolute HTTP or HTTPS URI.");
  }
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || !parsed.hostname) {
    fail("repository must be an absolute HTTP or HTTPS URI.");
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    fail("repository URLs must not embed usernames or passwords.");
  }

  return value;
}

export function parsePluginManifest(value: unknown): RelayPluginManifest {
  if (!isRecord(value)) {
    fail("the top-level JSON value must be an object.");
  }

  for (const key of Object.keys(value)) {
    if (!allowedManifestProperties.has(key)) {
      fail("unsupported property: " + key + ".");
    }
  }

  if (value.schemaVersion !== PLUGIN_MANIFEST_SCHEMA_VERSION) {
    fail("schemaVersion must be " + PLUGIN_MANIFEST_SCHEMA_VERSION + ".");
  }
  if (!isNonEmptyString(value.id, 96) || value.id.length < 3 || !pluginIdPattern.test(value.id)) {
    fail("id must be a lowercase stable identifier between 3 and 96 characters.");
  }
  if (!isNonEmptyString(value.name, 80)) {
    fail("name must be a non-empty string of at most 80 characters.");
  }
  if (!isNonEmptyString(value.description, 280)) {
    fail("description must be a non-empty string of at most 280 characters.");
  }
  if (value.apiVersion !== RELAY_PLUGIN_API_VERSION) {
    fail("apiVersion " + String(value.apiVersion) + " is unsupported; expected " + RELAY_PLUGIN_API_VERSION + ".");
  }
  if (typeof value.version !== "string") {
    fail("version must be a valid SemVer version.");
  }
  parseSemVer(value.version, "version");

  const entrypointSegments = validateEntrypoint(value.entrypoint);

  if (!Array.isArray(value.capabilities) || value.capabilities.length === 0 || value.capabilities.length > 2) {
    fail("capabilities must be a non-empty array.");
  }
  const capabilities: PluginCapability[] = [];
  const seenCapabilities = new Set<string>();
  for (const capability of value.capabilities) {
    if (typeof capability !== "string" || !supportedCapabilities.has(capability as PluginCapability)) {
      fail("unsupported capability: " + String(capability) + ".");
    }
    if (seenCapabilities.has(capability)) {
      fail("capabilities must not contain duplicates.");
    }
    seenCapabilities.add(capability);
    capabilities.push(capability as PluginCapability);
  }

  if (!Array.isArray(value.checks) || value.checks.length === 0 || value.checks.length > 256) {
    fail("checks must be a non-empty array.");
  }
  const checks: RelayPluginCheckManifest[] = [];
  const seenChecks = new Set<string>();
  for (const [index, check] of value.checks.entries()) {
    if (!isRecord(check) || Object.keys(check).some((key) => key !== "id" && key !== "description")) {
      fail("check " + (index + 1) + " must contain only id and description.");
    }
    if (!isNonEmptyString(check.id, 64) || check.id.length < 2 || !checkIdPattern.test(check.id)) {
      fail("check " + (index + 1) + " has an invalid id.");
    }
    if (seenChecks.has(check.id)) {
      fail("check IDs must be unique within a plugin.");
    }
    if (!isNonEmptyString(check.description, 280)) {
      fail("check " + (index + 1) + " has an invalid description.");
    }
    seenChecks.add(check.id);
    checks.push({ id: check.id, description: check.description });
  }

  const minRelayVersion = value.minRelayVersion;
  const maxRelayVersion = value.maxRelayVersion;
  let minParsed: ParsedSemVer | undefined;
  let maxParsed: ParsedSemVer | undefined;
  if (minRelayVersion !== undefined) {
    if (typeof minRelayVersion !== "string") fail("minRelayVersion must be a SemVer version.");
    minParsed = parseSemVer(minRelayVersion, "minRelayVersion");
  }
  if (maxRelayVersion !== undefined) {
    if (typeof maxRelayVersion !== "string") fail("maxRelayVersion must be a SemVer version.");
    maxParsed = parseSemVer(maxRelayVersion, "maxRelayVersion");
  }
  if (minParsed && maxParsed && compareSemVer(minParsed, maxParsed) > 0) {
    fail("minRelayVersion must not be greater than maxRelayVersion.");
  }

  const hostVersion = parseSemVer(RELAY_VERSION, "host version");
  if (minParsed && compareSemVer(hostVersion, minParsed) < 0) {
    fail("requires RELAY " + minRelayVersion + " or later; current version is " + RELAY_VERSION + ".");
  }
  if (maxParsed && compareSemVer(hostVersion, maxParsed) > 0) {
    fail("supports RELAY versions up to " + maxRelayVersion + "; current version is " + RELAY_VERSION + ".");
  }

  const license = value.license;
  if (license !== undefined && !isNonEmptyString(license, 64)) {
    fail("license must be a non-empty string of at most 64 characters.");
  }
  const repository = validateRepositoryUri(value.repository);

  let tags: string[] | undefined;
  if (value.tags !== undefined) {
    if (!Array.isArray(value.tags) || value.tags.length > 64) fail("tags must be an array of at most 64 items.");
    const seenTags = new Set<string>();
    tags = [];
    for (const tag of value.tags) {
      if (!isNonEmptyString(tag, 32)) fail("each tag must be a non-empty string of at most 32 characters.");
      if (seenTags.has(tag)) fail("tags must not contain duplicates.");
      seenTags.add(tag);
      tags.push(tag);
    }
  }

  const immutableChecks = Object.freeze(
    checks.map((check) => Object.freeze({ ...check }))
  );
  const immutableTags = tags === undefined ? undefined : Object.freeze([...tags]);

  return Object.freeze({
    schemaVersion: PLUGIN_MANIFEST_SCHEMA_VERSION,
    id: value.id,
    name: value.name,
    version: value.version,
    apiVersion: RELAY_PLUGIN_API_VERSION,
    description: value.description,
    entrypoint: entrypointSegments.join("/"),
    capabilities: Object.freeze([...capabilities]),
    checks: immutableChecks,
    ...(minRelayVersion === undefined ? {} : { minRelayVersion: minRelayVersion as string }),
    ...(maxRelayVersion === undefined ? {} : { maxRelayVersion: maxRelayVersion as string }),
    ...(license === undefined ? {} : { license: license as string }),
    ...(repository === undefined ? {} : { repository }),
    ...(immutableTags === undefined ? {} : { tags: immutableTags })
  });
}

function readRegularFile(path: string, maximumBytes: number): string {
  let descriptor: number | undefined;
  try {
    const initialStats = lstatSync(path);
    if (!initialStats.isFile()) {
      throw new Error("Path is not a regular non-symlink file: " + path);
    }
    descriptor = openSync(
      path,
      constants.O_RDONLY
        | (constants.O_NOFOLLOW ?? 0)
        | (constants.O_NONBLOCK ?? 0)
    );
    const stats = fstatSync(descriptor);
    if (!stats.isFile()
      || stats.dev !== initialStats.dev
      || stats.ino !== initialStats.ino) {
      throw new Error("Path is not the same regular file inspected before opening: " + path);
    }
    if (stats.size > maximumBytes) {
      throw new Error("File exceeds the " + maximumBytes + " byte validation limit: " + path);
    }

    // Bound the actual read too: a concurrent file growth must not bypass the size limit.
    const chunks: Buffer[] = [];
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let totalBytes = 0;
    while (true) {
      const remaining = maximumBytes - totalBytes + 1;
      const bytesRead = readSync(descriptor, buffer, 0, Math.min(buffer.length, remaining), null);
      if (bytesRead === 0) break;
      totalBytes += bytesRead;
      if (totalBytes > maximumBytes) {
        throw new Error("File exceeds the " + maximumBytes + " byte validation limit: " + path);
      }
      chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
    }
    return Buffer.concat(chunks, totalBytes).toString("utf8");
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function resolveRegularEntrypoint(root: string, segments: string[]): string {
  let current = root;
  let inspectedEntrypointStats: ReturnType<typeof lstatSync> | undefined;
  for (const [index, segment] of segments.entries()) {
    current = join(current, segment);
    let stats;
    try {
      stats = lstatSync(current);
    } catch {
      throw new Error("Plugin entrypoint does not exist: " + segments.join("/"));
    }

    const isLast = index === segments.length - 1;
    if (isLast ? !stats.isFile() : !stats.isDirectory()) {
      throw new Error("Plugin entrypoint must use regular files and non-symlink directories: " + segments.join("/"));
    }
    if (isLast) inspectedEntrypointStats = stats;
  }

  const realEntrypoint = realpathSync(current);
  const relativePath = relative(root, realEntrypoint);
  if (relativePath === ".." || relativePath.startsWith(".." + sep) || isAbsolute(relativePath)) {
    throw new Error("Plugin entrypoint resolves outside the plugin package.");
  }

  let descriptor: number | undefined;
  try {
    descriptor = openSync(
      current,
      constants.O_RDONLY
        | (constants.O_NOFOLLOW ?? 0)
        | (constants.O_NONBLOCK ?? 0)
    );
    const openedStats = fstatSync(descriptor);
    if (!openedStats.isFile()
      || inspectedEntrypointStats === undefined
      || openedStats.dev !== inspectedEntrypointStats.dev
      || openedStats.ino !== inspectedEntrypointStats.ino) {
      throw new Error("Plugin entrypoint is not the same regular file inspected before opening: " + segments.join("/"));
    }
  } catch {
    throw new Error("Plugin entrypoint is not a readable regular file: " + segments.join("/"));
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }

  return realEntrypoint;
}

/**
 * Validates a plugin package's manifest and entrypoint path without importing or
 * executing plugin code. Validation is a static preflight, not a sandbox.
 */
export function validatePluginPackage(directory: string): ValidatedPluginPackage {
  let root: string;
  try {
    root = realpathSync(resolve(directory));
  } catch {
    throw new Error("Plugin package directory does not exist: " + directory);
  }
  if (!lstatSync(root).isDirectory()) {
    throw new Error("Plugin package path is not a directory: " + root);
  }

  const manifestPath = join(root, manifestFileName);
  let content: string;
  try {
    content = readRegularFile(manifestPath, maxManifestBytes);
  } catch (error) {
    throw new Error("Unable to read plugin manifest: " + (error instanceof Error ? error.message : "unknown filesystem error"));
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content) as unknown;
  } catch {
    throw new Error("Plugin manifest is not valid JSON.");
  }
  const manifest = parsePluginManifest(parsed);
  const segments = validateEntrypoint(manifest.entrypoint);
  const entrypointPath = resolveRegularEntrypoint(root, segments);

  return {
    rootDirectory: root,
    manifestPath,
    entrypointPath,
    manifest
  };
}


/**
 * Validates a caller-supplied plugin set without discovering or executing packages.
 * Duplicate plugin IDs are rejected; successful results are immutable and sorted by ID.
 */
export function validatePluginPackages(
  directories: readonly string[]
): readonly ValidatedPluginPackage[] {
  if (!Array.isArray(directories)) {
    throw new Error("Plugin package set must be an array of explicit directories.");
  }
  if (directories.length > MAX_PLUGIN_PACKAGES_PER_VALIDATION) {
    throw new Error(
      "A plugin package set may contain at most "
      + MAX_PLUGIN_PACKAGES_PER_VALIDATION
      + " packages."
    );
  }

  const packages = directories.map((directory, index) => {
    if (typeof directory !== "string" || directory.trim().length === 0) {
      throw new Error("Plugin package directory " + (index + 1) + " must be a non-empty path.");
    }
    return validatePluginPackage(directory);
  });

  const seenIds = new Set<string>();
  for (const plugin of packages) {
    if (seenIds.has(plugin.manifest.id)) {
      throw new Error("Duplicate plugin ID in supplied package set: " + plugin.manifest.id + ".");
    }
    seenIds.add(plugin.manifest.id);
  }

  packages.sort((left, right) =>
    left.manifest.id < right.manifest.id ? -1
      : left.manifest.id > right.manifest.id ? 1
        : 0
  );

  return Object.freeze(packages.map((plugin) => Object.freeze(plugin)));
}
