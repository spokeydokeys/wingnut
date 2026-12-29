/**
 * Air time from a flight's airborne stretches, shared by the running screen
 * (ticking in the browser) and the Confirm screen.
 *
 * A stretch with no down_at is still in the air, and counts up to `now`.
 */
export type Stretch = { up_at: string; down_at: string | null };

export function airTimeMs(stretches: Stretch[], now: number = Date.now()): number {
  let total = 0;
  for (const { up_at, down_at } of stretches) {
    const up = new Date(up_at).valueOf();
    const down = down_at === null ? now : new Date(down_at).valueOf();
    if (down > up) total += down - up;
  }
  return total;
}
