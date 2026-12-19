"use client";

import { useEffect, useRef, useState } from "react";

const W = 1280;

/**
 * The real screen with a colored heat layer on top: red where people click most,
 * through yellow and green, to blue where little happens. Desktop clicks only.
 */
export function UsageHeatmap({ path, points }: { path: string; points: { x: number; y: number }[] }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scale, setScale] = useState(0.7);
  const height = Math.min(3200, Math.max(900, (points.reduce((m, p) => Math.max(m, p.y), 0) || 0) + 500));

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    // 1) Soft grey blobs, darker where clicks pile up.
    for (const p of points) {
      const x = (p.x / 1000) * W;
      const g = ctx.createRadialGradient(x, p.y, 0, x, p.y, 38);
      g.addColorStop(0, "rgba(0,0,0,0.22)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - 38, p.y - 38, 76, 76);
    }
    // 2) Turn that density into colors.
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    const ramp = (t: number): [number, number, number] => {
      const stops: [number, [number, number, number]][] = [
        [0, [37, 99, 235]],
        [0.35, [34, 197, 94]],
        [0.6, [250, 204, 21]],
        [0.8, [249, 115, 22]],
        [1, [220, 38, 38]],
      ];
      for (let i = 1; i < stops.length; i++) {
        if (t <= stops[i][0]) {
          const [t0, a] = stops[i - 1];
          const [t1, b] = stops[i];
          const k = (t - t0) / (t1 - t0);
          return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
        }
      }
      return stops[4][1];
    };
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255;
      if (a === 0) continue;
      const [r, g, b] = ramp(Math.min(1, a * 1.4));
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = Math.min(235, 60 + a * 400);
    }
    ctx.putImageData(img, 0, 0);
  }, [points, height]);

  return (
    <div ref={box} className="w-full overflow-hidden rounded-xl border border-line-subtle bg-subtle" style={{ height: height * scale }}>
      <div style={{ width: W, height, transform: `scale(${scale})`, transformOrigin: "top left", position: "relative" }}>
        <iframe src={path} title="Screen under the heatmap" width={W} height={height} className="pointer-events-none block border-0 bg-page" />
        <canvas ref={canvas} width={W} height={height} className="pointer-events-none absolute left-0 top-0" />
      </div>
    </div>
  );
}
