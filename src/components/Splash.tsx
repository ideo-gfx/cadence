"use client";

import { useEffect } from "react";

/**
 * The opening animation of the installed app: the three Rhythm capsules rise in
 * turn, then the name and tagline fade up. It only shows when Cadence runs as an
 * installed app, and once per launch. The inline script in the root layout sets
 * data-splash on <html> before first paint, and globals.css shows this element.
 */
export function Splash() {
  useEffect(() => {
    const html = document.documentElement;
    if (!html.dataset.splash) return;
    const t = window.setTimeout(() => {
      delete html.dataset.splash;
      try {
        sessionStorage.setItem("cadence-splash", "1");
      } catch {}
    }, 2300);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div className="splash" aria-hidden>
      <svg viewBox="-4 15 182 118" className="splash-mark">
        <g className="splash-cap" style={{ animationDelay: "0.15s" }}>
          <rect x="0" y="54" width="36" height="62" rx="18" fill="#B92D63" transform="rotate(-12 18 85)" />
        </g>
        <g className="splash-cap" style={{ animationDelay: "0.35s" }}>
          <rect x="66" y="16" width="48" height="116" rx="24" fill="#C73870" transform="rotate(-12 90 74)" />
        </g>
        <g className="splash-cap" style={{ animationDelay: "0.55s" }}>
          <rect x="132" y="42" width="40" height="84" rx="20" fill="#D44784" transform="rotate(-12 152 84)" />
        </g>
      </svg>
      <p className="splash-name">Cadence</p>
      <p className="splash-tag">The rhythm of work.</p>
    </div>
  );
}
