import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  opendirSync,
  openSync,
  readSync,
  realpathSync
} from "node:fs";
import type { Dirent } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const DEFAULT_MAX_FILE_BYTES = 256 * 1024;
const DEFAULT_MAX_DIRECTORY_ENTRIES = 1000;
const MAXIMUM_FILE_BYTES = 1024 * 1024;
const MAXIMUM_DIRECTORY_ENTRIES = 5000;
const MAXIMUM_PATH_LENGTH = 1024;

export type PluginFileResult =
  | { status: "present"; path: string; content: string }
  | {
      status: "invalid-path" | "missing" | "not-file" | "not-directory"
        | "symlink" | "unreadable" | "too-large";
      path?: string;
    };

export type PluginDirectoryEntryKind = "file" | "directory" | "symlink" | "other";

export interface PluginDirectoryEntry {
  name: string;
  kind: PluginDirectoryEntryKind;
}

export type PluginDirectoryResult =
  | { status: "available"; path: string; entries: PluginDirectoryEntry[] }
  | {
      status: "invalid-path" | "missing" | "not-directory"
        | "symlink" | "unreadable" | "too-many-entries";
      path?: string;
    };

export interface PluginRepositoryContextOptions {
  /** Maximum UTF-8 bytes returned by readFile. Defaults to 256 KiB; hard maximum is 1 MiB. */
  maxFileBytes?: number;
  /** Maximum direct entries returned by listDirectory. Defaults to 1,000; hard maximum is 5,000. */
  maxDirectoryEntries?: number;
}

export interface PluginRepositoryContext {
  /** Absolute, canonical path of the explicitly selected repository. */
  readonly target: string;
  /** Reads one regular repository file. Paths are repository-relative POSIX paths. */
  readFile(path: string): PluginFileResult;
  /** Lists direct entries in stable lexical order. Omit path to list the repository root. */
  listDirectory(path?: string): PluginDirectoryResult;
}

type PathInspection =
  | { status: "available"; absolutePath: string }
  | { status: "missing" | "not-directory" | "symlink" | "unreadable" };

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : undefined;
}

function isInsideRoot(root: string, candidate: string): boolean {
  const pathFromRoot = relative(root, candidate);
  return pathFromRoot === "" || (
    pathFromRoot !== ".."
    && !pathFromRoot.startsWith(".." + sep)
    && !isAbsolute(pathFromRoot)
  );
}

function normalizeRelativePath(path: unknown): string[] | undefined {
  if (typeof path !== "string"
    || path.length === 0
    || path.length > MAXIMUM_PATH_LENGTH
    || path.includes("\0")
    || path.includes("\\")
    || path.startsWith("/")
    || /^[A-Za-z]:/.test(path)) {
    return undefined;
  }

  const segments = path.split("/");
  if (segments.some((segment) =>
    segment.length === 0 || segment === "." || segment === ".."
  )) {
    return undefined;
  }

  return segments;
}

function inspectDirectoryPath(root: string, segments: string[]): PathInspection {
  let current = root;

  for (const segment of segments) {
    current = join(current, segment);

    let stats;
    try {
      stats = lstatSync(current);
    } catch (error) {
      const code = errorCode(error);
      return code === "ENOENT" || code === "ENOTDIR"
        ? { status: "missing" }
        : { status: "unreadable" };
    }

    if (stats.isSymbolicLink()) {
      return { status: "symlink" };
    }
    if (!stats.isDirectory()) {
      return { status: "not-directory" };
    }

    try {
      const realPath = realpathSync(current);
      // A path whose canonical location differs from its lstat path is a link or alias.
      if (!isInsideRoot(root, realPath) || relative(current, realPath) !== "") {
        return { status: "symlink" };
      }
    } catch {
      return { status: "unreadable" };
    }
  }

  return { status: "available", absolutePath: current };
}

type BoundedReadResult =
  | { status: "present"; content: string }
  | { status: "too-large" | "not-file" | "symlink" | "missing" | "unreadable" };

