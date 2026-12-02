// Buying real-time minutes without leaving the site: Whop's embedded checkout
// in a page dialog.
//
//   1. GET /realtime/checkout?pack=… → a checkout session the API tagged with
//      this account (the browser never decides whose minutes these are).
//   2. <Checkout checkoutConfiguration> renders Whop's payment form here.
//   3. On completion Whop reports a pay_… id. The dialog shows "Processing…"
//      and polls GET /realtime/payments/:id until the Whop webhook has credited
//      it. Success is shown only then, never on the browser callback alone.
//
// A declined card stays inside Whop's form, which shows the reason and lets
// the buyer try again. Closing the dialog before paying charges nothing.
import { loadWhop } from '@whop/elements'
import { Checkout, CheckoutElement, WhopElements } from '@whop/elements-react'
import { AnimatePresence, motion } from 'framer-motion'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import {
  getRealtimeCheckout,
  getRealtimePaymentStatus,
  notifyCreditsChanged,
  type RealtimeCheckout,
} from '../lib/payments-api'
import { SQUARED } from '../lib/shape'

// The Whop SDK loads once, the first time someone opens a checkout.
let whopLoader: ReturnType<typeof loadWhop> | null = null
function whop() {
  whopLoader ??= loadWhop()
  return whopLoader
}

const POLL_MS = 2000
// The webhook normally lands within seconds. After this the dialog says the
// payment went through and the minutes are on their way, instead of spinning.
const POLL_GIVE_UP_MS = 90_000

type Step =
  | { kind: 'loading' }
  | { kind: 'checkout'; session: RealtimeCheckout }
  | { kind: 'processing'; paymentId: string }
  | { kind: 'done'; minutes: number; balanceMinutes: number }
  | { kind: 'slow'; paymentId: string }
  | { kind: 'error'; message: string }

export interface WhopCheckoutModalProps {
  /** The pack being bought, or null when the dialog is closed. */
  packId: string | null
  /** Set when coming back from a 3-D Secure / bank page with a pay_… id. */
  resumePaymentId?: string | null
  onClose: () => void
}

