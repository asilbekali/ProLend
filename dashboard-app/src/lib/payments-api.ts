// Client for the billing/credits API (NestJS, /v1/payments). Every call rides
// the shared authenticated fetch (Bearer access token + httpOnly refresh cookie,
// with one silent-refresh retry on 401). getPlans is public; the rest need auth.
import { authJson } from './http'

export type PlanTier = 'FREE' | 'PRO' | 'STUDIO'
export type BillingCycle = 'MONTHLY' | 'YEARLY'
export type SubscriptionStatus = 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'EXPIRED'
export type PaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REFUNDED'

export interface ServerPlan {
  id: string
  tier: PlanTier
  cycle: BillingCycle
  priceCents: number
  /** Credits in ONE allocation. The advertised total is this × grantsPerPeriod. */
  creditsGranted: number
  grantDays: number
  /**
   * Allocations per paid period: 1 for monthly, 12 for yearly.
   *
   * Optional because an API deployed before the grant-allocation change simply
   * omits it. Treat a missing value as 1 — never multiply by it unguarded, or
   * every credit figure in the UI renders as NaN.
   */
  grantsPerPeriod?: number
  /** The Lemon Squeezy share link this plan is sold through. Null: cannot be bought. */
  checkoutUrl: string | null
  /** The LS variant behind that link — what a paid order is matched on. */
  lsVariantId: string | null
  active: boolean
}

/**
 * Whether money can actually move, as the API reports it.
 *
 * The browser cannot work this out for itself — there is no publishable key
 * and no client SDK — and guessing was the old bug: a build could show a
 * confident "live payments" badge over a checkout that took test cards.
 */
export interface CheckoutInfo {
  provider: 'lemonsqueezy'
  /** Read by the server off the catalog's LS variants, not from this bundle. */
  mode: 'test' | 'live' | 'unknown' | 'unconfigured'
  /** True when at least one paid plan has a checkout link to open. */
  configured: boolean
  /** `TIER/CYCLE` for each paid plan still missing one. */
  missingProducts: string[]
  /**
   * False when the API holds no Lemon Squeezy key. A purchase then cannot be verified,
   * so it cannot be credited — the UI disables Buy rather than taking money it
   * has no way to honour. This is the one to check first.
   */
  canGrantCredits: boolean
  /** False while AI-dubbing plans are not sold at all (Whop only, no plans yet). */
  enabled?: boolean
}

export interface PlansResponse {
  plans: ServerPlan[]
  /** Credits a MINUTE of dubbing costs, per quality. Was a flat per-dub cost. */
  qualityCost: Record<string, number>
  /** Balanced-quality tariff: credits per minute of source. */
  creditsPerMinute?: number
  qualityMultiplier?: Record<string, number>
  /** Seconds of dubbing the signup bonus buys — the five free minutes. */
  freeMinuteSeconds?: number
  signupBonusCredits?: number
  /** Absent on an API deployed before the payments rework. */
  checkout?: CheckoutInfo
  /** What each tier may use in the Studio. Absent on an older API. */
  features?: Record<PlanTier, PlanFeatures>
  /** Customer-facing tier names — STUDIO is sold as "Studio Max". */
  tierNames?: Record<PlanTier, string>
}

/** Fallback for an API that does not send `tierNames` yet. */
export const PLAN_TIER_NAMES: Record<PlanTier, string> = {
  FREE: 'Free',
  PRO: 'Pro',
  STUDIO: 'Studio Max',
}

const TIER_ORDER: PlanTier[] = ['FREE', 'PRO', 'STUDIO']

/** The cheapest tier whose features pass `ok` — what to tell the user to upgrade to. */
export function cheapestTierWith(
  allTiers: Record<PlanTier, PlanFeatures> | undefined,
  ok: (f: PlanFeatures) => boolean,
): PlanTier {
  if (!allTiers) return 'PRO'
  return TIER_ORDER.find((t) => allTiers[t] && ok(allTiers[t])) ?? 'STUDIO'
}

