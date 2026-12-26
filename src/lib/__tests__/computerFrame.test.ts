import { describe, expect, it } from 'vitest';

import {
  containedFrameRect,
  framePointFromClient,
  pointInFrame,
} from '@/lib/computerFrame';

describe('computerFrame geometry', () => {
  it('computes letterboxing for a wide frame inside a narrower container', () => {
    const rect = containedFrameRect({ width: 1600, height: 900 }, { width: 800, height: 600 });
    expect(rect).toEqual({ offsetX: 0, offsetY: 75, width: 800, height: 450, scale: 0.5 });
  });

  it('computes pillarboxing for a narrow frame inside a wider container', () => {
    const rect = containedFrameRect({ width: 900, height: 1600 }, { width: 800, height: 600 });
    expect(rect).not.toBeNull();
    expect(rect?.scale).toBeCloseTo(0.375);
    expect(rect?.width).toBeCloseTo(337.5);
    expect(rect?.offsetX).toBeCloseTo(231.25);
    expect(rect?.offsetY).toBe(0);
  });

  it('rejects invalid frames and containers', () => {
    expect(containedFrameRect({ width: 0, height: 900 }, { width: 800, height: 600 })).toBeNull();
    expect(containedFrameRect({ width: 1600, height: 900 }, { width: 0, height: 600 })).toBeNull();
    expect(containedFrameRect(null, { width: 800, height: 600 })).toBeNull();
  });

  it('maps frame points into the contained rect and clamps out-of-frame points', () => {
    const frame = { width: 1600, height: 900 };
    const container = { width: 800, height: 600 };
    expect(pointInFrame({ x: 800, y: 450 }, frame, container)).toEqual({ x: 400, y: 300 });
    expect(pointInFrame({ x: 1600, y: 0 }, frame, container)).toEqual({ x: 800, y: 75 });
    expect(pointInFrame({ x: -50, y: 950 }, frame, container)).toEqual({ x: 0, y: 525 });
    expect(pointInFrame({ x: null, y: 10 }, frame, container)).toBeNull();
    expect(pointInFrame({ x: 10, y: 10 }, null, container)).toBeNull();
  });

  it('converts client positions back to frame pixels and rejects the letterbox area', () => {
    const containerRect = { left: 100, top: 50, width: 800, height: 600 };
    const frame = { width: 1600, height: 900 };
    // Container y=50..125 is the top letterbox band (75px tall).
    expect(framePointFromClient(100, 60, containerRect, frame)).toBeNull();
    expect(framePointFromClient(100, 125, containerRect, frame)).toEqual({ x: 0, y: 0 });
    expect(framePointFromClient(500, 275, containerRect, frame)).toEqual({ x: 800, y: 300 });
    expect(framePointFromClient(900, 575, containerRect, frame)).toBeNull();
    expect(framePointFromClient(900, 575, containerRect, frame, true)).toEqual({
      x: 1599,
      y: 899,
    });
    expect(framePointFromClient(Number.NaN, 275, containerRect, frame)).toBeNull();
  });
});
