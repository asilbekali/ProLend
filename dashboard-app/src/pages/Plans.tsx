// Plans & billing (04).
//
// The whole page is the real billing API (NestJS, /v1/payments): prices, credit
// grants, the free-dub allowance and the per-quality tariff all come from
// GET /payments/plans, the subscription and payment rows from the user's own
// account. Checkout is a Lemon Squeezy share link — the API hands back the
// link with this user's email prefilled, and we hand the browser over, so card
// data never touches this origin and no payment key is shipped at all.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import Page from "../components/Page";
import AnimatedNumber from "../components/AnimatedNumber";
import MagneticButton from "../components/MagneticButton";
import { usePointerSpotlight } from "../hooks/usePointerSpotlight";
import Toast from "../components/Toast";
import { EASE_ENTRANCE, rise, stagger } from "../lib/motion";
import { useWallet } from "../lib/wallet";
import { fmtClock } from "../lib/balance-format";
import {
  useCancelSubscription,
  useCheckout,
  useCreditPacks,
  useHistory,
  usePlans,
  useSubscription,
} from "../lib/queries";
import { checkoutUnavailableReason, unbuyablePlans } from "../lib/lemonsqueezy";
import { WhopCheckoutModal } from "../components/WhopCheckoutModal";
import {
  PLAN_TIER_NAMES,
  creditsForMinutes,
  isRealtimePack,
  markCheckoutStarted,
  getOctoOptions,
  createOctoCheckout,
  getOctoOrder,
  notifyCreditsChanged,
  packFor,
} from "../lib/payments-api";
import type {
  BillingCycle,
  CheckoutInfo,
  CreditPack,
  CreditPacksResponse,
  PaymentRow,
  PlansResponse,
  PlanTier,
  ServerPlan,
  Subscription,
} from "../lib/payments-api";

// The two cycles the API sells. Weekly billing was retired: the plan rows,
// the products and the BillingCycle value are all gone.
type Cycle = "monthly" | "yearly";
const CYCLES: {
  key: Cycle;
  label: string;
  suffix: string;
  per: string;
  api: BillingCycle;
}[] = [
  {
    key: "monthly",
    label: "Monthly",
    suffix: "/mo",
    per: "month",
    api: "MONTHLY",
  },
  { key: "yearly", label: "Yearly", suffix: "/yr", per: "year", api: "YEARLY" },
];

// UI tier assembled from the server's Plan rows (one row per tier×cycle).
interface UiTier {
  tier: PlanTier;
  name: string;
  highlight: boolean;
  features: string[];
  prices: Record<Cycle, number>; // dollars
  /** Credits the whole billing period is worth, per cycle. */
  credits: Record<Cycle, number>;
  /** Credits in one allocation — differs from `credits` only for yearly. */
  perGrant: Record<Cycle, number>;
  /** Allocations per period: 1 for monthly, 12 for yearly. */
  grants: Record<Cycle, number>;
  /**
   * Set when the tier exists at exactly one cycle (FREE, which is only sold
   * monthly). Its credits are quoted against this rather than whatever the
   * cycle switch says, so Free never reads as "60 credits / year".
   */
  fixedCycle?: Cycle;
}

// What each tier unlocks. This is product copy, not data — the numbers beside
// it (price, credits, limits) are always read from the API.
//
// Must agree with api/src/payment/plan-features.ts, which is what can-dub
// actually enforces. STUDIO is the stored tier; customers see "Studio Max".
const TIER_META: {
  tier: PlanTier;
  name: string;
  highlight: boolean;
  features: string[];
}[] = [
  {
    tier: "FREE",
    name: "Free",
    highlight: false,
    features: [
      "Dub into Turkic languages",
      "Their voice, spoken natively",
      "Fast & Balanced quality",
      "Standard queue",
    ],
  },
  {
    tier: "PRO",
    name: "Pro",
    highlight: true,
    features: [
      "Every language",
      "All voice modes + custom voice",
      "Keep background music & effects",
      "Priority queue",
    ],
  },
  {
    tier: "STUDIO",
    name: "Studio Max",
    highlight: false,
    features: [
      "Everything in Pro",
      "Lip sync",
      "Studio quality — highest fidelity",
      "Email support",
    ],
  },
];

// The "Compare all plans" rows: Free / Pro / Studio Max, in TIER_META order.
const COMPARE_ROWS: { feature: string; values: (string | boolean)[] }[] = [
  { feature: "Target languages", values: ["Turkic", "All", "All"] },
  { feature: "Voice modes", values: ["1", "3", "3"] },
  { feature: "Custom reference voice", values: [false, true, true] },
  { feature: "Keep background music & effects", values: [false, true, true] },
  { feature: "Fast & Balanced quality", values: [true, true, true] },
  // Must agree with backend/app/pipeline/plan_models.py.
  { feature: "Speech recognition", values: ["Standard", "Enhanced", "Best"] },
  { feature: "AI translation polish", values: [false, true, true] },
  { feature: "Studio quality", values: [false, false, true] },
  { feature: "Lip sync", values: [false, false, true] },
  { feature: "Priority queue", values: [false, true, true] },
];

const CYCLE_KEYS: Cycle[] = ["monthly", "yearly"];

function byCycle<T>(pick: (c: Cycle) => T): Record<Cycle, T> {
  return { monthly: pick("monthly"), yearly: pick("yearly") };
}

/**
 * Credit figures for one plan row, from whatever the server actually sent.
 *
 * Deliberately paranoid about missing and non-numeric fields: an API deployed
 * before `grantsPerPeriod` existed omits it, and `creditsGranted * undefined`
 * is NaN — which then propagates through toLocaleString() and puts "NaN
 * credits / month" on every pricing card. A number the user reads as a promise
 * about what they are buying must degrade to a real number, never to NaN.
 * `Number(x) || fallback` catches undefined, null and NaN in one step.
 */
function creditsOf(row: ServerPlan | undefined): {
  perGrant: number;
  grants: number;
  total: number;
} {
  const perGrant = Number(row?.creditsGranted) || 0;
  const grants = Number(row?.grantsPerPeriod) || 1;
  return { perGrant, grants, total: perGrant * grants };
}

// The Free tier's grant, fixed here rather than read from the API: 20 tokens,
// enough for the five free minutes.
const FREE_TOKENS = 20;

