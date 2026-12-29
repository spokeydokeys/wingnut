import Link from "next/link";

import { FlightRow } from "@/components/flight-row";
import { MaintenanceRow } from "@/components/maintenance-row";
import { NoteRow } from "@/components/note-row";
import { SnagCard } from "@/components/snag-card";
import { TabBar } from "@/components/tab-bar";
import {
  countAircraftNotes,
  countRetiredMaintenance,
  getAircraftNotes,
  getLiveSnags,
  getMaintenance,
  getTachEstimate,
} from "@/lib/aircraft";
import { requireMember } from "@/lib/dal";
import { countFlights, getAircraft, getFlightLog } from "@/lib/flights";

// Due-soon and overdue are computed against today's date and the running tach
// estimate, both of which move. Nothing here is cacheable.
export const dynamic = "force-dynamic";

/**
 * The Aircraft tab: what is wrong with the aeroplane, and what is coming due.
 *
 * SPEC.md 3 ranks this third, after flying and paying, and the layout says so:
 * snags are cards because each one is a thing someone must decide about, while
 * maintenance items are rows in a single card because together they are one
 * status board.
 *
 * Reserves (SPEC.md 4.8) are deliberately absent -- the spec puts them on the
 * admin Pool page, and what an overhaul will cost is a different question from
 * when it falls due.
 */
