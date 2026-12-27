"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { LngLat } from "@/types/domain";

type Ring = [number, number][];
interface CountryFeature {
  properties: { code: string; name: string };
  geometry: { type: "Polygon"; coordinates: Ring[] } | { type: "MultiPolygon"; coordinates: Ring[][] };
}

export interface SketchPoint {
  slug: string;
  name: string;
  coordinates: LngLat;
  /** Overnight bases are numbered in visiting order; sights are small dots; gateways are open rings. */
  role: "base" | "sight" | "gateway";
  order?: number;
  nights?: number;
}

const W = 720;
const H = 400;
const PAD = 56;

async function fetchCountries(): Promise<CountryFeature[]> {
  const res = await fetch("/data/world-countries.geojson");
  if (!res.ok) throw new Error(`Couldn't load country outlines (${res.status})`);
  return ((await res.json()) as { features: CountryFeature[] }).features;
}

/**
 * A printable sketch map of the trip: country outlines around the route, the overnight bases in order,
 * and the path between them. Equirectangular, scaled to the trip's extent; not a navigational map.
 */
export function RouteSketch({ points, path, countryCodes }: { points: SketchPoint[]; path: LngLat[]; countryCodes: string[] }) {
  const { data: countries } = useQuery({ queryKey: ["world-countries"], queryFn: fetchCountries, staleTime: Infinity });

  const view = useMemo(() => {
    const all = [...points.map((p) => p.coordinates), ...path];
    if (!all.length) return null;
    let minLng = Math.min(...all.map((c) => c.lng));
    let maxLng = Math.max(...all.map((c) => c.lng));
    let minLat = Math.min(...all.map((c) => c.lat));
    let maxLat = Math.max(...all.map((c) => c.lat));
    // Keep a minimum extent so a city break still shows its surroundings.
    const grow = (lo: number, hi: number, min: number) => {
      const span = Math.max(hi - lo, min);
      const mid = (lo + hi) / 2;
      return [mid - span / 2, mid + span / 2] as const;
    };
    [minLng, maxLng] = grow(minLng, maxLng, 1.2);
    [minLat, maxLat] = grow(minLat, maxLat, 1);
    const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const scale = Math.min((W - PAD * 2) / ((maxLng - minLng) * k), (H - PAD * 2) / (maxLat - minLat));
    const cx = (minLng + maxLng) / 2;
    const cy = (minLat + maxLat) / 2;
    const project = ([lng, lat]: [number, number]): [number, number] => [W / 2 + (lng - cx) * k * scale, H / 2 - (lat - cy) * scale];
    const bounds = { minLng: cx - W / 2 / (k * scale), maxLng: cx + W / 2 / (k * scale), minLat: cy - H / 2 / scale, maxLat: cy + H / 2 / scale };
    return { project, bounds };
  }, [points, path]);

  const outlines = useMemo(() => {
    if (!countries || !view) return [];
    const { bounds, project } = view;
    const visible = (ring: Ring) =>
      ring.some(([lng, lat]) => lng >= bounds.minLng - 3 && lng <= bounds.maxLng + 3 && lat >= bounds.minLat - 3 && lat <= bounds.maxLat + 3);
    return countries.flatMap((f) => {
      const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      const d = polys
        .filter((poly) => visible(poly[0]))
        .map((poly) => poly.map((ring) => `M${ring.map((c) => project(c).map((n) => n.toFixed(1)).join(",")).join("L")}Z`).join(""))
        .join("");
      return d ? [{ code: f.properties.code, d, home: countryCodes.includes(f.properties.code) }] : [];
    });
  }, [countries, view, countryCodes]);

  if (!view) return null;
  const { project } = view;
  const at = (c: LngLat) => project([c.lng, c.lat]);
  const line = path.map((c) => at(c).map((n) => n.toFixed(1)).join(",")).join(" ");
  const bases = points.filter((p) => p.role === "base");
  const labels = placeLabels(
    [...bases, ...points.filter((p) => p.role === "gateway")].map((p) => {
      const [x, y] = at(p.coordinates);
      return { slug: p.slug, x, y, r: p.role === "base" ? 12 : 6, text: p.role === "base" ? `${p.name}${p.nights ? ` · ${p.nights}n` : ""}` : p.name, small: p.role !== "base" };
    }),
  );

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sketch map of the route" className="h-auto w-full">
      <rect width={W} height={H} fill="var(--water)" />
      {outlines.map((o) => (
        <path key={o.code} d={o.d} fill={o.home ? "var(--paper)" : "var(--paper-deep)"} stroke="var(--line-strong)" strokeWidth={0.8} />
      ))}
      {path.length > 1 && (
        <>
          <polyline points={line} fill="none" stroke="var(--paper)" strokeWidth={6} strokeLinejoin="round" strokeLinecap="round" opacity={0.9} />
          <polyline points={line} fill="none" stroke="var(--forest)" strokeWidth={2.2} strokeDasharray="7 5" strokeLinejoin="round" strokeLinecap="round" />
        </>
      )}
      {points
        .filter((p) => p.role === "sight")
        .map((p) => {
          const [x, y] = at(p.coordinates);
          return <circle key={p.slug} cx={x} cy={y} r={2.6} fill="var(--sand)" stroke="var(--paper)" strokeWidth={1} />;
        })}
      {points
        .filter((p) => p.role === "gateway")
        .map((p) => {
          const [x, y] = at(p.coordinates);
          return <circle key={`g-${p.slug}`} cx={x} cy={y} r={6} fill="var(--paper)" stroke="var(--forest)" strokeWidth={2} />;
        })}
      {bases.map((p) => {
        const [x, y] = at(p.coordinates);
        return (
          <g key={`b-${p.slug}`}>
            <circle cx={x} cy={y} r={12} fill="var(--pine)" stroke="var(--paper)" strokeWidth={2.5} />
            <text x={x} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="var(--paper)">
              {p.order}
            </text>
          </g>
        );
      })}
      {labels.map((l) => (
        <Label key={`l-${l.slug}`} {...l} />
      ))}
    </svg>
  );
}

