"use client";

import { useState } from "react";

export function CountryListDialog({
  countries,
  onPick,
  onClose,
}: {
  countries: { code: string; name: string; live: boolean }[];
  onPick: (code: string, name: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const shown = countries
    .filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(b.live) - Number(a.live) || a.name.localeCompare(b.name));
  return (
    <div role="dialog" aria-modal="true" aria-label="Choose a country" className="panel pointer-events-auto flex max-h-[70vh] w-[320px] flex-col rounded-2xl p-3">
      <div className="flex items-center gap-2">
        <input
          autoFocus
          aria-label="Search countries"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search countries"
          className="h-9 flex-1 rounded-lg border border-line px-3 text-[13px]"
        />
        <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-[13px] text-muted hover:text-pine">
          Close
        </button>
      </div>
      <ul className="mt-2 overflow-y-auto">
        {shown.map((c) => (
          <li key={c.code}>
            <button
              type="button"
              onClick={() => onPick(c.code, c.name)}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[13.5px] hover:bg-sage-50"
            >
              <span>{c.name}</span>
              {!c.live && <span className="text-[11px] text-muted">Coming soon</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
