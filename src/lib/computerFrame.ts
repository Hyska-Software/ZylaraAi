/**
 * Geometry shared by the live previews and the computer action overlay.
 *
 * Both the local/Docker desktop and the CDP browser render their frame inside
 * a container with `object-fit: contain`. Points emitted by the backend are in
 * frame pixels, so the overlay must apply the same letterbox math as the
 * browser input conversion before drawing anything.
 */

export interface FrameSize {
  width: number;
  height: number;
}

export interface FrameRect {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  scale: number;
}

export interface FramePoint {
  x: number;
  y: number;
}

export function containedFrameRect(
  frame: FrameSize | null | undefined,
  container: FrameSize,
): FrameRect | null {
  if (
    !frame ||
    !Number.isFinite(frame.width) ||
    !Number.isFinite(frame.height) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    !Number.isFinite(container.width) ||
    !Number.isFinite(container.height) ||
    container.width <= 0 ||
    container.height <= 0
  ) {
    return null;
  }
  const scale = Math.min(container.width / frame.width, container.height / frame.height);
  if (!Number.isFinite(scale) || scale <= 0) return null;
  const width = frame.width * scale;
  const height = frame.height * scale;
  return {
    offsetX: (container.width - width) / 2,
    offsetY: (container.height - height) / 2,
    width,
    height,
    scale,
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Maps a point in frame pixels to a point in container pixels, or `null` when
 * the frame/container or the point is not finite. Coordinates are clamped to
 * the frame bounds so a slightly out-of-frame click never draws off the card.
 */
export function pointInFrame(
  point: { x?: number | null; y?: number | null } | null | undefined,
  frame: FrameSize | null | undefined,
  container: FrameSize,
): FramePoint | null {
  if (
    !point ||
    typeof point.x !== 'number' ||
    typeof point.y !== 'number' ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y)
  ) {
    return null;
  }
  const rect = containedFrameRect(frame, container);
  if (!rect || !frame) return null;
  const relativeX = clamp01(point.x / frame.width);
  const relativeY = clamp01(point.y / frame.height);
  return {
    x: rect.offsetX + relativeX * rect.width,
    y: rect.offsetY + relativeY * rect.height,
  };
}

/**
 * Returns the frame-pixel point under a client position, or `null` when the
 * pointer is in the letterbox area. Inverse of `pointInFrame`.
 */
export function framePointFromClient(
  clientX: number,
  clientY: number,
  containerRect: { left: number; top: number; width: number; height: number },
  frame: FrameSize,
  clamp = false,
): FramePoint | null {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
  const rect = containedFrameRect(frame, containerRect);
  if (!rect) return null;
  const localX = clientX - containerRect.left;
  const localY = clientY - containerRect.top;
  const x = (localX - rect.offsetX) / rect.scale;
  const y = (localY - rect.offsetY) / rect.scale;
  if (!clamp && (x < 0 || y < 0 || x >= frame.width || y >= frame.height)) return null;
  return {
    x: Math.min(frame.width - 1, Math.max(0, x)),
    y: Math.min(frame.height - 1, Math.max(0, y)),
  };
}