export default async function Aircraft() {
  const member = await requireMember();
  const isAdmin = member.role === "admin";

  const aircraft = await getAircraft();
  if (!aircraft) {
    return (
      <>
        <header className="flex-none px-4 pt-5 pb-1">
          <h1 className="text-[26px] font-semibold">Aircraft</h1>
        </header>
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-3">
          <p className="rounded-[14px] border border-line bg-surface p-4 text-[15px] text-muted">
            No aircraft has been set up yet.
          </p>
        </main>
        <TabBar />
      </>
    );
  }

  const [snags, maintenance, tachNow, notes, noteCount, retiredCount, flights, flightCount] =
    await Promise.all([
      getLiveSnags(aircraft.id),
      getMaintenance(aircraft.id),
      // For the snags that come back due after a number of hours flown. The
      // maintenance rows carry the same figure, but a snag is not a
      // maintenance item and should not have to borrow one's row to know the
      // tach.
      getTachEstimate(aircraft.id),
      // Five: enough that "did somebody already top up the oil this month?" is
      // usually answered without a tap, few enough that the tab stays a tab.
      getAircraftNotes(aircraft.id, 5),
      countAircraftNotes(aircraft.id),
      isAdmin ? countRetiredMaintenance(aircraft.id) : Promise.resolve(0),
      // Three: the flight just landed and the couple before it, which is what
      // "did I fill in the journey log?" needs. The rest is on /aircraft/flights.
      getFlightLog(3),
      countFlights(),
    ]);

  const open = snags.filter((snag) => snag.status === "open").length;
  const watch = snags.length - open;
  const counts = [open > 0 && `${open} open`, watch > 0 && `${watch} watch`].filter(
    Boolean,
  );

  return (
    <>
      <header className="flex flex-none items-center justify-between px-4 pt-4 pb-1">
        <h1 className="numeric text-2xl tracking-[1px]">{aircraft.registration}</h1>
        <Link
          href="/aircraft/snag/new"
          className="flex h-11 items-center rounded-[10px] border-[1.5px] border-ink bg-surface px-4 text-[15px] font-semibold"
        >
          + Snag
        </Link>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 pt-2.5 pb-4">
        <h2 className="field-label px-0.5">
          Snags{counts.length > 0 && ` · ${counts.join(", ")}`}
        </h2>

        {snags.length === 0 ? (
          <p className="flex-none rounded-[14px] border border-line bg-surface px-3.5 py-3 text-[15px] text-muted">
            Nothing reported. Anything you notice goes here, however small.
          </p>
        ) : (
          snags.map((snag) => (
            <SnagCard key={snag.id} snag={snag} tachNow={tachNow} />
          ))
        )}

        <div className="mt-1.5 flex items-center justify-between px-0.5">
          <h2 className="field-label">Maintenance</h2>
          <Link
            href="/aircraft/tach"
            className="flex min-h-11 items-center text-sm font-semibold text-accent"
          >
            Log tach reading
          </Link>
        </div>

        {maintenance.length === 0 && !isAdmin ? (
          <p className="flex-none rounded-[14px] border border-line bg-surface px-3.5 py-3 text-[15px] text-muted">
            No maintenance items have been set up yet.
          </p>
        ) : (
          <div className="flex-none divide-y divide-hairline rounded-[14px] border border-line bg-surface px-3.5">
            {maintenance.length === 0 && (
              <p className="py-3 text-[15px] text-muted">
                No maintenance items have been set up yet.
              </p>
            )}

            {maintenance.map((item) => (
              <MaintenanceRow key={item.id} item={item} />
            ))}

            {/*
              The last row of the card rather than a second link beside "Log
              tach reading": adding an item is a rare admin act, and the header
              belongs to the thing everybody does.
            */}
            {isAdmin && (
              <div className="flex min-h-11 items-center justify-between py-3 text-[15px] font-semibold">
                <Link href="/aircraft/maintenance/new" className="text-accent">
                  Add an item
                </Link>

                {/*
                  Only once something has been retired. A permanent door to an
                  empty room is a door everybody opens once and never again.
                */}
                {retiredCount > 0 && (
                  <Link
                    href="/aircraft/maintenance/retired"
                    className="text-muted"
                  >
                    {retiredCount} retired
                  </Link>
                )}
              </div>
            )}
          </div>
        )}

        {/*
          Below Maintenance: a record, not a to-do -- except for a draft, which
          shows its chip here so an unsaved flight is never more than one tap
          from Confirm. The same rule as the Log below: a few rows, an honest
          count, and a permanent way into the whole list.
        */}
        <h2 className="field-label mt-1.5 px-0.5">
          Flights{flightCount > 0 && ` · ${flightCount}`}
        </h2>

        {flights.length === 0 ? (
          <p className="flex-none rounded-[14px] border border-line bg-surface px-3.5 py-3 text-[15px] text-muted">
            No flights yet. Start the timer from Home and they appear here.
          </p>
        ) : (
          <div className="flex-none divide-y divide-hairline rounded-[14px] border border-line bg-surface px-3.5">
            {flights.map((flight) => (
              <FlightRow
                key={flight.id}
                flight={flight}
                memberId={member.id}
                isAdmin={isAdmin}
              />
            ))}
            <Link
              href="/aircraft/flights"
              className="flex min-h-11 items-center justify-between py-3 text-[15px] font-semibold text-accent"
            >
              See every flight
              {flightCount > flights.length && (
                <span className="text-muted">{flightCount - flights.length} older</span>
              )}
            </Link>
          </div>
        )}

        {/*
          Last, and below Maintenance on purpose. Nothing in this list needs
          doing -- it is the record of what has already been done.

          Only the last five, because the log grows forever and the tab must
          not. The count in the heading is the honest part: a list that quietly
          stopped at some number would make a complete record look incomplete,
          or an incomplete one look complete. Reading down the whole column --
          which is how "is the engine using oil?" gets answered -- happens on
          /aircraft/log.
        */}
        <div className="mt-1.5 flex items-center justify-between px-0.5">
          <h2 className="field-label">
            Log{noteCount > 0 && ` · ${noteCount} ${noteCount === 1 ? "note" : "notes"}`}
          </h2>
          <Link
            href="/aircraft/note/new"
            className="flex min-h-11 items-center text-sm font-semibold text-accent"
          >
            Add a note
          </Link>
        </div>

        {notes.length === 0 ? (
          <p className="flex-none rounded-[14px] border border-line bg-surface px-3.5 py-3 text-[15px] text-muted">
            Nothing logged. Oil added, air in the tires, anything you did that
            needs no decision from anyone.
          </p>
        ) : (
          <div className="flex-none divide-y divide-hairline rounded-[14px] border border-line bg-surface px-3.5">
            {notes.map((note) => (
              <NoteRow key={note.id} note={note} />
            ))}

            {/*
              Always here, not only once something is hidden. A way in that
              appears at note six is one nobody finds, and until then the log
              screen may as well not exist -- so the row is the permanent door
              and the count on the right is the only part that varies.
            */}
            <Link
              href="/aircraft/log"
              className="flex min-h-11 items-center justify-between py-3 text-[15px] font-semibold text-accent"
            >
              See the whole log
              {noteCount > notes.length && (
                <span className="text-muted">{noteCount - notes.length} older</span>
              )}
            </Link>
          </div>
        )}
      </main>

      <TabBar />
    </>
  );
}