export function languageAllowed(features: PlanFeatures | undefined, code: string): boolean {
  if (!features || features.targetLanguages === 'all') return true
  return features.targetLanguages.includes(code)
}

/**
 * What a plan unlocks in the Studio. Mirrors api/src/payment/plan-features.ts,
 * which is the authority: can-dub and commit-dub refuse a locked option with
 * 402 `PLAN_UPGRADE_REQUIRED` whatever this bundle believes.
 */
export interface PlanFeatures {
  qualities: string[]
  /** Target languages this plan may dub into, or 'all'. */
  targetLanguages: string[] | 'all'
  /** Voice modes this plan may pick: 'both' | 'speaker' | 'native'. */
  voiceModes: string[]
  referenceVoice: boolean
  keepBackground: boolean
  lipSync: boolean
}

/** The Studio options a plan can lock, as sent to can-dub / commit-dub. */
export interface DubFeatures {
  targetLang?: string
  voiceMode?: string
  voiceClone?: boolean
  referenceVoice?: boolean
  keepBackground?: boolean
  lipSync?: boolean
}

export interface EntitlementsResponse {
  tier: PlanTier
  tierName?: string
  features: PlanFeatures
  allTiers: Record<PlanTier, PlanFeatures>
  tierNames?: Record<PlanTier, string>
}

export interface CheckoutResponse {
  url: string
  tier: PlanTier
  cycle: BillingCycle
  priceCents: number
  creditsGranted: number
}

/* ── One-time credit packs ──────────────────────────────────────────────────
 * Buying credits outright, with no subscription: someone with a single 4-minute
 * video to dub should be able to pay for that video and leave.
 *
 * GET /v1/payments/credit-packs serves this catalog, and the copy below is the
 * fallback for an API deployed before that endpoint existed. The two must stay
 * in step with api/src/payment/credit-packs.ts — the server's numbers are what
 * a purchase actually grants. `fromServer` says which one you are looking at.
 */

export interface CreditPack {
  id: string
  credits: number
  priceCents: number
  currency: string
  /** Marks the pack the page highlights. */
  popular?: boolean
  /**
   * False when the API knows this pack but has no checkout link for it, or
   * holds no Lemon Squeezy key. The price is still real information worth showing — the
   * button is not. Undefined from the built-in fallback catalog, where nothing
   * is known.
   */
  available?: boolean
  /**
   * The balance this pack fills, from CreditPack.wallet on the server. 'dub'
   * packs are AI-dubbing tokens; 'realtime' packs are real-time dubbing time
   * and their `credits` is SECONDS. Neither can pay for the other.
   */
  wallet?: Wallet
  /** Minutes of real-time dubbing, for a 'realtime' pack. */
  minutes?: number
}

/** The two balances. They never pay for each other. */
export type Wallet = 'dub' | 'realtime'

/** GET /v1/payments/balance — both wallets in one answer. */
export interface Balances {
  /** AI-dubbing tokens (User.credits). */
  dubCredits: number
  /** Bought real-time dubbing time, in seconds (User.realtimeSeconds). */
  realtimeSeconds: number
  /** The one-time free real-time trial, in seconds. */
  realtimeTrialSeconds: number
  realtimeTrialSecondsLeft: number
  /** Staff and testers with no trial limit. */
  realtimeUnlimited: boolean
}

export interface CreditPacksResponse {
  packs: CreditPack[]
  /** Credits a minute of source burns at Balanced quality. */
  creditsPerMinute: number
  /** Multiplier on creditsPerMinute, per quality key. */
  qualityMultiplier: Record<string, number>
  /** False when these are the built-in defaults rather than the API's. */
  fromServer: boolean
}

export interface CreditCheckoutResponse {
  url: string
  packId: string
  credits: number
  priceCents: number
}