function buildTiers(plans: ServerPlan[]): UiTier[] {
  return TIER_META.map((m) => {
    // FREE only has a MONTHLY row — there is nothing to buy yearly — so fall
    // back to it and the tier still renders under every switch.
    const rowFor = (c: Cycle): ServerPlan | undefined => {
      const api = CYCLES.find((x) => x.key === c)!.api;
      return (
        plans.find((p) => p.tier === m.tier && p.cycle === api) ??
        (m.tier === "FREE"
          ? plans.find((p) => p.tier === "FREE" && p.cycle === "MONTHLY")
          : undefined)
      );
    };

    const free = m.tier === "FREE";
    return {
      tier: m.tier,
      name: m.name,
      highlight: m.highlight,
      features: m.features,
      prices: byCycle((c) => (Number(rowFor(c)?.priceCents) || 0) / 100),
      // Every cycle reads its OWN plan row. Reading the monthly row for both
      // was why monthly and yearly advertised the same number of credits.
      perGrant: byCycle((c) => (free ? FREE_TOKENS : creditsOf(rowFor(c)).perGrant)),
      grants: byCycle((c) => (free ? 1 : creditsOf(rowFor(c)).grants)),
      credits: byCycle((c) => (free ? FREE_TOKENS : creditsOf(rowFor(c)).total)),
      fixedCycle: m.tier === "FREE" ? ("monthly" as Cycle) : undefined,
    };
  });
}

