import "server-only";

import { cache } from "react";

import { airTimeMs, type Stretch } from "./air-time";
import { createClient } from "./supabase/server";
import type { Database } from "./database.types";

export type Flight = Database["public"]["Tables"]["flight"]["Row"];
export type Aircraft = Database["public"]["Tables"]["aircraft"]["Row"];
export type FlightFix = Database["public"]["Tables"]["flight_fix"]["Row"];
export type Airborne = Database["public"]["Tables"]["flight_airborne"]["Row"];

/**
 * Reads for the flight screens.
 *
 * Every query here goes through the session client, so RLS decides what comes
 * back and none of these functions re-check who is asking. `flight_select_members`
 * makes the flight log shared, which is the point: a co-owner should see that
 * the aeroplane is in the air. `flight_fix_own` does not, so the GPS fixes
 * below are only ever the caller's.
 */

/**
 * The aircraft, singular. One aeroplane is the whole premise of the app, so
 * rather than thread an aircraft id through every screen this picks the only
 * row. If a second aeroplane ever appears, this is the function that has to
 * learn about it, and the type error will say so.
 */
export const getAircraft = cache(async (): Promise<Aircraft | null> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("aircraft")
    .select("*")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  return data ?? null;
});

/**
 * The flight with the clock running, whoever is flying it.
 *
 * `flight_one_open_per_aircraft` guarantees there is at most one, so this can
 * honestly return a single row rather than a list.
 */
export const getRunningFlight = cache(async (): Promise<Flight | null> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("flight_running")
    .select("*")
    .maybeSingle();
  return (data as Flight | null) ?? null;
});

export async function getFlight(id: string): Promise<Flight | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("flight").select("*").eq("id", id).maybeSingle();
  return data ?? null;
}

/**
 * The caller's own GPS fixes for a flight, keyed by which end they belong to.
 *
 * Returns an empty record rather than throwing when there are none: starting a
 * flight indoors with location denied is a supported case, not an error.
 */
export async function getFlightFixes(
  flightId: string,
): Promise<Partial<Record<"start" | "end", FlightFix>>> {
  const supabase = await createClient();
  const { data } = await supabase.from("flight_fix").select("*").eq("flight_id", flightId);

  const fixes: Partial<Record<"start" | "end", FlightFix>> = {};
  for (const fix of data ?? []) fixes[fix.which] = fix;
  return fixes;
}

/**
 * A flight's wheels-up-to-wheels-down stretches, in the order flown. The last
 * one has no down_at while the aeroplane is in the air.
 */
export async function getAirborne(flightId: string): Promise<Airborne[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("flight_airborne")
    .select("*")
    .eq("flight_id", flightId)
    .order("up_at");
  return data ?? [];
}

/**
 * One line of the flight log: the flight, who flew it, and its air time.
 *
 * Air time is summed here, server-side, from the airborne stretches, so a
 * list of fifty flights is two queries rather than fifty-one.
 */
export type FlightLogEntry = Flight & {
  pilot: { full_name: string } | null;
  airMs: number | null;
  landings: number;
};

/**
 * Flights, newest first. All of them: `flight_select_members` makes the log
 * shared, so a co-owner sees every flight, drafts included.
 */
export async function getFlightLog(limit?: number): Promise<FlightLogEntry[]> {
  const supabase = await createClient();
  let query = supabase
    .from("flight")
    .select("*, pilot:member!flight_pilot_member_id_fkey(full_name)")
    .order("start_at", { ascending: false });
  if (limit !== undefined) query = query.limit(limit);

  const { data: flights } = await query;
  if (!flights || flights.length === 0) return [];

  const { data: stretches } = await supabase
    .from("flight_airborne")
    .select("flight_id, up_at, down_at")
    .in(
      "flight_id",
      flights.map((flight) => flight.id),
    );

  const byFlight = new Map<string, Stretch[]>();
  for (const stretch of stretches ?? []) {
    byFlight.set(stretch.flight_id, [...(byFlight.get(stretch.flight_id) ?? []), stretch]);
  }

  return flights.map((flight) => {
    const airborne = byFlight.get(flight.id) ?? [];
    return {
      ...flight,
      // Null rather than zero when nothing was tapped: "no air time recorded"
      // and "0:00 in the air" are different things to copy into a logbook.
      airMs: airborne.length === 0 ? null : airTimeMs(airborne),
      landings: airborne.filter((stretch) => stretch.down_at !== null).length,
    };
  });
}

/** How many flights there are, for the "Flights · 23" heading. */
export async function countFlights(): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase.from("flight").select("id", { count: "exact", head: true });
  return count ?? 0;
}

/** What the caller owes. Positive means they owe; see the ledger migration. */
export async function getBalance(memberId: string): Promise<number> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("member_balance", { p_member_id: memberId });
  return Number(data ?? 0);
}

/** Everyone who could be named as the pilot, for the Confirm screen's picker. */
export async function getPilotChoices(): Promise<{ id: string; full_name: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("member")
    .select("id, full_name")
    .eq("is_active", true)
    .order("full_name");
  return data ?? [];
}