/** What POST /v1/payments/claim answers. */
export interface ClaimResponse {
  /** True when THIS call credited at least one purchase. */
  claimed: boolean
  /** Each purchase this call credited, in the API's words. */
  granted: {
    orderId: string
    description: string
    /** Tokens for a 'dub' grant, SECONDS for a 'realtime' one. */
    creditsGranted: number
    /** Which balance went up. Missing from an older API: treat as 'dub'. */
    wallet?: Wallet
  }[]
  /** Tokens granted by this call (dub wallet only) — 0 when nothing new. */
  creditsGranted: number
  /** Real-time seconds granted by this call. Missing from an older API. */
  realtimeSecondsGranted?: number
  /** The token balance after the grant — authoritative, not a local sum. */
  balance: number
  /** Real-time seconds left after the grant. */
  realtimeSeconds?: number
  /** LS has an order still processing — ask again in a few seconds. */
  pending: boolean
  /** Paid orders that match nothing in the catalog. Support settles these. */
  unmatched: number
  /**
   * Purchases credited in the last hour, by this call or an earlier one (the
   * server also checks every few minutes). How a reload, or a buyer who comes
   * back after the server already credited them, still sees "done".
   */
  recent: { description: string; createdAt: string }[]
  subscription: unknown | null
}

// Real-time minutes at 25¢ a minute. `credits` is SECONDS, as the API sends
// it. Must agree with the seed in api/src/payment/credit-packs.ts. Shown until
// the API lists its own, and unavailable because there is nothing to sell yet.
const DEFAULT_REALTIME_PACKS: CreditPack[] = [
  { id: 'realtime_10', credits: 600, minutes: 10, priceCents: 250, currency: 'usd', wallet: 'realtime', available: false },
  {
    id: 'realtime_30',
    credits: 1800,
    minutes: 30,
    priceCents: 750,
    currency: 'usd',
    wallet: 'realtime',
    popular: true,
    available: false,
  },
  { id: 'realtime_60', credits: 3600, minutes: 60, priceCents: 1500, currency: 'usd', wallet: 'realtime', available: false },
]

/**
 * Whether a pack fills the real-time wallet. The server's `wallet` decides;
 * the slug is only consulted for an API too old to send it.
 */
export function isRealtimePack(pack: Pick<CreditPack, 'id' | 'wallet'>): boolean {
  return pack.wallet ? pack.wallet === 'realtime' : pack.id.startsWith('realtime_')
}

/** Minutes of live dubbing a real-time pack sells. */
export function packMinutes(pack: Pick<CreditPack, 'credits' | 'minutes'>): number {
  return pack.minutes ?? pack.credits / 60
}

function withRealtimePacks(packs: CreditPack[]): CreditPack[] {
  return packs.some(isRealtimePack) ? packs : [...packs, ...DEFAULT_REALTIME_PACKS]
}

const DEFAULT_CREDIT_PACKS: Omit<CreditPacksResponse, 'fromServer'> = {
  packs: [
    { id: 'pack_100', credits: 100, priceCents: 119, currency: 'usd' },
    { id: 'pack_500', credits: 500, priceCents: 499, currency: 'usd', popular: true },
    { id: 'pack_2000', credits: 2000, priceCents: 1799, currency: 'usd' },
  ],
  // 20 credits a minute at Balanced, so each pack is a round number of minutes
  // in both directions: 100 → 5 min, 500 → 25 min, 2000 → 100 min.
  creditsPerMinute: 20,
  qualityMultiplier: { fast: 0.5, balanced: 1, studio: 2 },
}

/**
 * What a clip of this length costs in credits, rounded to a figure a human can
 * hold in their head. Kept here next to the tariff it uses, so the estimator on
 * the Plans page and any other caller cannot drift apart.
 */
export function creditsForMinutes(
  minutes: number,
  quality: string,
  tariff: Pick<CreditPacksResponse, 'creditsPerMinute' | 'qualityMultiplier'>,
): number {
  const raw = minutes * tariff.creditsPerMinute * (tariff.qualityMultiplier[quality] ?? 1)
  return Math.max(10, Math.round(raw / 10) * 10)
}