function readBoundedFile(path: string, maximumBytes: number): BoundedReadResult {
  let descriptor: number | undefined;

  try {
    let initialStats;
    try {
      initialStats = lstatSync(path);
    } catch (error) {
      const code = errorCode(error);
      return {
        status: code === "ENOENT" || code === "ENOTDIR" ? "missing" : "unreadable"
      };
    }

    if (initialStats.isSymbolicLink()) return { status: "symlink" };
    if (!initialStats.isFile()) return { status: "not-file" };

    descriptor = openSync(
      path,
      constants.O_RDONLY
        | (constants.O_NOFOLLOW ?? 0)
        | (constants.O_NONBLOCK ?? 0)
    );
    const openedStats = fstatSync(descriptor);
    if (!openedStats.isFile()
      || openedStats.dev !== initialStats.dev
      || openedStats.ino !== initialStats.ino) {
      return { status: "not-file" };
    }
    if (openedStats.size > maximumBytes) return { status: "too-large" };

    // Bound the actual read too: a concurrently growing file cannot bypass the stat limit.
    const chunks: Buffer[] = [];
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let totalBytes = 0;

    while (true) {
      const remaining = maximumBytes - totalBytes + 1;
      const bytesRead = readSync(
        descriptor,
        buffer,
        0,
        Math.min(buffer.length, remaining),
        null
      );
      if (bytesRead === 0) break;

      totalBytes += bytesRead;
      if (totalBytes > maximumBytes) return { status: "too-large" };
      chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
    }

    return {
      status: "present",
      content: Buffer.concat(chunks, totalBytes).toString("utf8")
    };
  } catch (error) {
    const code = errorCode(error);
    if (code === "ELOOP") return { status: "symlink" };
    if (code === "ENOENT" || code === "ENOTDIR") return { status: "missing" };
    return { status: "unreadable" };
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function getEntryKind(entry: Dirent): PluginDirectoryEntryKind {
  if (entry.isSymbolicLink()) return "symlink";
  if (entry.isFile()) return "file";
  if (entry.isDirectory()) return "directory";
  return "other";
}

export function createPluginRepositoryContext(
  directory: string,
  options: PluginRepositoryContextOptions = {}
): PluginRepositoryContext {
  let target: string;
  try {
    target = realpathSync(resolve(directory));
  } catch {
    throw new Error("Plugin repository target does not exist: " + directory);
  }

  if (!lstatSync(target).isDirectory()) {
    throw new Error("Plugin repository target is not a directory: " + target);
  }

  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const maxDirectoryEntries = options.maxDirectoryEntries ?? DEFAULT_MAX_DIRECTORY_ENTRIES;

  if (!Number.isSafeInteger(maxFileBytes)
    || maxFileBytes < 1
    || maxFileBytes > MAXIMUM_FILE_BYTES) {
    throw new Error("maxFileBytes must be an integer from 1 to " + MAXIMUM_FILE_BYTES + ".");
  }

  if (!Number.isSafeInteger(maxDirectoryEntries)
    || maxDirectoryEntries < 1
    || maxDirectoryEntries > MAXIMUM_DIRECTORY_ENTRIES) {
    throw new Error("maxDirectoryEntries must be an integer from 1 to "
      + MAXIMUM_DIRECTORY_ENTRIES + ".");
  }

  return {
    target,

    readFile(path: string): PluginFileResult {
      const segments = normalizeRelativePath(path);
      if (segments === undefined) return { status: "invalid-path" };

      const relativePath = segments.join("/");
      const parent = inspectDirectoryPath(target, segments.slice(0, -1));
      if (parent.status !== "available") {
        return { status: parent.status, path: relativePath };
      }

      const absolutePath = join(parent.absolutePath, segments[segments.length - 1] ?? "");
      try {
        const realPath = realpathSync(absolutePath);
        if (!isInsideRoot(target, realPath) || relative(absolutePath, realPath) !== "") {
          return { status: "symlink", path: relativePath };
        }
      } catch (error) {
        const code = errorCode(error);
        return {
          status: code === "ENOENT" || code === "ENOTDIR" ? "missing" : "unreadable",
          path: relativePath
        };
      }

      const result = readBoundedFile(absolutePath, maxFileBytes);
      return result.status === "present"
        ? { status: "present", path: relativePath, content: result.content }
        : { status: result.status, path: relativePath };
    },

    listDirectory(path?: string): PluginDirectoryResult {
      const segments = path === undefined ? [] : normalizeRelativePath(path);
      if (segments === undefined) return { status: "invalid-path" };

      const relativePath = segments.join("/");
      const inspected = inspectDirectoryPath(target, segments);
      if (inspected.status !== "available") {
        return {
          status: inspected.status,
          ...(path === undefined ? {} : { path: relativePath })
        };
      }

      let directoryHandle: ReturnType<typeof opendirSync> | undefined;
      const entries: PluginDirectoryEntry[] = [];
      try {
        directoryHandle = opendirSync(inspected.absolutePath);
        const openedPath = realpathSync(inspected.absolutePath);
        if (!isInsideRoot(target, openedPath) || relative(inspected.absolutePath, openedPath) !== "") {
          return {
            status: "symlink",
            ...(path === undefined ? {} : { path: relativePath })
          };
        }
        while (true) {
          const entry = directoryHandle.readSync();
          if (entry === null) break;

          if (entries.length >= maxDirectoryEntries) {
            return {
              status: "too-many-entries",
              ...(path === undefined ? {} : { path: relativePath })
            };
          }

          entries.push({ name: entry.name, kind: getEntryKind(entry) });
        }
      } catch {
        return {
          status: "unreadable",
          ...(path === undefined ? {} : { path: relativePath })
        };
      } finally {
        directoryHandle?.closeSync();
      }

      entries.sort((left, right) =>
        left.name < right.name ? -1 : left.name > right.name ? 1 : 0
      );

      return {
        status: "available",
        path: relativePath,
        entries
      };
    }
  };
}