export default function Plans() {
  const {
    balance,
    planInfo,
    realtimeSeconds,
    realtimeTrialSecondsLeft,
    realtimeUnlimited,
  } = useWallet();
  const { hash } = useLocation();

  const plansQuery = usePlans();
  const packsQuery = useCreditPacks();
  const subscriptionQuery = useSubscription();
  const historyQuery = useHistory(1, 10);
  const checkout = useCheckout();
  const cancel = useCancelSubscription();
  const octo = useQuery({ queryKey: ['payments', 'octo-options'], queryFn: getOctoOptions, retry: false });
  const octoAvailable = octo.data?.configured === true;

  const [cycle, setCycle] = useState<Cycle>("monthly");
  const [showCompare, setShowCompare] = useState(false);
  // Phones show one plan card at a time; desktop shows all three side by side.
  const [mobileTier, setMobileTier] = useState<PlanTier>("PRO");
  const [toast, setToast] = useState<{ id: number; msg: string } | null>(null);
  const [buyingStudioPack, setBuyingStudioPack] = useState<string | null>(null);
  const [checkingOcto, setCheckingOcto] = useState(false);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('octo');
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    setCheckingOcto(true);
    async function check() {
      try {
        const result = await getOctoOrder(id!);
        if (stopped) return;
        if (result.status === 'PAID' || result.status === 'CANCELED') {
          const params = new URLSearchParams(window.location.search);
          params.delete('octo');
          const query = params.toString();
          window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
          setCheckingOcto(false);
          if (result.status === 'PAID') notifyCreditsChanged();
          setToast({ id: Date.now(), msg: result.status === 'CANCELED' ? 'Payment was canceled. No credits were added.' : result.test ? 'Test credits added. No payment was taken.' : `${result.tokens.toLocaleString()} credits added.` });
          return;
        }
      } catch { /* A network interruption does not mean the payment failed. */ }
      if (stopped) return;
      if (++attempts >= 30) {
        setCheckingOcto(false);
        setToast({ id: Date.now(), msg: 'Payment is still being confirmed. Your credits will appear when it is verified.' });
        return;
      }
      timer = setTimeout(() => void check(), 4000);
    }
    void check();
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }, []);
  // Back from a 3-D Secure / bank page: Whop appends ?payment=pay_…&status=….
  const [resumePayment, setResumePayment] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("whop") !== "return") return;
    const payment = q.get("payment");
    const status = q.get("status");
    if (status === "succeeded" && payment?.startsWith("pay_")) {
      setResumePayment(payment);
    } else if (status === "failed" || status === "canceled") {
      setToast({
        id: Date.now(),
        msg:
          status === "failed"
            ? "The payment did not go through. Nothing was charged; you can try again."
            : "The payment was cancelled. Nothing was charged.",
      });
    }
    // Drop the query so a reload does not replay it.
    window.history.replaceState(null, "", `${window.location.pathname}#realtime`);
  }, []);

  // Which kind of balance the page is selling. Only one is on screen at a
  // time, so nobody buys real-time minutes while meaning to buy dubbing
  // tokens (or the reverse). /plans#tokens and /plans#realtime, where every
  // "top up" link in the app points, choose it.
  const [kind, setKind] = useState<BuyKind>(
    hash === "#realtime" ? "realtime" : "dub",
  );
  useEffect(() => {
    if (hash === "#realtime") setKind("realtime");
    else if (hash === "#tokens") setKind("dub");
  }, [hash]);
  function chooseKind(next: BuyKind) {
    setKind(next);
    // Keep the URL shareable without adding a history entry per click.
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}${next === "realtime" ? "#realtime" : "#tokens"}`,
    );
  }

  // The sections render after their queries, so scroll once the catalog is in.
  useEffect(() => {
    if (hash !== "#tokens" && hash !== "#realtime") return;
    if (!plansQuery.data || !packsQuery.data) return;
    document
      .getElementById("buy-type")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [hash, plansQuery.data, packsQuery.data]);

  const tiers = plansQuery.data ? buildTiers(plansQuery.data.plans) : [];
  const subscription = subscriptionQuery.data?.subscription ?? null;
  const history = historyQuery.data?.items ?? [];
  const octoPacks = packsQuery.data ? { ...packsQuery.data, packs: packsQuery.data.packs.map((pack) => isRealtimePack(pack) ? pack : { ...pack, available: octoAvailable && packsQuery.data!.fromServer }) } : undefined;

  // Whether money can move is the server's answer, not a guess from a
  // build-time key: only the API knows which checkout links are configured and
  // whether it holds the LS key that lets a purchase be confirmed at all.
  const checkoutInfo: CheckoutInfo | undefined = plansQuery.data?.checkout;
  const checkoutBlocked = checkoutUnavailableReason(checkoutInfo);
  const missingProducts = unbuyablePlans(checkoutInfo);

  const activeTier: PlanTier =
    subscription && subscription.status === "ACTIVE"
      ? (subscription.plan?.tier ?? "FREE")
      : "FREE";
  const activeCycle = subscription?.plan?.cycle;

  // Hand the browser to Lemon Squeezy. LS owns the whole payment UI — there is no
  // client-side SDK to load, and nothing in this bundle decides what a purchase
  // grants: the API matches the paid order's variant, and the credits are
  // settled on the way back by /plans/success (or by the server's own poll).
  async function startCheckout(t: UiTier) {
    if (t.tier === "FREE" || checkoutBlocked) return;
    try {
      const api = CYCLES.find((c) => c.key === cycle)!.api;
      const { url } = await checkout.mutateAsync({
        tier: t.tier as Exclude<PlanTier, "FREE">,
        cycle: api,
      });
      markCheckoutStarted();
      window.location.href = url;
    } catch (e) {
      setToast({
        id: Date.now(),
        msg: e instanceof Error ? e.message : "Could not start checkout",
      });
    }
  }

  // Octo hosts the card form; the account API sets the amount and wallet.
  async function buyCredits(packId: string) {
    if (!octoAvailable || buyingStudioPack) return;
    setBuyingStudioPack(packId);
    try {
      const result = await createOctoCheckout({ wallet: 'DUB', packId });
      window.location.assign(result.checkoutUrl);
    } catch (e) {
      setToast({
        id: Date.now(),
        msg: e instanceof Error ? e.message : "Could not start checkout",
      });
      setBuyingStudioPack(null);
    }
  }

  async function onCancel() {
    try {
      const res = await cancel.mutateAsync();
      setToast({ id: Date.now(), msg: res.message });
    } catch (e) {
      setToast({
        id: Date.now(),
        msg: e instanceof Error ? e.message : "Could not cancel",
      });
    }
  }

  function isCurrent(t: UiTier): boolean {
    if (t.tier === "FREE") return activeTier === "FREE";
    const api = CYCLES.find((c) => c.key === cycle)!.api;
    return t.tier === activeTier && activeCycle === api;
  }

  return (
    <Page className="space-y-6 pb-4 sm:space-y-8">
      {checkingOcto && <p role="status" className="rounded-card border border-subtle p-4 text-sm text-secondary">Confirming your payment…</p>}
      {!octo.isPending && !octoAvailable && <p className="rounded-card border border-subtle p-4 text-sm text-secondary">Credit checkout is not available yet. Your existing balances remain available.</p>}
      {/* A test-mode build takes fake cards and grants real credits in your
          database. Never let that be a surprise. */}

      {kind === "dub" && checkoutBlocked && (
        <div className="rounded-card border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
          <strong className="font-medium">Subscriptions are unavailable.</strong>{" "}
          {checkoutBlocked}
        </div>
      )}
      {/* Some plans buyable, others not: say which, so the disabled button on
          one card is explained instead of reading as a bug. */}
      {kind === "dub" && !checkoutBlocked && missingProducts.length > 0 && (
        <div className="rounded-card border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">
          <strong className="font-medium">
            Not every plan is on sale yet.
          </strong>{" "}
            Checkout is currently unavailable for{" "}
          {missingProducts.join(", ")}.
        </div>
      )}

      {/* ── Choose what to buy, before any price is shown ──────────────── */}
      <BuyKindSwitch
        kind={kind}
        onChange={chooseKind}
        tokens={balance}
        realtimeSeconds={realtimeSeconds}
        trialLeft={realtimeTrialSecondsLeft}
        unlimited={realtimeUnlimited}
      />

      {/* ── SECTION A · AI-dubbing tokens: plans, then packs ────────────── */}
      {/* Hidden, not unmounted, so the estimator keeps its place when the
          buyer flips back and forth. */}
      <motion.section
        id="tokens"
        hidden={kind !== "dub"}
        initial="hidden"
        animate="show"
        className="scroll-mt-6 space-y-6"
      >
        <motion.div variants={rise}>
          <WalletHeading
            mark="AI dubbing tokens"
            title="Plans and token packs"
            can="Studio dubbing, text to speech, speech edits and re-dubs."
            cannot="Real-time dubbing. Tokens never pay for live minutes."
          />
        </motion.div>
        <motion.div variants={rise}>
          <CycleSwitch cycle={cycle} onChange={setCycle} />
        </motion.div>

        {plansQuery.isError ? (
          <div className="card grid min-h-[200px] place-items-center p-8 text-center">
            <div>
              <div className="font-mono text-base font-medium text-primary">
                Couldn't load plans
              </div>
              <p className="mx-auto mt-1.5 max-w-xs text-sm text-secondary">
                {plansQuery.error instanceof Error
                  ? plansQuery.error.message
                  : "The billing API did not respond."}
              </p>
              <button
                onClick={() => void plansQuery.refetch()}
                className="btn-ghost focusable mt-4 px-5 py-2 font-mono text-sm"
              >
                Retry
              </button>
            </div>
          </div>
        ) : (
          <>
            {tiers.length > 0 && (
              <div
                role="tablist"
                aria-label="Plan"
                className="flex gap-1 rounded-control border border-subtle bg-sunken p-1 md:hidden"
              >
                {tiers.map((t) => (
                  <button
                    key={t.tier}
                    type="button"
                    role="tab"
                    aria-selected={mobileTier === t.tier}
                    onClick={() => setMobileTier(t.tier)}
                    className={`focusable min-h-[44px] flex-1 rounded-[8px] text-sm font-medium transition-colors ${
                      mobileTier === t.tier
                        ? "bg-surface text-primary shadow-[var(--shadow-sm)]"
                        : "text-muted"
                    }`}
                  >
                    {t.name}
                    {isCurrent(t) && (
                      <span className="ml-1 text-[11px] text-muted">
                        · yours
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            <motion.div
              variants={stagger}
              className="grid grid-cols-1 gap-6 md:grid-cols-3"
            >
              {tiers.length === 0
                ? Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="card shimmer h-96" />
                  ))
                : tiers.map((t) => (
                    <TierCard
                      key={t.tier}
                      tier={t}
                      cycle={cycle}
                      current={isCurrent(t)}
                      busy={
                        checkout.isPending &&
                        checkout.variables?.tier === t.tier
                      }
                      disabled={!!checkoutBlocked}
                      onSelect={() => void startCheckout(t)}
                      mobileHidden={t.tier !== mobileTier}
                    />
                  ))}
            </motion.div>
          </>
        )}

        {plansQuery.data && (
          <motion.div variants={rise}>
            <CompareDisclosure
              open={showCompare}
              onToggle={() => setShowCompare((v) => !v)}
              tiers={tiers}
              catalog={plansQuery.data}
            />
          </motion.div>
        )}

        <motion.div variants={rise}>
          <TopUpSection
            catalog={octoPacks}
            busyPackId={buyingStudioPack}
            disabled={!octoAvailable || !packsQuery.data?.fromServer}
            onBuy={(packId) => void buyCredits(packId)}
          />
        </motion.div>
      </motion.section>

      {/* ── SECTION A2 · Real-time dubbing minutes ─────────────────────── */}
      <motion.section
        id="realtime"
        hidden={kind !== "realtime"}
        initial="hidden"
        animate="show"
        className="scroll-mt-6 space-y-4"
      >
        <motion.div variants={rise}>
          <WalletHeading
            mark="Real-time dubbing minutes"
            title="Real-time credits"
            can="Real-time dubbing on the Realtime page and in the Chrome extension."
            cannot="Studio dubbing. These balances are separate."
          />
        </motion.div>
        <motion.div variants={rise}>
          <RealtimeSection
            secondsLeft={realtimeSeconds}
            trialLeft={realtimeTrialSecondsLeft}
            unlimited={realtimeUnlimited}
            configured={octoAvailable}
            test={octo.data?.test === true}
            pricing={octo.data?.realtime}
          />
        </motion.div>
      </motion.section>

      <WhopCheckoutModal
        packId={null}
        resumePaymentId={resumePayment}
        onClose={() => {
          setResumePayment(null);
        }}
      />

      {/* ── SECTION B · Balance, subscription & history ─────────────────── */}
      <motion.section initial="hidden" animate="show" className="space-y-6">
        <motion.div variants={rise}>
          <BalanceCard
            balance={balance}
            allowance={planInfo.creditsGranted}
            planName={planInfo.name}
            realtimeSeconds={realtimeSeconds}
            trialLeft={realtimeTrialSecondsLeft}
            unlimited={realtimeUnlimited}
          />
        </motion.div>

        <motion.div variants={rise}>
          <SubscriptionCard
            subscription={subscription}
            canceling={cancel.isPending}
            onCancel={() => void onCancel()}
          />
        </motion.div>

        {history.length > 0 && (
          <motion.div variants={rise}>
            <HistoryCard rows={history} />
          </motion.div>
        )}

        <CheckoutFooter live={checkoutInfo?.mode === "live"} />
      </motion.section>

      <AnimatePresence>
        {toast && (
          <Toast
            key={toast.id}
            message={toast.msg}
            onDone={() => setToast(null)}
          />
        )}
      </AnimatePresence>
    </Page>
  );
}

/* ── Cycle switcher ─────────────────────────────────────────────────────── */

function CycleSwitch({
  cycle,
  onChange,
}: {
  cycle: Cycle;
  onChange: (c: Cycle) => void;
}) {
  return (
    <div className="mx-auto w-full max-w-[420px]">
      <LayoutGroup id="cycle">
        <div className="flex rounded-control border border-subtle bg-sunken p-1">
          {CYCLES.map((c) => (
            <button
              key={c.key}
              onClick={() => onChange(c.key)}
              className="focusable relative flex-1 rounded-[8px] px-3 py-2 text-center"
            >
              {cycle === c.key && (
                <motion.span
                  layoutId="cycle-pill"
                  transition={{ type: "spring", stiffness: 400, damping: 32 }}
                  className="absolute inset-0 rounded-[8px] bg-brand/15 shadow-[inset_0_0_0_1px_rgb(var(--c-brand-500)/0.4)]"
                />
              )}
              <span
                className={`relative z-10 flex items-center justify-center gap-1.5 font-mono text-xs font-medium ${cycle === c.key ? "text-brand" : "text-muted hover:text-secondary"}`}
              >
                {c.label}
              </span>
            </button>
          ))}
        </div>
      </LayoutGroup>
      <p className="mt-1.5 text-center font-mono text-[10px] text-muted">
        {cycle === "yearly"
          ? "Billed once a year"
          : "Billed every month · cancel anytime"}
      </p>
    </div>
  );
}

/* ── Tier card ──────────────────────────────────────────────────────────── */

function TierCard({
  tier,
  cycle,
  current,
  busy,
  disabled,
  onSelect,
  mobileHidden,
}: {
  tier: UiTier;
  cycle: Cycle;
  current: boolean;
  busy: boolean;
  disabled: boolean;
  onSelect: () => void;
  /** Not the plan picked in the phone-only switcher above the grid. */
  mobileHidden?: boolean;
}) {
  const featured = tier.highlight;
  const price = tier.prices[cycle];
  const meta = CYCLES.find((c) => c.key === cycle)!;
  const suffix = meta.suffix;
  const perMonthYear =
    cycle === "yearly" && price > 0 ? (price / 12).toFixed(2) : null;
  const isFree = tier.tier === "FREE";

  // Yearly is billed once but the credits arrive a month at a time, so show
  // both numbers — the headline total and what actually lands each month.
  const creditCycle = tier.fixedCycle ?? cycle;
  const creditPer = CYCLES.find((c) => c.key === creditCycle)!.per;
  const grants = tier.grants[creditCycle];
  const dripNote =
    grants > 1
      ? `${tier.perGrant[creditCycle].toLocaleString()} tokens added every month`
      : null;

  const spot = usePointerSpotlight<HTMLDivElement>();
  const label = current
    ? "Current plan"
    : busy
      ? "Redirecting…"
      : isFree
        ? "Free plan"
        : disabled
          ? "Unavailable"
          : `Choose ${tier.name}`;

  return (
    <motion.div
      ref={spot.ref}
      onPointerEnter={spot.onPointerEnter}
      onPointerMove={spot.onPointerMove}
      variants={rise}
      whileHover={{ y: -3 }}
      transition={{ type: "spring", stiffness: 380, damping: 26 }}
      className={`card spotlight sheen relative flex-col p-5 md:p-6 ${mobileHidden ? "hidden md:flex" : "flex"} ${
        featured ? "border-brand/45" : ""
      } ${current ? "ring-1 ring-brand" : ""}`}
    >
      <div className="above flex items-center justify-between">
        <span className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
          {tier.name}
        </span>
        {featured && (
          <span className="rounded-pill bg-brand/12 px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wide text-brand">
            Popular
          </span>
        )}
      </div>

      <div className="mt-4 flex items-baseline gap-1">
        <span className="font-display text-[2.75rem] leading-none text-primary">
          $<AnimatedNumber value={price} />
        </span>
        <span className="font-mono text-sm text-muted">{suffix}</span>
      </div>
      <div className="h-4">
        <AnimatePresence mode="wait">
          {perMonthYear && (
            <motion.p
              key={perMonthYear}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.25 }}
              className="font-mono text-[11px] text-muted"
            >
              ${perMonthYear} / month billed yearly
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      <div className="mt-3 text-sm text-secondary">
        <span className="font-mono text-primary">
          {tier.credits[creditCycle].toLocaleString()}
        </span>{" "}
        AI-dubbing tokens / {creditPer}
      </div>
      <div className="h-4">
        {dripNote && (
          <p className="font-mono text-[11px] text-muted">{dripNote}</p>
        )}
      </div>

      <div className="mt-5 flex-1">
        <ul className="space-y-2.5">
          {tier.features.map((f) => (
            <li
              key={f}
              className="flex items-start gap-2 text-sm text-secondary"
            >
              <svg
                viewBox="0 0 24 24"
                className="mt-0.5 h-4 w-4 shrink-0 text-brand"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 6 9 17l-5-5" />
              </svg>
              {f}
            </li>
          ))}
        </ul>
      </div>

      <MagneticButton
        onClick={onSelect}
        disabled={current || busy || isFree || disabled}
        className={`focusable above mt-6 w-full rounded-control py-3 font-mono text-sm font-medium transition-colors disabled:cursor-default ${
          current || isFree || disabled
            ? "border border-subtle bg-sunken text-muted"
            : "btn-primary"
        }`}
      >
        {label}
      </MagneticButton>
    </motion.div>
  );
}

/* ── Pay as you go ──────────────────────────────────────────────────────── */

const EST_QUALITIES = [
  { key: "fast", label: "Fast" },
  { key: "balanced", label: "Balanced" },
  { key: "studio", label: "Studio" },
];

/**
 * Credits bought outright, for the person who has one video and no interest in
 * a subscription.
 *
 * The estimator is the point of the section: "how long is your clip" answers
 * "how many credits" answers "which pack", in one motion. A pack alone means
 * nothing to someone who has never bought credits before — 240 of something is
 * not a quantity anyone can picture.
 */
function TopUpSection({
  catalog,
  busyPackId,
  disabled,
  onBuy,
}: {
  catalog: CreditPacksResponse | undefined;
  busyPackId: string | null;
  disabled: boolean;
  onBuy: (packId: string) => void;
}) {
  const [minutes, setMinutes] = useState(4.5);
  const [quality, setQuality] = useState("balanced");

  if (!catalog) {
    return (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <div className="card shimmer h-72" />
        <div className="card shimmer h-72" />
      </div>
    );
  }

  // Token packs only. Real-time packs are another wallet, sold below.
  const packs = catalog.packs
    .filter((p) => !isRealtimePack(p))
    .sort((a, b) => a.credits - b.credits);
  const needed = creditsForMinutes(minutes, quality, catalog);
  const recommended = packFor(needed, packs);
  // packFor settles for the largest pack when none is big enough.
  const packsNeeded = recommended ? Math.ceil(needed / recommended.credits) : 1;

  return (
    <div className="space-y-4">
      <div>
        <SectionMark>Pay as you go</SectionMark>
        <h3 className="mt-1.5 font-mono text-lg font-medium text-primary">
          Token packs, no subscription
        </h3>
        <p className="mt-1 text-sm text-secondary">
          Tokens never expire and only pay for AI dubbing.
        </p>
      </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          {/* Estimator */}
          <div className="card flex flex-col p-6">
            <SectionMark>How many do I need?</SectionMark>

            <div className="mt-4 flex items-baseline gap-1.5">
              <span className="font-mono text-4xl font-medium text-primary">
                {fmtMinutes(minutes)}
              </span>
              <span className="font-mono text-sm text-muted">min of video</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={60}
              step={0.5}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
              aria-label="Length of your clip in minutes"
              className="calc-slider focusable mt-3 h-11 w-full cursor-pointer"
            />
            <div className="-mt-1 flex justify-between font-mono text-[10px] text-muted">
              <span>30s</span>
              <span>60 min</span>
            </div>

            <div className="mt-4 flex rounded-control border border-subtle bg-sunken p-1">
              {EST_QUALITIES.map((q) => (
                <button
                  key={q.key}
                  onClick={() => setQuality(q.key)}
                  className="focusable relative flex-1 rounded-[8px] px-3 py-2 font-mono text-xs font-medium transition-colors"
                >
                  {quality === q.key && (
                    <motion.span
                      layoutId="est-quality-pill"
                      transition={{ type: "spring", stiffness: 400, damping: 32 }}
                      className="absolute inset-0 rounded-[8px] bg-brand/15 shadow-[inset_0_0_0_1px_rgb(var(--c-brand-500)/0.4)]"
                    />
                  )}
                  <span
                    className={`relative z-10 ${quality === q.key ? "text-brand" : "text-muted hover:text-secondary"}`}
                  >
                    {q.label}
                  </span>
                </button>
              ))}
            </div>

            <div className="mt-5 border-t border-subtle pt-4">
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-secondary">You need about</span>
                <span className="font-display text-[1.75rem] text-primary">
                  <AnimatedNumber value={needed} />{" "}
                  <span className="text-sm text-muted">tokens</span>
                </span>
              </div>
              {recommended && (
                <p className="mt-1.5 font-mono text-[11px] text-muted">
                  {packsNeeded > 1
                    ? `That is ${packsNeeded} of the`
                    : "Covered by the"}{" "}
                  {recommended.credits.toLocaleString()}-token pack ·{" "}
                  {fmtCents(recommended.priceCents, recommended.currency)}
                  {packsNeeded > 1 && " each"}
                </p>
              )}
            </div>

            {recommended && (
              <button
                onClick={() => onBuy(recommended.id)}
                disabled={disabled || busyPackId !== null}
                aria-label={`Buy ${recommended.credits.toLocaleString()} AI dubbing tokens for ${fmtCents(recommended.priceCents, recommended.currency)}`}
                // One line, always inside the pill: the label and the price
                // never wrap, and the label is short enough for the narrowest
                // card. This section only sells AI dubbing tokens.
                className="btn-primary focusable mt-4 flex w-full items-center justify-between gap-3 whitespace-nowrap px-5 py-3 font-mono text-sm disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busyPackId === recommended.id ? (
                  <span className="w-full text-center">Redirecting…</span>
                ) : disabled ? (
                  <span className="w-full text-center">Checkout unavailable</span>
                ) : (
                  <>
                    <span>Buy {recommended.credits.toLocaleString()} tokens</span>
                    <span>{fmtCents(recommended.priceCents, recommended.currency)}</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Packs */}
          <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
            {packs.map((p) => (
              <PackCard
                key={p.id}
                kind="dub"
                pack={p}
                amount={p.credits.toLocaleString()}
                unit="tokens"
                buys={`AI dubbing only · ≈ ${(p.credits / catalog.creditsPerMinute).toFixed(1)} min at Balanced`}
                rate={`$${(p.priceCents / 100 / p.credits).toFixed(3)} / token`}
                badge={recommended?.id === p.id ? "Your pick" : undefined}
                busy={busyPackId === p.id}
                // `available === false` is the server saying it has no LS
                // link or variant for this pack. Undefined means the fallback catalog,
                // which knows nothing either way — don't disable on that.
                disabled={
                  disabled || busyPackId !== null || p.available === false
                }
                unavailable={p.available === false}
                onBuy={() => onBuy(p.id)}
              />
            ))}
          </div>
        </div>
    </div>
  );
}

/** The two things this page sells. They are separate balances. */
type BuyKind = "dub" | "realtime";

/**
 * "What do you want to buy?" Two choices, each naming what it pays for and the
 * balance it tops up, so the type is picked before any price is on screen.
 */
function BuyKindSwitch({
  kind,
  onChange,
  tokens,
  realtimeSeconds,
  trialLeft,
  unlimited,
}: {
  kind: BuyKind;
  onChange: (k: BuyKind) => void;
  tokens: number;
  realtimeSeconds: number;
  trialLeft: number;
  unlimited: boolean;
}) {
  const options: { key: BuyKind; title: string; forWhat: string; have: string }[] = [
    {
      key: "dub",
      title: "AI dubbing tokens",
      forWhat: "For Studio dubbing, text to speech, speech edits and re-dubs.",
      have: `You have ${tokens.toLocaleString()} tokens`,
    },
    {
      key: "realtime",
      title: "Real-time dubbing minutes",
      forWhat: "For live dubbing on the Realtime page and in the Chrome extension.",
      have: unlimited
        ? "No limit on this account"
        : `You have ${fmtClock(realtimeSeconds)} min` +
          (trialLeft > 0 ? ` + ${fmtClock(trialLeft)} free minutes` : ""),
    },
  ];
  return (
    <section id="buy-type" className="scroll-mt-6">
      <SectionMark>What do you want to buy?</SectionMark>
      <div
        role="radiogroup"
        aria-label="What do you want to buy?"
        className="mt-2 grid gap-3 sm:grid-cols-2"
      >
        {options.map((o) => {
          const on = kind === o.key;
          return (
            <button
              key={o.key}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.key)}
              className={`card focusable flex items-start gap-3 p-4 text-left transition-opacity ${
                on ? "border-brand/45 ring-1 ring-brand/40" : "opacity-75 hover:opacity-100"
              }`}
            >
              <span
                aria-hidden
                className={`mt-1 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${
                  on ? "border-brand" : "border-strong"
                }`}
              >
                {on && <span className="h-2 w-2 rounded-full bg-brand" />}
              </span>
              <span className="min-w-0">
                <span
                  className={`block font-mono text-sm font-medium ${on ? "text-brand" : "text-primary"}`}
                >
                  {o.title}
                </span>
                <span className="mt-0.5 block text-[13px] text-secondary">{o.forWhat}</span>
                <span className="num mt-1.5 block font-mono text-[11px] text-muted">{o.have}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 font-mono text-[11px] text-muted">
        These are two separate balances. One can never pay for the other.
      </p>
    </section>
  );
}

/** The scope line at the top of each wallet's section: what it pays for, and what it never does. */
function WalletHeading({
  mark,
  title,
  can,
  cannot,
}: {
  mark: string;
  title: string;
  can: string;
  cannot: string;
}) {
  return (
    <div>
      <SectionMark>{mark}</SectionMark>
      <h2 className="mt-1.5 font-mono text-lg font-medium text-primary">
        {title}
      </h2>
      <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-3">
        <dt className="font-mono text-[11px] uppercase tracking-wide text-muted sm:pt-0.5">
          Pays for
        </dt>
        <dd className="text-secondary">{can}</dd>
        <dt className="font-mono text-[11px] uppercase tracking-wide text-muted sm:pt-0.5">
          Never pays for
        </dt>
        <dd className="text-secondary">{cannot}</dd>
      </dl>
    </div>
  );
}

/** Separate live-credit wallet, with hosted Octo checkout. */
function RealtimeSection({ secondsLeft, trialLeft, unlimited, configured, test, pricing }: {
  secondsLeft: number;
  trialLeft: number;
  unlimited: boolean;
  configured: boolean;
  test: boolean;
  pricing?: { minTokens: number; maxTokens: number; stepTokens: number; centsPerToken: number };
}) {
  const [tokens, setTokens] = useState('100');
  const [promoCode, setPromoCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const amount = Number(tokens);
  const min = pricing?.minTokens ?? 100, max = pricing?.maxTokens ?? 100000, step = pricing?.stepTokens ?? 10;
  const valid = Number.isInteger(amount) && amount >= min && amount <= max && amount % step === 0;
  async function checkout() {
    if (!configured || !valid || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await createOctoCheckout({ wallet: 'REALTIME', tokens: amount, ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}) });
      window.location.assign(result.checkoutUrl);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not open credit checkout.');
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <div className="inner flex flex-wrap items-baseline gap-x-6 gap-y-1 p-4 font-mono text-sm">
        <span className="text-secondary">Minutes left <span className="num text-primary">{unlimited ? 'No limit' : fmtClock(secondsLeft)}</span></span>
        {!unlimited && <span className="text-secondary">Free minutes left <span className="num text-primary">{fmtClock(trialLeft)}</span></span>}
      </div>
      <div className="card space-y-4 p-5 sm:p-6">
        <div><h3 className="text-base font-semibold text-primary">Real-time credits</h3>
          <p className="mt-2 text-sm text-secondary">{!configured ? 'Credit checkout is not available yet.' : test ? 'Test checkout: no real payment will be collected.' : 'Pay securely with Octo. Credits are added after payment is confirmed.'}</p></div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-secondary">Tokens
            <input className="field w-40 px-3 py-2 text-sm" type="number" min={min} max={max} step={step} value={tokens} disabled={!configured} onChange={(e) => setTokens(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-secondary">Promo code (optional)
            <input className="field w-40 px-3 py-2 text-sm" maxLength={32} value={promoCode} disabled={!configured} onChange={(e) => setPromoCode(e.target.value)} />
          </label>
          <button className="btn-primary focusable px-5 py-2.5 text-sm" type="button" disabled={!configured || !valid || busy} onClick={() => void checkout()}>{busy ? 'Opening…' : test ? 'Open test checkout' : 'Continue to checkout'}</button>
        </div>
        <p className="text-xs text-muted">{min.toLocaleString()}–{max.toLocaleString()} tokens in steps of {step}. Ten tokens equal one minute.{configured && valid && pricing ? ` $${(amount * pricing.centsPerToken / 100).toFixed(2)} before any promo.` : ''}</p>
        {message && <p role="alert" className="text-sm text-danger">{message}</p>}
      </div>
    </div>
  );
}

function PackCard({
  pack,
  amount,
  unit,
  buys,
  rate,
  badge,
  busy,
  disabled,
  unavailable,
  onBuy,
  kind,
}: {
  /** Which balance this pack fills. Named on the card and on its button. */
  kind: BuyKind;
  pack: CreditPack;
  /** The headline, e.g. "100" "tokens" or "10" "min live". */
  amount: string;
  unit: string;
  /** The line under it, e.g. "≈ 5.0 min at Balanced" or "200 tokens". */
  buys: string;
  /** Unit price beside the total, e.g. "$0.30 / min". */
  rate: string;
  /** Set on the one pack the section highlights. */
  badge?: string;
  busy: boolean;
  disabled: boolean;
  /** No payment link configured for this pack — the price is real, the button isn't. */
  unavailable?: boolean;
  onBuy: () => void;
}) {
  const spot = usePointerSpotlight<HTMLDivElement>();
  return (
    <motion.div
      ref={spot.ref}
      onPointerEnter={spot.onPointerEnter}
      onPointerMove={spot.onPointerMove}
      whileHover={{ y: -3 }}
      transition={{ type: "spring", stiffness: 380, damping: 26 }}
      className={`card spotlight sheen relative flex items-center gap-3 p-4 sm:flex-col sm:items-stretch sm:gap-0 sm:p-5 ${
        badge ? "border-brand/45 ring-1 ring-brand/40" : ""
      }`}
    >
      <div className="min-w-0 flex-1 sm:flex-none">
        {/* Inside the card, not hung over its top edge: `.sheen` clips its
          overflow, which cut an absolutely-positioned `-top-2` badge in half. */}
        <div className="above mb-1.5 font-mono text-[10px] font-medium uppercase tracking-wide text-muted">
          {kind === "realtime" ? "Real-time dubbing" : "AI dubbing"}
        </div>
        <div className="above flex items-start justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-medium text-primary">
              {amount}
            </span>
            <span className="font-mono text-xs text-muted">{unit}</span>
          </div>
          {badge && (
            <span className="shrink-0 rounded-pill bg-brand px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wide text-canvas">
              {badge}
            </span>
          )}
        </div>
        <div className="mt-1 font-mono text-[11px] text-muted">
          {buys}
        </div>
      </div>

      <div className="flex items-baseline gap-1.5 sm:mt-4">
        <span className="font-display text-[1.5rem] leading-none text-primary sm:text-[1.9rem]">
          {fmtCents(pack.priceCents, pack.currency)}
        </span>
        <span className="hidden font-mono text-[11px] text-muted sm:inline">
          · {rate}
        </span>
      </div>

      <MagneticButton
        onClick={onBuy}
        disabled={disabled}
        className={`focusable above min-h-[44px] shrink-0 whitespace-nowrap rounded-control px-4 py-2.5 font-mono text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:mt-4 sm:w-full ${
          badge ? "btn-primary" : "btn-ghost"
        }`}
      >
        {busy ? (
          "Redirecting…"
        ) : unavailable ? (
          "Not available yet"
        ) : (
          // The button says exactly what lands in the account.
          <>
            Buy
            <span className="hidden sm:inline">
              {kind === "realtime" ? " real-time" : " AI dubbing"}
            </span>
            {kind === "realtime" ? " minutes" : " tokens"}
          </>
        )}
      </MagneticButton>
    </motion.div>
  );
}

/* ── Comparison disclosure ──────────────────────────────────────────────── */

/**
 * Built entirely from the API response — prices, grants, the free-dub cap and
 * the per-quality tariff. It replaced a hand-written feature matrix that could
 * (and did) drift away from what the server actually charges.
 */
function CompareDisclosure({
  open,
  onToggle,
  tiers,
  catalog,
}: {
  open: boolean;
  onToggle: () => void;
  tiers: UiTier[];
  catalog: PlansResponse;
}) {
  // One credits row per cycle: the three grants genuinely differ, and a single
  // "credits per month" row could only ever be right for one of them.
  const rows: { feature: string; values: (string | boolean)[] }[] = [
    ...CYCLE_KEYS.map((c) => ({
      feature: `Tokens · ${CYCLES.find((x) => x.key === c)!.label.toLowerCase()}`,
      values: tiers.map((t) =>
        (t.fixedCycle && t.fixedCycle !== c) || t.credits[c] === 0
          ? "–"
          : t.credits[c].toLocaleString(),
      ),
    })),
    {
      feature: "Monthly price",
      values: tiers.map((t) => fmtPrice(t.prices.monthly)),
    },
    {
      feature: "Yearly price",
      values: tiers.map((t) => fmtPrice(t.prices.yearly)),
    },
    ...COMPARE_ROWS.map((r) => ({
      feature: r.feature,
      values: tiers.map(
        (t) => r.values[TIER_META.findIndex((m) => m.tier === t.tier)] ?? false,
      ),
    })),
  ];

  return (
    <div className="card overflow-hidden p-0">
      <button
        onClick={onToggle}
        className="focusable flex w-full items-center justify-between px-5 py-4 text-left"
      >
        <span className="font-mono text-sm font-medium text-primary">
          Compare all plans
        </span>
        <motion.svg
          viewBox="0 0 24 24"
          className="h-4 w-4 text-muted"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.25 }}
        >
          <path d="m6 9 6 6 6-6" />
        </motion.svg>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE_ENTRANCE }}
            className="overflow-hidden"
          >
            <div className="overflow-x-auto px-5 pb-5">
              <table className="w-full min-w-[520px] border-collapse">
                <thead>
                  <tr className="border-b border-subtle">
                    <th className="py-2 text-left font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
                      Feature
                    </th>
                    {tiers.map((t) => (
                      <th
                        key={t.tier}
                        className={`py-2 text-center font-mono text-[10px] font-medium uppercase tracking-[0.12em] ${
                          t.highlight
                            ? "bg-brand/[0.05] text-brand"
                            : "text-muted"
                        }`}
                      >
                        {t.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.feature}
                      className="border-b border-subtle last:border-0"
                    >
                      <td className="py-2.5 text-sm text-secondary">
                        {row.feature}
                      </td>
                      {row.values.map((v, i) => (
                        <CompareCell
                          key={tiers[i].tier}
                          v={v}
                          tinted={tiers[i].highlight}
                        />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Everything below is the live tariff the credit gate enforces. */}
              <div className="mt-5 grid gap-4 border-t border-subtle pt-4 sm:grid-cols-2">
                <div>
                  {/* Per MINUTE now, not per dub. A flat per-dub price meant a
                      20-second clip and an hour-long film cost the same. */}
                  <SectionMark>Token cost per minute</SectionMark>
                  <ul className="mt-2 space-y-1">
                    {Object.entries(catalog.qualityCost).map(
                      ([quality, cost]) => (
                        <li
                          key={quality}
                          className="flex items-center justify-between text-sm"
                        >
                          <span className="capitalize text-secondary">
                            {quality}
                          </span>
                          <span className="font-mono text-primary">
                            {cost} cr / min
                          </span>
                        </li>
                      ),
                    )}
                  </ul>
                  <p className="mt-2 text-[11px] text-muted">
                    Charged per second, rounded up. Run out mid-video and we dub
                    the part your balance covers, then tell you what the rest
                    costs.
                  </p>
                </div>
                <div>
                  <SectionMark>Your first 5 minutes are free</SectionMark>
                  <p className="mt-2 text-sm text-secondary">
                    Every new account starts with{" "}
                    <span className="font-mono text-primary">
                      {FREE_TOKENS} tokens
                    </span>{" "}
                    — enough to dub{" "}
                    <span className="font-mono text-primary">
                      5 min
                    </span>{" "}
                    at Balanced quality, with no card and nothing to cancel.
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function CompareCell({ v, tinted }: { v: boolean | string; tinted?: boolean }) {
  return (
    <td className={`py-2.5 text-center ${tinted ? "bg-brand/[0.05]" : ""}`}>
      {typeof v === "string" ? (
        <span className="font-mono text-xs text-primary">{v}</span>
      ) : v ? (
        <svg
          viewBox="0 0 24 24"
          className="mx-auto h-4 w-4 text-success"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : (
        <span className="text-muted">–</span>
      )}
    </td>
  );
}

/* ── Balance card ───────────────────────────────────────────────────────── */

function BalanceCard({
  balance,
  allowance,
  planName,
  realtimeSeconds,
  trialLeft,
  unlimited,
}: {
  balance: number;
  allowance: number;
  planName: string;
  realtimeSeconds: number;
  trialLeft: number;
  unlimited: boolean;
}) {
  const pct = allowance > 0 ? Math.min(1, balance / allowance) : 1;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="card flex flex-wrap items-center justify-between gap-6 p-6">
        <div className="relative">
          <SectionMark>AI dubbing tokens</SectionMark>
          <div className="mt-2 flex items-baseline gap-2">
            <AnimatedNumber
              value={balance}
              className="font-mono text-4xl font-medium text-primary"
            />
            <span className="font-mono text-sm text-muted">tokens</span>
          </div>
          <div className="mt-1 font-mono text-[11px] text-muted">
            {planName} plan
          </div>
        </div>

        {allowance > 0 && (
          <BalanceRing pct={pct} balance={balance} allowance={allowance} />
        )}
      </div>

      <div className="card p-6">
        <SectionMark>Real-time dubbing</SectionMark>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="num font-mono text-4xl font-medium text-primary">
            {unlimited ? "No limit" : fmtClock(realtimeSeconds)}
          </span>
          {!unlimited && (
            <span className="font-mono text-sm text-muted">min left</span>
          )}
        </div>
        <div className="mt-1 font-mono text-[11px] text-muted">
          {unlimited
            ? "Staff account"
            : `Free minutes left ${fmtClock(trialLeft)}`}
        </div>
      </div>
    </div>
  );
}

function BalanceRing({
  pct,
  balance,
  allowance,
}: {
  pct: number;
  balance: number;
  allowance: number;
}) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid h-24 w-24 shrink-0 place-items-center">
      <svg viewBox="0 0 84 84" className="h-24 w-24 -rotate-90">
        <circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke="rgb(var(--c-border-subtle))"
          strokeWidth="6"
        />
        <motion.circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke="rgb(var(--c-brand-500))"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - pct) }}
          transition={{ duration: 0.6, ease: EASE_ENTRANCE }}
        />
      </svg>
      <div className="absolute text-center">
        <div className="font-mono text-sm font-medium text-primary">
          {Math.round(pct * 100)}%
        </div>
        <div className="font-mono text-[9px] text-muted">
          {balance.toLocaleString()}/{allowance.toLocaleString()}
        </div>
      </div>
    </div>
  );
}

/* ── Subscription status ────────────────────────────────────────────────── */

function SubscriptionCard({
  subscription,
  canceling,
  onCancel,
}: {
  subscription: Subscription | null;
  canceling: boolean;
  onCancel: () => void;
}) {
  if (
    !subscription ||
    subscription.status === "CANCELED" ||
    subscription.status === "EXPIRED"
  ) {
    return (
      <div className="card p-6">
        <SectionMark>Subscription</SectionMark>
        <p className="mt-2 text-sm text-secondary">
          You're on the Free plan. Choose Pro or Studio Max above to add monthly
          tokens.
        </p>
      </div>
    );
  }

  const tier = subscription.plan?.tier ?? "PRO";
  const cycle = subscription.plan?.cycle ?? "MONTHLY";
  const renews = new Date(subscription.currentPeriodEnd);
  const renewText = subscription.cancelAtPeriodEnd
    ? `Ends ${renews.toLocaleDateString()}`
    : `Renews ${renews.toLocaleDateString()}`;

  return (
    <div className="card flex flex-wrap items-center justify-between gap-4 p-6">
      <div>
        <SectionMark>Subscription</SectionMark>
        <div className="mt-2 flex items-center gap-2">
          <span className="font-mono text-lg font-medium text-primary">
            {PLAN_TIER_NAMES[tier]} · {cycle}
          </span>
          <StatusPill
            status={subscription.status}
            cancelAtPeriodEnd={subscription.cancelAtPeriodEnd}
          />
        </div>
        <div className="mt-1 font-mono text-[11px] text-muted">{renewText}</div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* No "invoices & payment method" button. The receipt Lemon Squeezy
            emails links the customer to their own orders and card, which is
            the thing they actually need. Cancel below stops the renewal at LS
            itself, not just here. */}

        {!subscription.cancelAtPeriodEnd && (
          <button
            onClick={onCancel}
            disabled={canceling}
            className="focusable rounded-control border border-subtle bg-sunken px-4 py-2 font-mono text-xs text-secondary hover:text-primary disabled:opacity-60"
          >
            {canceling ? "Canceling…" : "Cancel subscription"}
          </button>
        )}
      </div>
    </div>
  );
}

function StatusPill({
  status,
  cancelAtPeriodEnd,
}: {
  status: string;
  cancelAtPeriodEnd: boolean;
}) {
  const [label, cls] = cancelAtPeriodEnd
    ? ["Canceling", "bg-warn/15 text-warn"]
    : status === "ACTIVE"
      ? ["Active", "bg-success/15 text-success"]
      : status === "PAST_DUE"
        ? ["Past due", "bg-danger/15 text-danger"]
        : [status, "bg-sunken text-muted"];
  return (
    <span
      className={`rounded-pill px-2 py-0.5 font-mono text-[10px] font-medium ${cls}`}
    >
      {label}
    </span>
  );
}

/* ── Payment history ────────────────────────────────────────────────────── */

function HistoryCard({ rows }: { rows: PaymentRow[] }) {
  return (
    <div className="card p-6">
      <SectionMark>Payment history</SectionMark>
      <ul className="mt-3 divide-y divide-subtle">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between py-2.5">
            <div>
              <div className="text-sm text-secondary">{r.description}</div>
              <div className="font-mono text-[11px] text-muted">
                {new Date(r.createdAt).toLocaleDateString()}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-sm text-primary">
                {(r.amountCents / 100).toLocaleString(undefined, {
                  style: "currency",
                  currency: r.currency || "USD",
                })}
              </span>
              <span
                className={`rounded-pill px-2 py-0.5 font-mono text-[10px] ${r.status === "SUCCEEDED" ? "bg-success/15 text-success" : "bg-sunken text-muted"}`}
              >
                {r.status}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── Small pieces ───────────────────────────────────────────────────────── */

// `live` only when the server read live mode off the catalog's own LS
// products: the badge is a claim that real money moves, so 'unknown' must not
// show it.
function CheckoutFooter({ live }: { live: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-subtle bg-sunken/50 px-5 py-4">
      <div className="space-y-1.5">
        <p className="font-mono text-xs font-medium text-primary">
          Heads up: your plan and tokens can take 5–10 minutes to appear after
          you pay.
        </p>
        <p className="font-mono text-xs text-muted">
          Lemon Squeezy, our payment provider, has to confirm the payment first.
          They are added to your account automatically the moment it does — you
          don't need to stay on the page — and we email you a receipt. Card
          details never reach this site.
        </p>
      </div>
      {live && (
        <span className="shrink-0 rounded-pill bg-success/12 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wide text-success">
          Live payments
        </span>
      )}
    </div>
  );
}

function SectionMark({ children }: { children: ReactNode }) {
  return (
    <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
      / {children}
    </span>
  );
}

function fmtPrice(dollars: number): string {
  return dollars === 0 ? "Free" : `$${dollars.toLocaleString()}`;
}

// Pinned to en-US on purpose: the catalog is priced in dollars, and letting the
// visitor's locale format it turns $13.45 into "US$13.45" for a large slice of
// the world — a different-looking price for the same charge.
function fmtCents(cents: number, currency = "usd"): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: (currency || "usd").toUpperCase(),
  });
}

/** "4.5", "5", "0.5" — never "5.0". */
function fmtMinutes(m: number): string {
  return Number.isInteger(m) ? String(m) : m.toFixed(1);
}
