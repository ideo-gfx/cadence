"use client";

import { useEffect } from "react";
import { NEWYEAR_SEEN_COOKIE } from "@/lib/newyear";

const BURSTS: { x: number; y: number; r: number; c: string; d: number }[] = [
  { x: 50, y: 38, r: 17, c: "#e8c872", d: 0.5 },
  { x: 24, y: 30, r: 12, c: "#d44784", d: 0.95 },
  { x: 77, y: 27, r: 13, c: "#8ea5ff", d: 1.25 },
  { x: 36, y: 60, r: 10, c: "#d44784", d: 1.65 },
  { x: 66, y: 56, r: 11, c: "#e8c872", d: 1.9 },
];

/**
 * First visit of the New Year theme: a dark screen with fireworks and "Happy New
 * Year 2027", then it fades to the themed Home. Shown once per browser (cookie).
 * The server renders it only when the cookie is missing, so the page never
 * flashes before it. Skipped for people who prefer reduced motion (globals.css).
 */
export function NewYearIntro({ mode = "on" }: { mode?: "on" | "off" }) {
  useEffect(() => {
    document.cookie = `${NEWYEAR_SEEN_COOKIE}=1; path=/; max-age=1209600; samesite=lax`;
  }, []);
  if (mode === "off")
    return (
      <div className="ny-intro ny-intro-off" aria-hidden>
        <div className="ny-intro-text !animate-none !opacity-100">
          <p className="text-2xl font-semibold text-white">Back to the usual look</p>
          <p className="mt-2 text-sm text-white/60">You can bring the New Year theme back any time.</p>
        </div>
      </div>
    );
  return (
    <div className="ny-intro" aria-hidden>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">
        {BURSTS.map((b, i) => (
          <g key={i}>
            <line className="ny-rocket" x1={b.x} x2={b.x} y1={100} y2={b.y} stroke={b.c} strokeWidth="0.5" strokeLinecap="round" style={{ animationDelay: `${b.d - 0.45}s` }} />
            <g className="ny-burst" style={{ animationDelay: `${b.d}s`, transformOrigin: `${b.x}px ${b.y}px` }} stroke={b.c} strokeWidth="0.5" strokeLinecap="round">
              {Array.from({ length: 18 }).map((_, k) => {
                const a = (k / 18) * Math.PI * 2;
                return <line key={k} x1={b.x + Math.cos(a) * b.r * 0.5} y1={b.y + Math.sin(a) * b.r * 0.5} x2={b.x + Math.cos(a) * b.r} y2={b.y + Math.sin(a) * b.r} />;
              })}
              <circle cx={b.x} cy={b.y} r="0.9" fill={b.c} stroke="none" />
            </g>
          </g>
        ))}
      </svg>
      <div className="ny-intro-text">
        <p className="text-sm font-medium tracking-[0.4em] text-[#e8c872]">HAPPY</p>
        <p className="text-6xl font-bold tracking-tight text-white sm:text-7xl">New Year</p>
        <p className="mt-1 text-5xl font-bold tracking-[0.15em] text-[#e8c872] sm:text-6xl">2027</p>
        <p className="mt-4 text-sm text-white/60">From all of us at Cadence</p>
      </div>
    </div>
  );
}