/** The cheapest pack that covers `credits`, or the largest one if none does. */
export function packFor(credits: number, packs: CreditPack[]): CreditPack | undefined {
  const sorted = [...packs].sort((a, b) => a.credits - b.credits)
  return sorted.find((p) => p.credits >= credits) ?? sorted[sorted.length - 1]
}

export interface Subscription {
  id: string
  userId: number
  planId: string
  status: SubscriptionStatus
  currentPeriodStart: string
  currentPeriodEnd: string
  cancelAtPeriodEnd: boolean
  createdAt: string
  plan?: ServerPlan
}

export interface CreditsResponse {
  /** AI-dubbing tokens. */
  balance: number
  /** Real-time seconds left. Missing from an older API. */
  realtimeSeconds?: number
  /** Which wallet `entries` belong to; each keeps its own running balance. */
  wallet?: Wallet
  page: number
  limit: number
  total: number
  entries: {
    id: string
    delta: number
    balance: number
    reason: string
    refId: string | null
    note: string | null
    createdAt: string
  }[]
}

export interface PaymentRow {
  id: string
  amountCents: number
  currency: string
  status: PaymentStatus
  description: string
  createdAt: string
}

export interface HistoryResponse {
  page: number
  limit: number
  total: number
  items: PaymentRow[]
}

// The gate's answer is no longer yes/no. Credits are priced per second, so a
// balance that cannot pay for a whole video still pays for the front of it:
// `allowed` means "some of this can be dubbed", and `trimmed` means "not all of
// it". Only a balance that buys nothing at all comes back as allowed: false.
export interface CanDubResult {
  allowed: boolean
  reason: 'INSUFFICIENT_CREDITS' | null
  /** Credits the FULL clip would cost. */
  cost: number
  balance: number
  /** Length asked about, echoed back. */
  durationSeconds: number
  /** Seconds that will actually be dubbed and charged. */
  billableSeconds: number
  /** Credits for `billableSeconds` — what the charge will be. */
  billableCost: number
  /** True when the dub will be cut short to fit the balance. */
  trimmed: boolean
  /** Longest clip this balance could dub at this quality. */
  affordableSeconds: number
  creditsPerMinute: number
}

export interface CommitDubResult {
  jobId: string
  charged: boolean
  /** Seconds charged for — post-trim, so not always the source length. */
  durationSeconds: number
  cost: number
  balance: number
  idempotent: boolean
}

// Fired whenever a call changes the credit balance, so the wallet can refetch
// and the top-bar pill updates without a manual page refresh.
export const CREDITS_CHANGED_EVENT = 'th:credits-changed'
export function notifyCreditsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CREDITS_CHANGED_EVENT))
  }
}

// ── Catalog (public) ────────────────────────────────────────────────────────
export function getPlans(): Promise<PlansResponse> {
  return authJson<PlansResponse>('/payments/plans', {}, 'Could not load plans')
}

/**
 * The one-time credit catalog, server-first.
 *
 * Anything that fails falls through to the defaults above so the page still
 * renders real numbers rather than an error. Only a response that actually
 * carries packs is treated as the server's.
 */
export async function getCreditPacks(): Promise<CreditPacksResponse> {
  try {
    const res = await authJson<Partial<CreditPacksResponse>>(
      '/payments/credit-packs',
      {},
      'Could not load token packs',
    )
    if (Array.isArray(res.packs) && res.packs.length > 0) {
      return {
        packs: withRealtimePacks(res.packs),
        creditsPerMinute:
          Number(res.creditsPerMinute) || DEFAULT_CREDIT_PACKS.creditsPerMinute,
        qualityMultiplier: res.qualityMultiplier ?? DEFAULT_CREDIT_PACKS.qualityMultiplier,
        fromServer: true,
      }
    }
  } catch {
    /* endpoint not deployed yet, or the user is signed out — use the defaults */
  }
  return {
    ...DEFAULT_CREDIT_PACKS,
    packs: withRealtimePacks(DEFAULT_CREDIT_PACKS.packs),
    fromServer: false,
  }
}

