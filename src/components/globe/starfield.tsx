"use client";

import { useEffect, useRef } from "react";

/** Canvas starfield behind the Explore globe: dense stars, a few bright ones, gentle twinkle. */
export function Starfield() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let stars: { x: number; y: number; r: number; a: number; tw: number; phase: number }[] = [];
    let raf = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round((width * height) / 900);
      stars = Array.from({ length: count }, (_, i) => {
        const u = Math.sin(i * 12.9898) * 43758.5453;
        const v = Math.sin(i * 78.233) * 12345.6789;
        const bright = i % 17 === 0;
        return {
          x: (u - Math.floor(u)) * width,
          y: (v - Math.floor(v)) * height,
          r: bright ? 1.6 + (i % 3) * 0.4 : 0.6 + (i % 4) * 0.25,
          a: bright ? 0.95 : 0.45 + (i % 5) * 0.1,
          tw: bright ? 1.4 : 0.7,
          phase: (i % 20) * 0.3,
        };
      });
    };

    const draw = (t: number) => {
      const { width, height } = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, width, height);
      const sky = ctx.createRadialGradient(width * 0.5, height * 0.45, 40, width * 0.5, height * 0.5, Math.max(width, height) * 0.7);
      sky.addColorStop(0, "#10182c");
      sky.addColorStop(1, "#070b16");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);
      for (const star of stars) {
        const pulse = reduced ? 1 : 0.72 + 0.28 * Math.sin(t * 0.001 * star.tw + star.phase);
        ctx.beginPath();
        ctx.fillStyle = `rgba(255,255,255,${Math.min(1, star.a * pulse)})`;
        ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
        ctx.fill();
        if (star.r > 1.5) {
          ctx.fillStyle = `rgba(190,210,255,${0.18 * pulse})`;
          ctx.beginPath();
          ctx.arc(star.x, star.y, star.r * 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (!reduced) raf = requestAnimationFrame(draw);
    };

    resize();
    draw(0);
    const onResize = () => {
      resize();
      if (reduced) draw(0);
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full bg-[#070b16]" />;
}
