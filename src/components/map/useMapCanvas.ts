'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

export interface CanvasSize {
  width: number;
  height: number;
  dpr: number;
}

/**
 * Keeps a canvas's backing store matched to its CSS size and the device pixel ratio (capped at 2:
 * the map is vector art, sharper than that buys nothing), and reports the size.
 */
export function useCanvasSize(canvasRef: RefObject<HTMLCanvasElement | null>): CanvasSize | null {
  const [size, setSize] = useState<CanvasSize | null>(null);
  const last = useRef<CanvasSize | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return undefined;
    }
    const measure = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const next = { width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)), dpr };
      const previous = last.current;
      if (previous !== null && previous.width === next.width && previous.height === next.height && previous.dpr === next.dpr) {
        return;
      }
      last.current = next;
      canvas.width = Math.round(next.width * dpr);
      canvas.height = Math.round(next.height * dpr);
      setSize(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [canvasRef]);
  return size;
}

/** Calls `tick` about `hz` times a second while mounted (requestAnimationFrame, so never in a hidden tab). */
export function useTicker(tick: () => void, hz: number): void {
  const tickRef = useRef(tick);
  useEffect(() => {
    tickRef.current = tick;
  });
  useEffect(() => {
    let handle = 0;
    let lastMs = -Infinity;
    const interval = 1000 / hz;
    const loop = (nowMs: number) => {
      handle = requestAnimationFrame(loop);
      if (nowMs - lastMs >= interval) {
        lastMs = nowMs;
        tickRef.current();
      }
    };
    handle = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(handle);
  }, [hz]);
}
