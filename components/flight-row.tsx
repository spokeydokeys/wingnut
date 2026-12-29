import Link from "next/link";

import { Chip } from "@/components/chip";
import type { FlightLogEntry } from "@/lib/flights";
import { formatDuration, formatHours, nearestTenth } from "@/lib/format";
import { formatClock, formatDayShort } from "@/lib/time";

/**
 * One flight in the log, shared by the Aircraft tab's latest few and the full
 * list at /aircraft/flights.
 *
 * The figures are the ones the Confirm screen puts under "For the journey
 * log" -- flight time and air time, each as h:mm and tenths -- so a pilot who
 * forgot to fill in the paper log can do it from here later.
 *
 * A row is a link only when there is something to do on the other end: the
 * running flight opens the timer, and a draft opens Confirm for whoever may
 * save it. Without that, a draft abandoned half-way through Confirm had no way
 * back in.
 */
export function FlightRow({
  flight,
  memberId,
  isAdmin,
}: {
  flight: FlightLogEntry;
  memberId: string;
  isAdmin: boolean;
}) {
  const running = flight.end_at === null;
  const draft = flight.status === "draft";
  const mayConfirm = flight.pilot_member_id === memberId || isAdmin;

  const href = running
    ? "/flight"
    : draft && mayConfirm
      ? `/flight/${flight.id}/confirm`
      : null;

  const flightMs = running
    ? null
    : new Date(flight.end_at!).valueOf() - new Date(flight.start_at).valueOf();

  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[15px] font-medium">
          {formatDayShort(flight.start_at)}
          <span className="text-muted">
            {" · "}
            {flight.pilot_member_id === memberId ? "You" : (flight.pilot?.full_name ?? "Unknown")}
          </span>
        </p>
        {running ? (
          <Chip tone="running">Running</Chip>
        ) : draft ? (
          <Chip tone="caution">Draft</Chip>
        ) : flight.status === "billed" ? (
          <Chip tone="neutral">Billed</Chip>
        ) : null}
      </div>

      <p className="mt-0.5 text-[15px]">
        {flight.journey_text ?? <span className="text-muted">No places set</span>}
      </p>

      <div className="numeric mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] text-muted">
        <span>
          {formatClock(flight.start_at)}–{running ? "now" : formatClock(flight.end_at!)}
        </span>
        {flightMs !== null && (
          <span>
            Flight {formatDuration(flightMs)} · {formatHours(nearestTenth(flightMs / 3_600_000))}
          </span>
        )}
        <span>
          {flight.airMs === null
            ? "No air time recorded"
            : `Air ${formatDuration(flight.airMs)} · ${formatHours(
                nearestTenth(flight.airMs / 3_600_000),
              )} · ${flight.landings} ${flight.landings === 1 ? "landing" : "landings"}`}
        </span>
      </div>
    </>
  );

  return href ? (
    <Link href={href} className="block py-3">
      {body}
    </Link>
  ) : (
    <div className="py-3">{body}</div>
  );
}