// ── Checkout ──────────────────────────────────────────────────────────────
export function getCheckoutUrl(
  tier: Exclude<PlanTier, 'FREE'>,
  cycle: BillingCycle,
): Promise<CheckoutResponse> {
  return authJson<CheckoutResponse>(
    `/payments/checkout?tier=${tier}&cycle=${cycle}`,
    {},
    'Could not start checkout',
  )
}

/** Checkout for a single credit pack — a one-off payment, no subscription. */
export function getCreditCheckoutUrl(packId: string): Promise<CreditCheckoutResponse> {
  return authJson<CreditCheckoutResponse>(
    `/payments/checkout/credits?pack=${encodeURIComponent(packId)}`,
    {},
    'Could not start checkout for this token pack',
  )
}

// ── Real-time minutes: Whop embedded checkout ───────────────────────────────
//
// The API creates a Whop checkout session tagged with this account and the
// page mounts Whop's embedded checkout with it, so the buyer pays without
// leaving the site. Minutes are credited only by the Whop webhook; the page
// then polls getRealtimePaymentStatus until the server says so.

export interface RealtimeCheckout {
  provider: 'whop'
  /** `ch_…`: what <Checkout checkoutConfiguration> opens. */
  checkoutConfigurationId: string
  planId: string
  environment: 'production' | 'sandbox'
  packId: string
  minutes?: number
  priceCents: number
  currency: string
}

export interface RealtimePaymentStatus {
  /** True once the webhook has credited it. Show success only then. */
  credited: boolean
  status: 'processing' | 'credited' | 'refunded'
  secondsGranted: number
  /** The real-time balance right now, in seconds. */
  realtimeSeconds: number
}

export function getRealtimeCheckout(packId: string): Promise<RealtimeCheckout> {
  return authJson<RealtimeCheckout>(
    `/realtime/checkout?pack=${encodeURIComponent(packId)}`,
    {},
    'Could not open the checkout for these minutes',
  )
}

export interface OctoOptions { configured: boolean; test: boolean | null; currency: 'USD'; realtime: { minTokens: number; maxTokens: number; stepTokens: number; centsPerToken: number } }
export interface OctoCheckout { orderId: string; checkoutUrl: string; amountCents: number; currency: 'USD'; test: boolean }
export interface OctoStatus { status: 'PENDING' | 'PAID' | 'CANCELED'; wallet: 'REALTIME' | 'DUB'; tokens: number; test: boolean }

