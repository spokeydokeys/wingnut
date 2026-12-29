"use client";

import { useState, useTransition } from "react";

import { cancelFlight, saveFlight } from "@/app/flight/actions";
import { FIELD } from "@/components/field";
import { formatDuration, formatHours, nearestTenth, roundUpTenth } from "@/lib/format";
import { formatClock, fromInputValue, toInputValue } from "@/lib/time";

/**
 * One airborne stretch as the two datetime-local strings being edited, plus
 * the exact instants they started from (see `readTime`).
 */
type StretchInput = {
  key: number;
  up: string;
  down: string;
  upIso: string | null;
  downIso: string | null;
};

/**
 * What an input means. A datetime-local input holds whole minutes, so reading
 * every field back from its text would round each untouched time down to the
 * minute -- and a tapped wheels up and wheels down a few seconds apart would
 * become equal and refuse to save. So an input still showing the minute it was
 * filled with means the exact instant it was filled from; only a time the
 * pilot actually changed is read from the text.
 */
function readTime(value: string, iso: string | null): Date | null {
  if (iso !== null && value === toInputValue(iso)) return new Date(iso);
  return fromInputValue(value);
}

/**
 * The editable half of the Confirm screen.
 *
 * Client-side because the hours have to move as the times are typed: a pilot
 * correcting a forgotten Stop needs to see what the correction costs before
 * saving it. The figures shown here are advisory -- `flight_compute_hours`
 * recalculates them in the database on save, so what gets billed does not
 * depend on this file being right.
 *
 * The wireframe's separate Date field is folded into the two datetime inputs.
 * A date plus two times cannot express a flight that lands after midnight,
 * which is exactly the forgot-to-stop case this screen is for.
 */
