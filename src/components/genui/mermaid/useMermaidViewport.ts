import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 8;

const ZOOM_STEP = 0.25;
const PAN_STEP = 40;
const FIT_PADDING = 24;
const FIT_MAX_ZOOM = 2;

export interface MermaidSize {
  width: number;
  height: number;
}

interface Viewport {
  zoom: number;
  offset: { x: number; y: number };
}

const INITIAL_VIEWPORT: Viewport = { zoom: 1, offset: { x: 0, y: 0 } };

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export interface MermaidViewportControls {
  zoom: number;
  dragging: boolean;
  contentStyle: CSSProperties;
  stageRef: RefObject<HTMLDivElement | null>;
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  actualSize: () => void;
  handleKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerLeave: () => void;
}

/**
 * Whiteboard-style viewport: drag to pan at any zoom, wheel to zoom toward the
 * pointer, toolbar/keyboard controls, and fit-to-stage reset. The SVG is kept
 * in a fixed coordinate space and transformed with translate + scale.
 */
export function useMermaidViewport(size: MermaidSize | null): MermaidViewportControls {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<Viewport>(INITIAL_VIEWPORT);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const zoomAround = useCallback((factor: number, clientX: number, clientY: number) => {
    setViewport((prev) => {
      const nextZoom = clampZoom(prev.zoom * factor);
      const rect = stageRef.current?.getBoundingClientRect();
      const px = clientX - (rect?.left ?? 0);
      const py = clientY - (rect?.top ?? 0);
      const ratio = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        offset: {
          x: px - (px - prev.offset.x) * ratio,
          y: py - (py - prev.offset.y) * ratio,
        },
      };
    });
  }, []);

  const zoomBy = useCallback((factor: number) => {
    setViewport((prev) => {
      const nextZoom = clampZoom(prev.zoom * factor);
      const rect = stageRef.current?.getBoundingClientRect();
      const cx = (rect?.width ?? 0) / 2;
      const cy = (rect?.height ?? 0) / 2;
      const ratio = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        offset: {
          x: cx - (cx - prev.offset.x) * ratio,
          y: cy - (cy - prev.offset.y) * ratio,
        },
      };
    });
  }, []);

  const zoomIn = useCallback(() => zoomBy(1 + ZOOM_STEP), [zoomBy]);
  const zoomOut = useCallback(() => zoomBy(1 / (1 + ZOOM_STEP)), [zoomBy]);

  const fit = useCallback(() => {
    setViewport(() => {
      const rect = stageRef.current?.getBoundingClientRect();
      const stageWidth = rect?.width ?? 0;
      const stageHeight = rect?.height ?? 0;
      if (!size || stageWidth <= 0 || stageHeight <= 0) return INITIAL_VIEWPORT;
      const zoom = clampZoom(
        Math.min(
          FIT_MAX_ZOOM,
          (stageWidth - FIT_PADDING) / size.width,
          (stageHeight - FIT_PADDING) / size.height,
        ),
      );
      return {
        zoom,
        offset: {
          x: Math.max(0, (stageWidth - size.width * zoom) / 2),
          y: Math.max(0, (stageHeight - size.height * zoom) / 2),
        },
      };
    });
  }, [size]);

  const actualSize = useCallback(() => {
    setViewport(() => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!size) return INITIAL_VIEWPORT;
      return {
        zoom: 1,
        offset: {
          x: Math.max(0, ((rect?.width ?? 0) - size.width) / 2),
          y: Math.max(0, ((rect?.height ?? 0) - size.height) / 2),
        },
      };
    });
  }, [size]);

  // React attaches onWheel passively; preventDefault requires a native
  // non-passive listener so the host page never scrolls while zooming.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAround(Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [zoomAround]);

  const endDrag = useCallback(() => {
    dragRef.current = null;
    setDragging(false);
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: viewport.offset.x,
      originY: viewport.offset.y,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setViewport((prev) => ({
      ...prev,
      offset: {
        x: drag.originX + event.clientX - drag.startX,
        y: drag.originY + event.clientY - drag.startY,
      },
    }));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(drag.pointerId);
    endDrag();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case '+':
      case '=':
        event.preventDefault();
        zoomIn();
        break;
      case '-':
      case '_':
        event.preventDefault();
        zoomOut();
        break;
      case '0':
        event.preventDefault();
        fit();
        break;
      case '1':
        event.preventDefault();
        actualSize();
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        event.preventDefault();
        const step = event.shiftKey ? PAN_STEP * 3 : PAN_STEP;
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
        setViewport((prev) => ({
          ...prev,
          offset: { x: prev.offset.x + dx, y: prev.offset.y + dy },
        }));
        break;
      }
      default:
        break;
    }
  };

  const contentStyle = useMemo<CSSProperties>(
    () => ({
      transform: `translate(${viewport.offset.x}px, ${viewport.offset.y}px) scale(${viewport.zoom})`,
      transformOrigin: '0 0',
      width: size?.width,
      height: size?.height,
    }),
    [viewport, size],
  );

  return {
    zoom: viewport.zoom,
    dragging,
    contentStyle,
    stageRef,
    zoomIn,
    zoomOut,
    fit,
    actualSize,
    handleKeyDown,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerLeave: endDrag,
  };
}

/** Reads the natural diagram size from the SVG viewBox/width/height. */
export function parseSvgSize(markup: string): MermaidSize | null {
  const viewBox = /viewBox\s*=\s*["']([^"']+)["']/i.exec(markup);
  if (viewBox) {
    const parts = viewBox[1]
      .trim()
      .split(/[\s,]+/)
      .map((value) => Number.parseFloat(value));
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] };
    }
  }
  const width = /\bwidth\s*=\s*["']([\d.]+)(?:px)?["']/i.exec(markup);
  const height = /\bheight\s*=\s*["']([\d.]+)(?:px)?["']/i.exec(markup);
  if (width && height) {
    return { width: Number.parseFloat(width[1]), height: Number.parseFloat(height[1]) };
  }
  return null;
}