interface LabelInput {
  slug: string;
  x: number;
  y: number;
  r: number;
  text: string;
  small: boolean;
}
type Box = { x0: number; y0: number; x1: number; y1: number };
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Greedy placement: each label takes the first side (right, left, above, below) clear of earlier labels and markers. */
function placeLabels(items: LabelInput[]) {
  const markers: Box[] = items.map((i) => ({ x0: i.x - i.r, y0: i.y - i.r, x1: i.x + i.r, y1: i.y + i.r }));
  const placed: Box[] = [];
  return items.map((item, idx) => {
    const size = item.small ? 10.5 : 12.5;
    const w = item.text.length * size * 0.56;
    const h = size + 2;
    const gap = item.r + 6;
    const options = [
      { x: item.x + gap, y: item.y + size / 3, anchor: "start" as const },
      { x: item.x - gap, y: item.y + size / 3, anchor: "end" as const },
      { x: item.x, y: item.y - gap - 2, anchor: "middle" as const },
      { x: item.x, y: item.y + gap + size, anchor: "middle" as const },
    ];
    const boxOf = (o: (typeof options)[number]): Box => {
      const x0 = o.anchor === "start" ? o.x : o.anchor === "end" ? o.x - w : o.x - w / 2;
      return { x0, y0: o.y - size, x1: x0 + w, y1: o.y - size + h };
    };
    const inside = (b: Box) => b.x0 >= 4 && b.x1 <= W - 4 && b.y0 >= 4 && b.y1 <= H - 4;
    const clear = (b: Box) => inside(b) && !placed.some((p) => overlaps(p, b)) && !markers.some((m, j) => j !== idx && overlaps(m, b));
    const choice = options.find((o) => clear(boxOf(o))) ?? options.find((o) => inside(boxOf(o))) ?? options[0];
    placed.push(boxOf(choice));
    return { slug: item.slug, x: choice.x, y: choice.y, text: item.text, small: item.small, anchor: choice.anchor };
  });
}

function Label({ x, y, text, small, anchor }: { x: number; y: number; text: string; small?: boolean; anchor: "start" | "middle" | "end" }) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontSize={small ? 10.5 : 12.5}
      fontWeight={small ? 600 : 700}
      fill={small ? "var(--muted)" : "var(--ink)"}
      stroke="var(--paper)"
      strokeWidth={4}
      paintOrder="stroke"
      strokeLinejoin="round"
    >
      {text}
    </text>
  );
}
