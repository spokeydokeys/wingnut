import { redirect } from "next/navigation";

import { BackHeader } from "@/components/back-header";
import { FlightRow } from "@/components/flight-row";
import { requireMember } from "@/lib/dal";
import { getAircraft, getFlightLog, type FlightLogEntry } from "@/lib/flights";
import { formatMonthLong, toAircraftDate } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * Every flight, newest first, a card per month.
 *
 * No paging, for the reason the notes log gives: one aeroplane flown by a few
 * owners makes tens of flights a month at most, and a list that stopped
 * somewhere without saying so would make the record look complete when it was
 * not. A year filter is the fix if that ever changes.
 *
 * Grouped by month because that is how the flying is billed, and how anyone
 * looks for a flight ("the one to Ganges in October").
 */
export default async function AircraftFlights() {
  const member = await requireMember();

  const aircraft = await getAircraft();
  if (!aircraft) redirect("/no-access");

  const flights = await getFlightLog();

  // Keyed by the month the flight STARTED in, where the aeroplane is -- the
  // same rule the bills use, so a flight is in the month it was billed in.
  const months: { month: string; flights: FlightLogEntry[] }[] = [];
  for (const flight of flights) {
    const month = `${toAircraftDate(flight.start_at).slice(0, 7)}-01`;
    const last = months.at(-1);
    if (last?.month === month) last.flights.push(flight);
    else months.push({ month, flights: [flight] });
  }

  const thisYear = toAircraftDate(new Date().toISOString()).slice(0, 4);

  return (
    <>
      <BackHeader
        href="/aircraft"
        label="Aircraft"
        title="Flights"
        subtitle="Every flight, with the times the journey log asks for."
      />

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 pt-3.5 pb-4">
        {months.length === 0 ? (
          <p className="flex-none rounded-[14px] border border-line bg-surface px-3.5 py-3 text-[15px] text-muted">
            No flights yet. They appear here once the timer is started.
          </p>
        ) : (
          months.map(({ month, flights: inMonth }) => (
            <section key={month} className="flex flex-none flex-col gap-1.5">
              <h2 className="field-label px-0.5">
                {formatMonthLong(month)}
                {month.slice(0, 4) !== thisYear && ` ${month.slice(0, 4)}`}
                {` · ${inMonth.length} ${inMonth.length === 1 ? "flight" : "flights"}`}
              </h2>
              <div className="divide-y divide-hairline rounded-[14px] border border-line bg-surface px-3.5">
                {inMonth.map((flight) => (
                  <FlightRow
                    key={flight.id}
                    flight={flight}
                    memberId={member.id}
                    isAdmin={member.role === "admin"}
                  />
                ))}
              </div>
            </section>
          ))
        )}
      </main>
    </>
  );
}