export function getOctoOptions(): Promise<OctoOptions> {
  return authJson('/payments/octo/options', {}, 'Could not load credit checkout')
}
export function createOctoCheckout(body: { wallet: 'REALTIME' | 'DUB'; tokens?: number; packId?: string; promoCode?: string }): Promise<OctoCheckout> {
  return authJson('/payments/octo/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, 'Credit checkout is unavailable right now')
}
export function getOctoOrder(id: string): Promise<OctoStatus> {
  return authJson(`/payments/octo/orders/${encodeURIComponent(id)}`, {}, 'Could not confirm payment')
}

export function getRealtimePaymentStatus(paymentId: string): Promise<RealtimePaymentStatus> {
  return authJson<RealtimePaymentStatus>(
    `/realtime/payments/${encodeURIComponent(paymentId)}`,
    {},
    'Could not check the payment',
  )
}

// ── Subscription ────────────────────────────────────────────────────────────
export function getSubscription(): Promise<{ subscription: Subscription | null }> {
  return authJson('/payments/subscription', {}, 'Could not load subscription')
}

export async function cancelSubscription(): Promise<{ subscription: Subscription; message: string }> {
  const res = await authJson<{ subscription: Subscription; message: string }>(
    '/payments/subscription/cancel',
    { method: 'POST' },
    'Could not cancel subscription',
  )
  notifyCreditsChanged()
  return res
}

/**
 * The claim. Ask the API to credit this account's paid Lemon Squeezy orders.
 *
 * Takes no input on purpose: LS's return trip carries no order id, and nothing
 * the browser could send would be trusted anyway. The API asks LS for the
 * orders filed under this account's email and credits each new one, once.
 * The server also does this on its own every few minutes after a checkout is
 * opened, so this call only makes it instant — it is not the only chance.
 */
export function claimPurchases(): Promise<ClaimResponse> {
  return authJson<ClaimResponse>(
    '/payments/claim',
    { method: 'POST' },
    'Could not confirm your payment',
  )
}

// ── Coming back from checkout ───────────────────────────────────────────────
// A buyer does not always land on /plans/success: they press Back, close the
// LS tab, or come back to a tab that was already open. So the moment a checkout
// is opened is remembered here, and while it is recent the app claims on its
// own whenever it is looked at again (see usePendingCheckoutClaim).
const CHECKOUT_KEY = 'th:checkout-started'
const CHECKOUT_WATCH_MS = 30 * 60_000

export function markCheckoutStarted(): void {
  try {
    localStorage.setItem(CHECKOUT_KEY, String(Date.now()))
  } catch {
    /* private mode — the success page and the server still credit it */
  }
}

export function clearCheckoutStarted(): void {
  try {
    localStorage.removeItem(CHECKOUT_KEY)
  } catch {
    /* nothing to clear */
  }
}

/** When the pending checkout was opened, or null when there is none (or it is older than half an hour). */
export function checkoutStartedAt(): number | null {
  try {
    const at = Number(localStorage.getItem(CHECKOUT_KEY))
    if (!at) return null
    if (Date.now() - at > CHECKOUT_WATCH_MS) {
      localStorage.removeItem(CHECKOUT_KEY)
      return null
    }
    return at
  } catch {
    return null
  }
}

// ── Credits & history ───────────────────────────────────────────────────────
export function getCredits(page = 1, limit = 20, wallet: Wallet = 'dub'): Promise<CreditsResponse> {
  return authJson<CreditsResponse>(
    `/payments/credits?page=${page}&limit=${limit}&wallet=${wallet}`,
    {},
    wallet === 'realtime' ? 'Could not load real-time minutes' : 'Could not load tokens',
  )
}

export function getBalance(): Promise<Balances> {
  return authJson<Balances>('/payments/balance', {}, 'Could not load your balances')
}

export function getHistory(page = 1, limit = 20): Promise<HistoryResponse> {
  return authJson<HistoryResponse>(
    `/payments/history?page=${page}&limit=${limit}`,
    {},
    'Could not load payment history',
  )
}

// ── Plan features ───────────────────────────────────────────────────────────
/** GET /v1/payments/entitlements — this account's tier and what it unlocks. */
export function getEntitlements(): Promise<EntitlementsResponse> {
  return authJson<EntitlementsResponse>(
    '/payments/entitlements',
    {},
    'Could not load your plan',
  )
}

// ── The free-dub / credit gate ──────────────────────────────────────────────
export function canDub(
  durationSeconds: number,
  quality: string,
  features: DubFeatures = {},
): Promise<CanDubResult> {
  return authJson<CanDubResult>(
    '/payments/can-dub',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationSeconds, quality, ...features }),
    },
    'Could not verify your tokens',
  )
}

export async function commitDub(
  jobId: string,
  durationSeconds: number,
  quality: string,
  features: DubFeatures = {},
): Promise<CommitDubResult> {
  const res = await authJson<CommitDubResult>(
    '/payments/commit-dub',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, durationSeconds, quality, ...features }),
    },
    'Could not charge the dub',
  )
  notifyCreditsChanged()
  return res
}
