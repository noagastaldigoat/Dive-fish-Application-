import { createElement, useEffect, useLayoutEffect, useRef } from 'react';
import type { WindGrid } from '../lib/api';
import { toLat, toLon, type Size, type View } from '../lib/mapView';
import { edgeFade, windAt, windColor } from '../lib/wind';

export interface WindLayerProps {
  view: View;
  size: Size;
  coarse: WindGrid | null;
  fine: WindGrid | null;
  /** False while another tab or page is on top. */
  active: boolean;
}

/** The color layer is drawn small and stretched: wind is smooth, and this keeps dragging quick. */
const CELL = 5;
const LIFE_MS = 2600;
/** Strong over the chain, lighter up close so towns, roads and beaches show through. */
const colorOpacity = (k: number) => Math.max(0.5, Math.min(0.78, 0.78 - 0.16 * Math.log10(k / 2)));

interface Streak {
  /** Map units, so streaks stay on the sea while the map moves. */
  x: number;
  y: number;
  e: number;
  n: number;
  mph: number;
  born: number;
}

/**
 * Colors by wind speed with white streaks. Each streak is a straight line that
 * keeps the direction it started with: longer and quicker means stronger wind.
 */
export function WindLayer({ view, size, coarse, fine, active }: WindLayerProps) {
  const colors = useRef<HTMLCanvasElement | null>(null);
  const lines = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ view, size, coarse, fine });
  live.current = { view, size, coarse, fine };

  useLayoutEffect(() => {
    const c = colors.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const [w, h] = [Math.ceil(size.w / CELL), Math.ceil(size.h / CELL)];
    if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
    const img = ctx.createImageData(w, h);
    for (let r = 0; r < h; r++) {
      const lat = toLat(view.y + ((r + 0.5) * CELL - size.h / 2) / view.k);
      for (let q = 0; q < w; q++) {
        const lon = toLon(view.x + ((q + 0.5) * CELL - size.w / 2) / view.k);
        const wind = windAt(coarse, fine, lat, lon);
        if (!wind) continue;
        const [R, G, B] = windColor(wind.mph);
        img.data.set([R, G, B, coarse ? Math.round(255 * edgeFade(coarse, lat, lon)) : 255], (r * w + q) * 4);
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [view, size, coarse, fine]);

  const ready = !!(coarse || fine);
  const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // With reduced motion the streaks don't run, so they are redrawn when the map or the hour changes.
  const redraw = still ? `${view.x},${view.y},${view.k},${coarse?.time}` : '';
  useEffect(() => {
    const c = lines.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || !ready || !active) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let streaks: Streak[] = [];
    let frame = 0;
    let last = performance.now();
    const spawn = (now: number, age: number): Streak | null => {
      const { view: v, size: z, coarse: a, fine: b } = live.current;
      const x = v.x + (Math.random() - 0.5) * (z.w + 60) / v.k;
      const y = v.y + (Math.random() - 0.5) * (z.h + 60) / v.k;
      const wind = windAt(a, b, toLat(y), toLon(x));
      return wind && { x, y, e: wind.e, n: wind.n, mph: wind.mph, born: now - age };
    };
    const draw = (now: number) => {
      const { view: v, size: z } = live.current;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const [w, h] = [Math.round(z.w * dpr), Math.round(z.h * dpr)];
      if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, z.w, z.h);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.5;
      const want = Math.min(420, Math.round((z.w * z.h) / 1500));
      streaks = streaks.filter((s) => {
        const [px, py] = [(s.x - v.x) * v.k + z.w / 2, (s.y - v.y) * v.k + z.h / 2];
        return now - s.born < LIFE_MS && px > -60 && px < z.w + 60 && py > -60 && py < z.h + 60;
      });
      const first = streaks.length === 0;
      for (let i = streaks.length; i < want; i++) {
        // Spread the ages out, so they don't all fade together.
        const s = spawn(now, first || still ? Math.random() * LIFE_MS * 0.8 : 0);
        if (s) streaks.push(s);
      }
      for (const s of streaks) {
        const age = (now - s.born) / LIFE_MS;
        ctx.globalAlpha = still ? 0.85 : Math.min(1, age * 5, (1 - age) * 4) * 0.9;
        if (!still) {
          const go = ((6 + s.mph * 1.9) * dt) / v.k;
          s.x += s.e * go;
          s.y -= s.n * go;
        }
        const len = 3 + Math.min(34, s.mph * 1.15);
        const [px, py] = [(s.x - v.x) * v.k + z.w / 2, (s.y - v.y) * v.k + z.h / 2];
        ctx.beginPath();
        ctx.moveTo(px - s.e * len, py + s.n * len);
        ctx.lineTo(px, py);
        ctx.stroke();
      }
      if (!still) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [ready, active, still, redraw, coarse, fine]);

  const fill = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none' } as const;
  return (
    <>
      {createElement('canvas', { ref: colors, 'aria-hidden': true, style: { ...fill, opacity: colorOpacity(view.k) } })}
      {createElement('canvas', { ref: lines, 'aria-hidden': true, style: fill })}
    </>
  );
}
