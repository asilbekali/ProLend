import { Link } from 'react-router-dom'
import AnimatedNumber from './AnimatedNumber'
import { useWallet } from '../lib/wallet'
import { REALTIME_HREF, TOKENS_HREF, fmtLiveMinutes } from '../lib/balance-format'

// Both balances in the phone's top bar, side by side, because they never pay
// for each other: tokens are AI dubbing, minutes are real-time dubbing. Each
// half links to the part of /plans that sells it.
//
// "min live" counts the free trial too: both are only spendable on real-time
// sessions, and a new account should see the ten minutes it can actually use.
export default function CreditsPill() {
  const { balance, realtimeSeconds, realtimeTrialSecondsLeft, realtimeUnlimited } = useWallet()
  const live = realtimeSeconds + realtimeTrialSecondsLeft
  const liveLabel = realtimeUnlimited ? 'No limit' : fmtLiveMinutes(live)

  return (
    <span className="bar-btn flex items-stretch gap-0 p-0">
      <Link
        to={TOKENS_HREF}
        title="AI-dubbing tokens. Tap to top up."
        aria-label={`${balance.toLocaleString()} AI-dubbing tokens. Top up`}
        className="focusable flex items-center gap-1.5 rounded-l-[inherit] pl-3.5 pr-2.5"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
        </svg>
        <AnimatedNumber value={balance} className="num text-base" />
      </Link>
      <span aria-hidden className="my-2 w-px bg-[rgb(var(--c-border-subtle))]" />
      <Link
        to={REALTIME_HREF}
        title={`Real-time dubbing: ${liveLabel} left, free trial included. Tap to buy minutes.`}
        aria-label={`${liveLabel} of real-time dubbing left. Buy minutes`}
        className="focusable flex items-center gap-1.5 rounded-r-[inherit] pl-2.5 pr-3.5"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </svg>
        <span className="num text-base">{liveLabel}</span>
      </Link>
    </span>
  )
}
