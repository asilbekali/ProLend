// Display helpers for the two balances (see lib/wallet.tsx). Kept out of the
// provider file so React fast refresh keeps working there.

/** "42:05": minutes:seconds of real-time dubbing. */
export function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** "42 min": whole minutes, rounded down so it never promises a minute it lacks. */
export function fmtLiveMinutes(totalSeconds: number): string {
  return `${Math.floor(Math.max(0, totalSeconds) / 60).toLocaleString()} min`
}

/** Where to buy each balance. Plans.tsx carries these section ids. */
export const TOKENS_HREF = '/plans#tokens'
export const REALTIME_HREF = '/plans#realtime'