function theme(): 'light' | 'dark' {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

/** Where Whop sends the buyer back after an off-site step (3-D Secure, bank). */
function returnUrl(): string | undefined {
  // Whop only accepts https; a local http dev server rests on Whop's own
  // success screen instead, and onComplete still fires.
  if (window.location.protocol !== 'https:') return undefined
  return `${window.location.origin}/dashboard/plans?whop=return#realtime`
}

export function WhopCheckoutModal({ packId, resumePaymentId, onClose }: WhopCheckoutModalProps) {
  const open = packId !== null || !!resumePaymentId
  const [step, setStep] = useState<Step>({ kind: 'loading' })
  const closeRef = useRef<HTMLButtonElement>(null)

  // Open: ask the API for a checkout session, or resume waiting on a payment.
  useEffect(() => {
    if (!open) return
    if (resumePaymentId) {
      setStep({ kind: 'processing', paymentId: resumePaymentId })
      return
    }
    let cancelled = false
    setStep({ kind: 'loading' })
    getRealtimeCheckout(packId!)
      .then((session) => !cancelled && setStep({ kind: 'checkout', session }))
      .catch((e: unknown) => {
        if (!cancelled) {
          setStep({
            kind: 'error',
            message: e instanceof Error ? e.message : 'Could not open the checkout.',
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [open, packId, resumePaymentId])

  // Processing: poll until the server confirms the credit.
  const paymentId = step.kind === 'processing' ? step.paymentId : null
  useEffect(() => {
    if (!paymentId) return
    let stopped = false
    const started = Date.now()
    const tick = async () => {
      if (stopped) return
      try {
        const s = await getRealtimePaymentStatus(paymentId)
        if (stopped) return
        if (s.credited) {
          notifyCreditsChanged() // header, Plans and Realtime balances refetch
          setStep({
            kind: 'done',
            minutes: Math.round(s.secondsGranted / 60),
            balanceMinutes: Math.floor(s.realtimeSeconds / 60),
          })
          return
        }
      } catch {
        // A blip while polling is not a failed payment; keep asking.
      }
      if (Date.now() - started > POLL_GIVE_UP_MS) {
        setStep({ kind: 'slow', paymentId })
        return
      }
      window.setTimeout(() => void tick(), POLL_MS)
    }
    void tick()
    return () => {
      stopped = true
    }
  }, [paymentId])

  const onComplete = useCallback((done: { result: string; paymentId?: string }) => {
    if (done.result === 'payment' && done.paymentId) {
      setStep({ kind: 'processing', paymentId: done.paymentId })
    }
  }, [])

  // Escape closes, except while a payment is being confirmed.
  const busy = step.kind === 'processing'
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onClose])

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="whop-checkout"
          className="fixed inset-0 z-[100] grid place-items-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
        >
          <button
            type="button"
            aria-label="Close"
            tabIndex={-1}
            onClick={() => !busy && onClose()}
            className="absolute inset-0 cursor-default bg-black/45 backdrop-blur-[3px]"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="whop-checkout-title"
            style={SQUARED}
            className="relative flex max-h-[92vh] w-full max-w-[480px] flex-col overflow-hidden rounded-[18px] border border-subtle glass-thick shadow-(--shadow-lg)"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          >
            <div className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-3.5">
              <h2 id="whop-checkout-title" className="text-[15px] font-medium text-primary">
                Buy real-time minutes
              </h2>
              {!busy && (
                <button
                  ref={closeRef}
                  type="button"
                  onClick={onClose}
                  aria-label="Close checkout"
                  className="focusable grid h-8 w-8 place-items-center rounded-[10px] text-secondary hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              )}
            </div>

            <div className="min-h-[220px] overflow-y-auto px-5 py-4">
              {step.kind === 'loading' && <Status title="Opening the secure checkout…" spinner />}

              {step.kind === 'checkout' && (
                <WhopElements
                  elements={whop()}
                  environment={step.session.environment}
                  appearance={{ theme: { appearance: theme(), accentColor: 'bronze' } }}
                >
                  {/* Keyed by session: a checkout's options are fixed when it mounts. */}
                  <Checkout
                    key={step.session.checkoutConfigurationId}
                    checkoutConfiguration={step.session.checkoutConfigurationId}
                    returnUrl={returnUrl()}
                    onComplete={onComplete}
                    fallback={<Status title="Opening the secure checkout…" spinner />}
                  >
                    <CheckoutElement />
                  </Checkout>
                </WhopElements>
              )}

              {step.kind === 'processing' && (
                <Status
                  title="Processing your payment…"
                  body="Adding your minutes. This usually takes a few seconds. Keep this window open."
                  spinner
                />
              )}

              {step.kind === 'done' && (
                <Status
                  title={`${step.minutes} minutes added`}
                  body={`You now have ${step.balanceMinutes} real-time minutes, on the website and in the Chrome extension.`}
                  icon="ok"
                  action={{ label: 'Done', onClick: onClose }}
                />
              )}

              {step.kind === 'slow' && (
                <Status
                  title="Payment received, minutes on the way"
                  body={`Your payment went through, but the minutes have not arrived yet. They will be added automatically, and you will not be charged twice. Payment reference: ${step.paymentId}.`}
                  icon="wait"
                  action={{ label: 'Close', onClick: onClose }}
                />
              )}

              {step.kind === 'error' && (
                <Status
                  title="Checkout is unavailable"
                  body={`${step.message} Nothing was charged.`}
                  icon="error"
                  action={{ label: 'Close', onClick: onClose }}
                />
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

function Status({
  title,
  body,
  spinner,
  icon,
  action,
}: {
  title: string
  body?: string
  spinner?: boolean
  icon?: 'ok' | 'wait' | 'error'
  action?: { label: string; onClick: () => void }
}) {
  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center" aria-live="polite">
      {spinner && (
        <span
          aria-hidden
          className="h-8 w-8 animate-spin rounded-full border-2 border-subtle border-t-brand"
        />
      )}
      {icon && (
        <span
          aria-hidden
          className={`grid h-10 w-10 place-items-center rounded-[12px] ${
            icon === 'ok'
              ? 'bg-success/12 text-success'
              : icon === 'error'
                ? 'bg-danger/12 text-danger'
                : 'bg-black/5 text-secondary dark:bg-white/10'
          }`}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {icon === 'ok' && <path d="M5 12.5l4.5 4.5L19 7.5" />}
            {icon === 'wait' && <path d="M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />}
            {icon === 'error' && <path d="M12 8v5M12 16.5v.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />}
          </svg>
        </span>
      )}
      <p className="text-[15px] font-medium text-primary">{title}</p>
      {body && <p className="max-w-[340px] text-[13px] leading-relaxed text-secondary">{body}</p>}
      {action && (
        <button type="button" onClick={action.onClick} className="btn-primary focusable mt-2 h-9 px-5 text-[13px]">
          {action.label}
        </button>
      )}
    </div>
  )
}
