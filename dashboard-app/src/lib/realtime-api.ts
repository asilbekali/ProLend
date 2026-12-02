// Client for the account API's live translation endpoints (/v1/realtime).
// The API only hands out a session; the audio itself goes straight from the
// browser to Google (lib/live-translate.ts).
import { authJson } from './http'

/** POST /v1/realtime/session — mirrors api/src/realtime/realtime.service.ts. */
export interface RealtimeSessionGrant {
  token: string
  model: string
  /** Gemini Live socket, already carrying the one-use token. */
  wsUrl: string
  /** Google's code the session is locked to (e.g. "uz", "zh-Hans"). */
  targetLanguage: string
  expiresAt: string
  /** The session ends itself after this many seconds. */
  maxSeconds: number
  /** Free trial seconds left after this session. */
  trialRemainingSeconds?: number
  /** @deprecated Same as trialRemainingSeconds (older API). */
  remainingSecondsToday: number
  /** Real-time SECONDS taken from bought minutes; 0 on the free trial. */
  secondsCharged?: number
  chargedSeconds?: number
  /** @deprecated Same number as secondsCharged: seconds, never AI-dubbing tokens. */
  creditsCharged?: number
  /** No daily allowance on this account. */
  unlimited?: boolean
}

/** GET /v1/realtime/usage. Real-time time only: AI-dubbing tokens never appear here. */
export interface RealtimeUsage {
  configured: boolean
  dailyAllowance?: boolean
  unlimited?: boolean
  /** The one-time free trial, in seconds. */
  trialSeconds?: number
  trialRemainingSeconds?: number
  /** Bought real-time time left, in seconds. Used once the trial is gone. */
  balanceSeconds?: number
  /** Trial left plus bought time. */
  availableSeconds?: number
  sessionSeconds: number
  /** @deprecated Older API: trial seconds used, out of dailySeconds. */
  usedSecondsToday: number
  /** @deprecated Older API: the trial length. */
  dailySeconds: number
}

/** Trial seconds left, from either API shape. */
export function trialLeftOf(u: RealtimeUsage): number {
  return u.trialRemainingSeconds ?? Math.max(0, u.dailySeconds - u.usedSecondsToday)
}

/** Real-time seconds a grant took from bought minutes, from either API shape. */
export function secondsChargedOf(g: RealtimeSessionGrant): number {
  return g.secondsCharged ?? g.chargedSeconds ?? g.creditsCharged ?? 0
}

export function startRealtimeSession(targetLanguage: string): Promise<RealtimeSessionGrant> {
  return authJson<RealtimeSessionGrant>(
    '/realtime/session',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetLanguage }),
    },
    'Could not start live translation',
  )
}

export function getRealtimeUsage(): Promise<RealtimeUsage> {
  return authJson<RealtimeUsage>('/realtime/usage', {}, 'Could not load live translation usage')
}
