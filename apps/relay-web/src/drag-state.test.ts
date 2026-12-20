import { describe, expect, it } from "vitest";
import { dragLeaveExitedDropZone } from "./drag-state";

describe("dragLeaveExitedDropZone", () => {
  it("keeps the drag state when moving between nested drop-zone descendants", () => {
    const child = { nodeType: 1 };
    const container = {
      contains: (target: Node) => target === child
    };

    expect(dragLeaveExitedDropZone(container, child as unknown as EventTarget)).toBe(false);
  });

  it("clears the drag state when leaving the drop zone", () => {
    const child = { nodeType: 1 };
    const outside = { nodeType: 1 };
    const container = {
      contains: (target: Node) => target === child
    };

    expect(dragLeaveExitedDropZone(container, outside as unknown as EventTarget)).toBe(true);
  });

  it("clears the drag state when the browser reports no related target", () => {
    const container = { contains: (_target: Node) => true };
    expect(dragLeaveExitedDropZone(container, null)).toBe(true);
  });

  it("treats non-node related targets as an exit", () => {
    const container = { contains: (_target: Node) => true };
    expect(dragLeaveExitedDropZone(container, {})).toBe(true);
  });
});
