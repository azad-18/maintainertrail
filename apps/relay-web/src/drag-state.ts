export interface DropZoneContainsTarget {
  contains(target: Node): boolean;
}

/**
 * Returns true only when a dragleave event moves outside the drop zone.
 * Dragging between nested descendants should not clear the active drag state.
 */
export function dragLeaveExitedDropZone(
  currentTarget: DropZoneContainsTarget,
  relatedTarget: EventTarget | null
): boolean {
  if (relatedTarget === null
    || typeof relatedTarget !== "object"
    || !("nodeType" in relatedTarget)) {
    return true;
  }

  return !currentTarget.contains(relatedTarget as Node);
}
