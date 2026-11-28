"use client";

import type { ReactNode } from "react";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
}

/**
 * A few short options in one joined bar (e.g. Staff | Administrator) — used
 * instead of rows of separate "chip" buttons. For longer lists use
 * NativeSelectField. The app has the same pair in
 * mobile/src/core/ui/components/Choice.tsx.
 */
export default function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = "",
  ariaLabel,
}: {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={`flex w-full rounded-xl bg-slate-100 p-1 ${className}`}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={`min-w-0 flex-1 truncate rounded-lg py-2 font-bold transition ${options.length > 3 ? "px-1 text-[13px]" : "px-3 text-sm"} ${
              on ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
