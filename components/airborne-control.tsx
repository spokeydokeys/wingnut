"use client";

import { useEffect, useState, useTransition } from "react";

import { wheelsDown, wheelsUp } from "@/app/flight/actions";
import { airTimeMs, type Stretch } from "@/lib/air-time";
import { formatElapsed } from "@/lib/format";
import { formatClock } from "@/lib/time";

/**
 * Wheels up / Wheels down on the running flight screen, and the air time so
 * far.
 *
 * One button that changes with the state, because there is only ever one
 * right thing to tap next. It is outlined, not filled, so it can never be
 * mistaken for Stop -- the one tap on this screen that ends something.
 *
 * Like Elapsed, nothing here is timed in the browser: the stretches are rows,
 * and the figure is just now minus their times, so locking the phone loses
 * nothing. `serverNow` is there for the same hydration reason as in Elapsed.
 */
export function AirborneControl({
  flightId,
  stretches,
  serverNow,
  canTap,
}: {
  flightId: string;
  stretches: Stretch[];
  serverNow: string;
  /** Only the pilot taps; a co-owner watching sees the state. */
  canTap: boolean;
}) {
  const [now, setNow] = useState(() => new Date(serverNow).valueOf());
  const [pending, startTransition] = useTransition();

  const open = stretches.find((stretch) => stretch.down_at === null) ?? null;

  useEffect(() => {
    if (!open) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [open]);

  const landings = stretches.filter((stretch) => stretch.down_at !== null).length;

  const status = open
    ? `Airborne since ${formatClock(open.up_at)}`
    : stretches.length === 0
      ? "Not airborne yet"
      : `On the surface · ${landings} ${landings === 1 ? "landing" : "landings"}`;

  const press = () => {
    startTransition(async () => {
      if (open) await wheelsDown(flightId);
      else await wheelsUp(flightId);
    });
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-3">
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <div className="field-label">Air time</div>
          <div className="text-[13px] text-muted">{status}</div>
        </div>
        <div className="numeric text-[26px] tabular-nums">
          {formatElapsed(airTimeMs(stretches, now))}
        </div>
      </div>

      {canTap && (
        <button
          type="button"
          onClick={press}
          disabled={pending}
          className="flex h-16 items-center justify-center rounded-xl border-2 border-ink bg-surface text-[20px] font-semibold disabled:opacity-60"
        >
          {pending ? "Saving…" : open ? "Wheels down" : "Wheels up"}
        </button>
      )}
    </div>
  );
}