export function ConfirmForm({
  flightId,
  startAt,
  endAt,
  pilotMemberId,
  pilots,
  tachFactor,
  actualTachHours,
  notes,
  journeyText,
  derivedJourney,
  canChangePilot,
  airborne,
}: {
  flightId: string;
  startAt: string;
  endAt: string;
  pilotMemberId: string;
  pilots: { id: string; full_name: string }[];
  tachFactor: number;
  actualTachHours: string;
  notes: string;
  journeyText: string;
  /**
   * What the places would say, straight from `journey_text_for`. Null until
   * both ends are named. Used only to tell the pilot whether the line they are
   * looking at is theirs or the database's.
   */
  derivedJourney: string | null;
  canChangePilot: boolean;
  /**
   * What was tapped in flight. All closed by now: stopping the timer lands
   * any stretch left open (`flight_close_airborne`).
   */
  airborne: { up_at: string; down_at: string | null }[];
}) {
  const [start, setStart] = useState(() => toInputValue(startAt));
  const [end, setEnd] = useState(() => toInputValue(endAt));
  const [pilot, setPilot] = useState(pilotMemberId);
  const [tach, setTach] = useState(actualTachHours);
  const [note, setNote] = useState(notes);
  const [journey, setJourney] = useState(journeyText);
  const [fuel, setFuel] = useState(false);
  const [stretches, setStretches] = useState<StretchInput[]>(() =>
    airborne.map((stretch, index) => ({
      key: index,
      up: toInputValue(stretch.up_at),
      down: toInputValue(stretch.down_at ?? endAt),
      upIso: stretch.up_at,
      downIso: stretch.down_at ?? endAt,
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const startDate = readTime(start, startAt);
  const endDate = readTime(end, endAt);
  const durationMs =
    startDate && endDate ? endDate.valueOf() - startDate.valueOf() : null;
  const parsed = stretches.map((stretch) => ({
    up: readTime(stretch.up, stretch.upIso),
    down: readTime(stretch.down, stretch.downIso),
  }));
  const airValid = parsed.every(({ up, down }) => up && down && down > up);
  const valid = durationMs !== null && durationMs > 0 && airValid;

  // Why Save is greyed out. A disabled button with no reason is a dead end.
  const badLeg = parsed.findIndex(({ up, down }) => !up || !down || down <= up);
  const blocker =
    !startDate || !endDate
      ? "Fill in both the start and end times."
      : durationMs! <= 0
        ? "The end time has to be after the start time."
        : badLeg !== -1
          ? `${stretches.length === 1 ? "Airborne" : `Airborne, leg ${badLeg + 1}`}: wheels down has to be after wheels up.`
          : null;
  const hours = valid ? durationMs / 3_600_000 : null;
  const airMs = airValid
    ? parsed.reduce((sum, { up, down }) => sum + (down!.valueOf() - up!.valueOf()), 0)
    : null;

  const updateStretch = (key: number, field: "up" | "down", value: string) =>
    setStretches((current) =>
      current.map((stretch) => (stretch.key === key ? { ...stretch, [field]: value } : stretch)),
    );

  // A takeoff nobody tapped. It starts where the last one landed (or at the
  // start of the flight) and runs to the end, so the pilot only has to pull
  // the two ends in rather than type both from nothing.
  const addStretch = () =>
    setStretches((current) => [
      ...current,
      {
        key: Math.max(-1, ...current.map((stretch) => stretch.key)) + 1,
        up: current.at(-1)?.down ?? start,
        down: end,
        upIso: current.length > 0 ? current.at(-1)!.downIso : startAt,
        downIso: endAt,
      },
    ]);

  const submit = () => {
    setError(null);
    startTransition(async () => {
      const result = await saveFlight({
        flightId,
        startAt: startDate!.toISOString(),
        endAt: endDate!.toISOString(),
        pilotMemberId: pilot,
        actualTachHours: tach,
        notes: note,
        journeyText: journey,
        boughtFuel: fuel,
        airborne: parsed.map(({ up, down }) => ({
          upAt: up!.toISOString(),
          downAt: down!.toISOString(),
        })),
      });
      // On success the action redirects and never returns, so anything here is
      // a refusal worth putting in front of the pilot.
      if (result?.error) setError(result.error);
    });
  };

  return (
    <>
      <div>
        <label htmlFor="pilot" className="field-label mb-1.5 block">
          Pilot
        </label>
        {canChangePilot ? (
          <select
            id="pilot"
            value={pilot}
            onChange={(event) => setPilot(event.target.value)}
            className={FIELD}
          >
            {pilots.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.full_name}
              </option>
            ))}
          </select>
        ) : (
          // Naming another pilot moves the cost of the flight onto their bill,
          // so for everyone but an admin this is a fact, not a field.
          <div className={`${FIELD} flex items-center text-muted`}>
            {pilots.find((choice) => choice.id === pilot)?.full_name ?? "You"}
          </div>
        )}
      </div>

      {/*
        Stacked, not the wireframe's side-by-side pair. A datetime-local input
        renders a full date and a time, and two of them do not fit across a
        phone -- the second one was being cut off at the screen edge.
      */}
      <div className="flex flex-col gap-3">
        <div className="flex-1">
          <label htmlFor="start" className="field-label mb-1.5 block">
            Start
          </label>
          <input
            id="start"
            type="datetime-local"
            value={start}
            onChange={(event) => setStart(event.target.value)}
            className={`${FIELD} numeric`}
          />
        </div>
        <div className="flex-1">
          <label htmlFor="end" className="field-label mb-1.5 block">
            End
          </label>
          <input
            id="end"
            type="datetime-local"
            value={end}
            onChange={(event) => setEnd(event.target.value)}
            className={`${FIELD} numeric`}
          />
        </div>
      </div>
      <p className="-mt-1.5 text-[13px] text-muted">
        Forgot to stop the clock? Set the real end time.
      </p>

      {/*
        The two figures the paper journey log asks for, side by side, so filling
        it in is copying across rather than working anything out. Hours are to
        the nearest tenth: like the tach estimate, these are time in service,
        not a charge.
      */}
      <div className="rounded-xl border border-ink bg-surface px-3.5 py-3">
        <div className="field-label mb-1.5">For the journey log</div>
        <div className="flex">
          <div className="flex-1">
            <div className="text-[13px] text-muted">Flight time</div>
            <div className="numeric text-[28px]">
              {hours === null ? "–:––" : formatDuration(durationMs!)}
            </div>
            <div className="text-[13px] text-muted">
              {hours === null
                ? "Check the times"
                : `${formatHours(nearestTenth(hours))} · ${formatClock(startDate!.toISOString())}–${formatClock(endDate!.toISOString())}`}
            </div>
          </div>
          <div className="mx-3.5 w-px bg-line" />
          <div className="flex-1">
            <div className="text-[13px] text-muted">Air time</div>
            <div className="numeric text-[28px]">
              {stretches.length === 0 ? "–:––" : airMs === null ? "–:––" : formatDuration(airMs)}
            </div>
            <div className="text-[13px] text-muted">
              {stretches.length === 0
                ? "No wheels up tapped"
                : airMs === null
                  ? "Check the times"
                  : `${formatHours(nearestTenth(airMs / 3_600_000))} · ${stretches.length} ${
                      stretches.length === 1 ? "landing" : "landings"
                    }`}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {stretches.map((stretch, index) => (
          <fieldset
            key={stretch.key}
            className="flex flex-col gap-3 rounded-xl border border-line bg-surface px-3.5 py-3"
          >
            <div className="flex items-center justify-between">
              <legend className="field-label">
                {stretches.length === 1 ? "Airborne" : `Airborne, leg ${index + 1}`}
              </legend>
              <button
                type="button"
                onClick={() =>
                  setStretches((current) => current.filter((s) => s.key !== stretch.key))
                }
                className="-mr-2 flex min-h-11 items-center px-2 text-[15px] font-medium underline"
              >
                Remove
              </button>
            </div>
            <div>
              <label htmlFor={`up-${stretch.key}`} className="field-label mb-1.5 block">
                Wheels up
              </label>
              <input
                id={`up-${stretch.key}`}
                type="datetime-local"
                value={stretch.up}
                onChange={(event) => updateStretch(stretch.key, "up", event.target.value)}
                className={`${FIELD} numeric`}
              />
            </div>
            <div>
              <label htmlFor={`down-${stretch.key}`} className="field-label mb-1.5 block">
                Wheels down
              </label>
              <input
                id={`down-${stretch.key}`}
                type="datetime-local"
                value={stretch.down}
                onChange={(event) => updateStretch(stretch.key, "down", event.target.value)}
                className={`${FIELD} numeric`}
              />
            </div>
          </fieldset>
        ))}
        <button
          type="button"
          onClick={addStretch}
          className="flex min-h-11 items-center justify-center rounded-xl border border-line bg-surface text-[15px] font-medium"
        >
          {stretches.length === 0 ? "+ Add wheels up and down" : "+ Add another takeoff"}
        </button>
      </div>

      <div className="flex rounded-xl border border-ink bg-surface px-3.5 py-3">
        <div className="flex-1">
          <div className="field-label">Billed to you</div>
          <div className="numeric text-[28px]">
            {hours === null ? "– hr" : formatHours(roundUpTenth(hours))}
          </div>
          <div className="text-[13px] text-muted">
            {durationMs === null || durationMs <= 0
              ? "Check the times"
              : `${formatDuration(durationMs)} flight time`}
          </div>
        </div>
        <div className="mx-3.5 w-px bg-line" />
        <div className="flex-1">
          <div className="field-label">Est. tach</div>
          <div className="numeric text-[28px]">
            {hours === null ? "– hr" : formatHours(nearestTenth(hours / tachFactor))}
          </div>
          <div className="text-[13px] text-muted">Estimate only</div>
        </div>
      </div>

      <div>
        <label htmlFor="tach" className="field-label mb-1.5 block">
          Actual tach reading (optional)
        </label>
        <input
          id="tach"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          value={tach}
          onChange={(event) => setTach(event.target.value)}
          placeholder="Enter if you looked at it"
          className={FIELD}
        />
      </div>

      <div>
        <label htmlFor="journey" className="field-label mb-1.5 block">
          Journey log entry
        </label>
        <input
          id="journey"
          type="text"
          value={journey}
          onChange={(event) => setJourney(event.target.value)}
          placeholder="Set the places above, or type the journey"
          className={FIELD}
        />
        <p className="mt-1.5 text-[13px] text-muted">
          {journey.trim() === "" || journey === derivedJourney
            ? "Written from the places above. Type over it to say it your own way."
            : "Yours. Clear the field to go back to the places above."}
        </p>
      </div>

      <div>
        <label htmlFor="notes" className="field-label mb-1.5 block">
          Notes (optional)
        </label>
        <input
          id="notes"
          type="text"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Where to, anything worth remembering"
          className={FIELD}
        />
      </div>

      {/*
        Asked here, at the one moment the pilot is certain of the answer and
        the receipt is still in their hand. A tick rather than a link: a link
        would leave this form and lose everything typed into it, and the
        reimbursement is only lost by having to go looking for the screen.
      */}
      <label className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-3">
        <input
          type="checkbox"
          checked={fuel}
          onChange={(event) => setFuel(event.target.checked)}
          className="size-5 flex-none accent-accent"
        />
        <span>
          <span className="block text-[15px] font-medium">
            Bought fuel on this flight?
          </span>
          <span className="block text-[13px] text-muted">
            Saving takes you to the camera, with this flight already named.
          </span>
        </span>
      </label>

      {blocker && (
        <p className="rounded-[10px] border border-caution-line bg-caution px-3 py-2.5 text-[13px] font-medium text-caution-text">
          {blocker}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-[10px] border border-snag-line bg-snag px-3 py-2.5 text-[13px] font-medium text-snag-text"
        >
          {error}
        </p>
      )}

      <div className="flex-1" />

      <button
        type="button"
        onClick={submit}
        disabled={pending || !valid}
        className="flex h-14 items-center justify-center rounded-[14px] bg-accent text-lg font-semibold text-white disabled:opacity-60"
      >
        {pending
          ? "Saving…"
          : fuel
            ? "Save and add the receipt"
            : "Save flight"}
      </button>

      <form action={cancelFlight.bind(null, flightId)} className="flex justify-center">
        <button
          type="submit"
          className="flex min-h-11 items-center justify-center text-[15px] font-medium text-muted underline"
        >
          Discard
        </button>
      </form>
    </>
  );
}
