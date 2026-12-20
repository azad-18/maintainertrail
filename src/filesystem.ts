import {
  accessSync,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  readdirSync
} from "node:fs";
import { join } from "node:path";

export type RootFileInspection =
  | { status: "file" }
  | { status: "missing" }
  | { status: "not-file" }
  | { status: "unreadable"; error: string };

export type RegularFileReadResult =
  | { status: "present"; content: string }
  | { status: "missing" | "not-file" | "unreadable" };

export const MAX_METADATA_FILE_BYTES = 1024 * 1024;
export const MAX_VERIFIED_PACKAGE_ENTRY_BYTES = 50 * 1024 * 1024;

function errorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error
    ? (error as { code?: unknown }).code
    : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown filesystem inspection error.";
}

function statusForFilesystemError(error: unknown): "missing" | "not-file" | "unreadable" {
  const code = errorCode(error);
  if (code === "ENOENT" || code === "ENOTDIR") {
    return "missing";
  }
  if (code === "ELOOP") {
    return "not-file";
  }
  return "unreadable";
}

/** Prevents EACCES from an unsearchable root being misattributed to package.json. */
export function canSearchDirectory(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Inspects root filenames case-insensitively on every platform.
 * Exact canonical casing wins when multiple case variants exist.
 */
export function inspectRootFile(root: string, expectedName: string): RootFileInspection {
  let entries;

  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch (error) {
    const status = statusForFilesystemError(error);
    return status === "missing"
      ? { status }
      : { status: "unreadable", error: errorMessage(error) };
  }

  const matches = entries
    .filter((entry) => entry.name.toLowerCase() === expectedName.toLowerCase())
    .sort((left, right) => {
      const leftIsCanonical = left.name === expectedName;
      const rightIsCanonical = right.name === expectedName;
      if (leftIsCanonical !== rightIsCanonical) {
        return leftIsCanonical ? -1 : 1;
      }
      return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
    });

  const match = matches[0];
  if (match === undefined) {
    return { status: "missing" };
  }

  try {
    return lstatSync(join(root, match.name)).isFile()
      ? { status: "file" }
      : { status: "not-file" };
  } catch (error) {
    const status = statusForFilesystemError(error);
    return status === "missing"
      ? { status }
      : { status: "unreadable", error: errorMessage(error) };
  }
}

/** Result of reading a regular file without following a substituted symlink. */
export type RegularFileBufferReadResult =
  | { status: "present"; content: Buffer }
  | { status: "missing" | "not-file" | "unreadable" | "too-large" };

/**
 * Reads bytes from the same regular file inspected before opening it.
 * O_NOFOLLOW blocks symlink substitution where supported; O_NONBLOCK prevents
 * a raced FIFO from stalling the process; device/inode comparison detects a
 * path replacement before any bytes are read.
 */
export function readRegularFileNoFollowBuffer(
  path: string,
  maximumBytes = MAX_VERIFIED_PACKAGE_ENTRY_BYTES
): RegularFileBufferReadResult {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) {
    return { status: "unreadable" };
  }

  let initialStat;

  try {
    initialStat = lstatSync(path);
  } catch (error) {
    return { status: statusForFilesystemError(error) };
  }

  if (!initialStat.isFile()) {
    return { status: "not-file" };
  }

  let descriptor: number | undefined;

  try {
    const flags = constants.O_RDONLY
      | (constants.O_NOFOLLOW ?? 0)
      | (constants.O_NONBLOCK ?? 0);
    descriptor = openSync(path, flags);

    const openedStat = fstatSync(descriptor);
    if (!openedStat.isFile()
      || openedStat.dev !== initialStat.dev
      || openedStat.ino !== initialStat.ino) {
      return { status: "not-file" };
    }
    if (openedStat.size > maximumBytes) {
      return { status: "too-large" };
    }

    // Bound the actual read as well: a file that grows after fstat cannot bypass the limit.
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
      if (totalBytes > maximumBytes) {
        return { status: "too-large" };
      }
      chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
    }

    return {
      status: "present",
      content: Buffer.concat(chunks, totalBytes)
    };
  } catch (error) {
    return { status: statusForFilesystemError(error) };
  } finally {
    if (descriptor !== undefined) {
      closeSync(descriptor);
    }
  }
}

/** UTF-8 convenience wrapper for metadata files such as package.json. */
export function readRegularFileNoFollow(
  path: string,
  maximumBytes = MAX_METADATA_FILE_BYTES
): RegularFileReadResult {
  const result = readRegularFileNoFollowBuffer(path, maximumBytes);
  if (result.status === "present") {
    return { status: "present", content: result.content.toString("utf8") };
  }
  if (result.status === "too-large") {
    return { status: "unreadable" };
  }
  return { status: result.status };
}
