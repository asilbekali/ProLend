"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Loader2, UserCheck, X } from "lucide-react";
import { useJoinWaitlistMutation } from "@/lib/queries/useJoinWaitlistMutation";
import { useRegisterMutation } from "@/lib/queries/useRegisterMutation";
import { useLoginMutation } from "@/lib/queries/useLoginMutation";
import { useGoogleAuthMutation } from "@/lib/queries/useGoogleAuthMutation";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import { completeAuthAndRedirect } from "@/lib/session";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import type { AuthHandoff } from "@/lib/queries/useLoginMutation";

// Use the landing page's type system, with Archivo for modal titles.
const archivo = { className: "font-brand" };
const modalFont = { className: "font-[family-name:var(--font-onest)]" };

// "register" = full account auth against the backend. The card shows a
// Register / Login toggle (email verification to create an account, password
// or email code to sign in) and, on success, redirects carrying a one-time
// handoff code. No token is ever exposed here — see lib/session.ts.
// "community" = lightweight, one-shot name/email signup, no login concept
// (the "Join Community" CTAs). Still posts to the existing /api/waitlist
// endpoint — only the user-facing framing changed.
export type JoinModalKind = "register" | "community";
export type JoinModalAccent = "white" | "brand";

type AuthMode = "register" | "login";

const AUTH_COPY: Record<
  AuthMode,
  { eyebrow: string; title: string; description: string; submitLabel: string }
> = {
  register: {
    eyebrow: "Get Started",
    title: "Create Account",
    description:
      "Create your TH-Labs account with your name, email and a password. We'll email you a verification code.",
    submitLabel: "Create account",
  },
  login: {
    eyebrow: "Welcome Back",
    title: "Log In",
    description:
      "Log in to your TH-Labs account with your email and password to pick up where you left off.",
    submitLabel: "Log in",
  },
};

const COMMUNITY_COPY = {
  eyebrow: "Community",
  title: "Join the Community",
  description:
    "Get early access to TH-Labs, plus build updates and language drops as they ship. Drop your name and email — one spot per person.",
  submitLabel: "Join Community",
  successTitle: "Welcome in",
  successBody:
    "You're part of the TH-Labs community. We'll email you as soon as your access opens up.",
};

// Shown instead of the normal success message when the backend reports this
// email is already a member (JoinWaitlistResponse.alreadyExists).
const ALREADY_A_MEMBER = {
  title: "You're Already In",
  body: "This email is already part of the community — no need to sign up twice.",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function JoinModalCard({
  kind,
  accent,
  onClose,
}: {
  kind: JoinModalKind;
  accent: JoinModalAccent;
  onClose: () => void;
}) {
  const isAuth = kind === "register";
  const accentClasses =
    accent === "brand"
      ? "bg-accent hover:bg-accent-strong text-white"
      : "bg-text hover:bg-text/90 text-bg";

  const [mode, setMode] = useState<AuthMode>("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [legalAccepted, setLegalAccepted] = useState(false);
  const [validationError, setValidationError] = useState("");
  const [useOtp, setUseOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpEmail, setOtpEmail] = useState("");
  const [otpRequestedAt, setOtpRequestedAt] = useState(0);
  const [resendReady, setResendReady] = useState(false);
  const [signupSent, setSignupSent] = useState(false);
  const [signupEmail, setSignupEmail] = useState("");
  const [signupCode, setSignupCode] = useState("");

  useEffect(() => {
    if (!otpSent && !signupSent) return;
    const timer = window.setTimeout(() => setResendReady(true), Math.max(0, otpRequestedAt + 60_000 - Date.now()));
    return () => window.clearTimeout(timer);
  }, [otpSent, signupSent, otpRequestedAt]);

  const registerMutation = useRegisterMutation();
  const loginMutation = useLoginMutation();
  const googleMutation = useGoogleAuthMutation();
  const communityMutation = useJoinWaitlistMutation();
  const otpRequest = useMutation({
    mutationFn: (email: string) => apiFetch<{ message: string }>("/api/auth/otp/request", {
      method: "POST", body: JSON.stringify({ email }),
    }),
  });
  const otpVerify = useMutation({
    mutationFn: (payload: { email: string; code: string; accepted: boolean }) => apiFetch<AuthHandoff>("/api/auth/otp/verify", {
      method: "POST", body: JSON.stringify(payload),
    }),
  });
  const signupVerify = useMutation({
    mutationFn: (payload: { email: string; code: string; accepted: boolean }) => apiFetch<AuthHandoff>("/api/auth/register/verify", {
      method: "POST", body: JSON.stringify(payload),
    }),
  });

  const authMutation = mode === "register" ? registerMutation : loginMutation;
  const activeMutation = isAuth ? authMutation : communityMutation;

  // Google and the manual form use the same dashboard handoff.
  function handleGoogleCredential(credential: string) {
    setValidationError("");
    if (!legalAccepted) {
      setValidationError("Accept the Terms of Service and Privacy Policy to continue.");
      return;
    }
    googleMutation.mutate({ credential, accepted: true }, { onSuccess: completeAuthAndRedirect });
  }

  const copy = signupSent && mode === "register" ? {
    eyebrow: "One more step", title: "Check your email",
    description: `Enter the 6-digit code sent to ${signupEmail}. It expires in 10 minutes.`, submitLabel: "Verify and create account",
  } : isAuth ? AUTH_COPY[mode] : COMMUNITY_COPY;

  function requestSignupCode() {
    const address = email.trim();
    setValidationError("");
    signupVerify.reset();
    registerMutation.mutate({ name: name.trim(), email: address, password, accepted: true }, {
      onSuccess: () => { setSignupEmail(address); setSignupSent(true); setSignupCode(""); setResendReady(false); setOtpRequestedAt(Date.now()); },
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();

    if (isAuth) {
      if (!legalAccepted) {
        setValidationError("Accept the Terms of Service and Privacy Policy to continue.");
        return;
      }
      if (mode === "register" && signupSent) {
        if (!/^\d{6}$/.test(signupCode)) {
          setValidationError("Enter the 6-digit code from your email.");
        } else {
          setValidationError("");
          signupVerify.mutate({ email: signupEmail, code: signupCode, accepted: true }, { onSuccess: completeAuthAndRedirect });
        }
        return;
      }
      if (mode === "register" && name.trim().length < 2) {
        setValidationError("Enter your name (at least 2 characters).");
        return;
      }
      if (!EMAIL_RE.test(email.trim())) {
        setValidationError("Enter a valid email.");
        return;
      }
      if (mode === "login" && useOtp) {
        setValidationError("");
        if (!otpSent) {
          const address = email.trim();
          otpRequest.mutate(address, { onSuccess: () => { setOtpEmail(address); setResendReady(false); setOtpRequestedAt(Date.now()); setOtpSent(true); } });
        } else if (!/^\d{6}$/.test(otpCode)) {
          setValidationError("Enter the 6-digit code from your email.");
        } else {
          otpVerify.mutate({ email: otpEmail, code: otpCode, accepted: true }, { onSuccess: completeAuthAndRedirect });
        }
        return;
      }
      if (password.length < 8) {
        setValidationError("Password must be at least 8 characters.");
        return;
      }
      setValidationError("");
      // On success, redirect to the dashboard carrying a one-time handoff code.
      if (mode === "register") {
        requestSignupCode();
      } else {
        loginMutation.mutate(
          { email: email.trim(), password, accepted: true },
          { onSuccess: completeAuthAndRedirect }
        );
      }
      return;
    }

    // Community flavor: name + email only.
    if (!name.trim()) {
      setValidationError("Enter your name.");
      return;
    }
    if (!EMAIL_RE.test(email)) {
      setValidationError("Enter a valid email.");
      return;
    }
    setValidationError("");
    communityMutation.mutate({ name: name.trim(), email: email.trim() });
  }

  function switchMode(next: AuthMode) {
    setMode(next);
    setValidationError("");
    registerMutation.reset();
    loginMutation.reset();
    googleMutation.reset();
    setUseOtp(false);
    setOtpSent(false);
    setOtpCode("");
    setSignupSent(false);
    setSignupCode("");
    signupVerify.reset();
    otpRequest.reset();
    otpVerify.reset();
  }

  const isPending =
    activeMutation.isPending || otpRequest.isPending || otpVerify.isPending || signupVerify.isPending || (isAuth && googleMutation.isPending);
  // Auth success navigates away — keep the card in a "redirecting" state so the
  // form doesn't flash back before the browser leaves.
  const authSucceeded =
    isAuth && (loginMutation.isSuccess || signupVerify.isSuccess || googleMutation.isSuccess || otpVerify.isSuccess);
  const communitySucceeded = !isAuth && communityMutation.isSuccess;
  const errorMessage =
    validationError ||
    activeMutation.error?.message ||
    otpRequest.error?.message || otpVerify.error?.message || signupVerify.error?.message ||
    (isAuth ? googleMutation.error?.message : undefined);

  // Community-only: backend says this email already had a spot.
  const alreadyAMember =
    !isAuth && communityMutation.data?.alreadyExists === true;

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-modal-title"
      initial={{ opacity: 0, y: 24, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 12, scale: 0.97 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className={`relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-3xl border border-line bg-bg p-6 text-foreground shadow-[0_40px_100px_-30px_rgba(11,11,12,0.35)] sm:p-8 ${modalFont.className}`}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute right-5 top-5 flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface hover:text-text"
      >
        <X className="h-4 w-4" />
      </button>

      {authSucceeded ? (
        // Brief handoff state while window.location redirects to the main app.
        <div className="flex flex-col items-center py-10 text-center">
          <motion.div
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 20 }}
            className={`mb-5 flex h-14 w-14 items-center justify-center rounded-full ${accentClasses}`}
          >
            <Check className={`h-6 w-6 ${accent === "brand" ? "text-white" : "text-bg"}`} />
          </motion.div>
          <h2
            className={`${archivo.className} font-bold tracking-[-0.03em] text-foreground`}
            style={{ fontSize: "clamp(22px, 4vw, 28px)" }}
          >
            {googleMutation.isSuccess
              ? "You're In"
              : mode === "register"
                ? "Account Ready"
                : "Logged In"}
          </h2>
          <p className="mt-3 flex items-center gap-2 text-sm leading-relaxed text-muted">
            <Loader2 className="h-4 w-4 animate-spin" />
            Taking you to TH-Labs…
          </p>
        </div>
      ) : communitySucceeded ? (
        <div className="flex flex-col items-center py-6 text-center">
          <motion.div
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 20 }}
            className={`mb-5 flex h-14 w-14 items-center justify-center rounded-full ${
              alreadyAMember ? "bg-surface-2" : accentClasses
            }`}
          >
            {alreadyAMember ? (
              <UserCheck className="h-6 w-6 text-foreground" />
            ) : (
              <Check
                className={`h-6 w-6 ${accent === "brand" ? "text-white" : "text-bg"}`}
              />
            )}
          </motion.div>
          <h2
            className={`${archivo.className} font-bold tracking-[-0.03em] text-foreground`}
            style={{ fontSize: "clamp(22px, 4vw, 28px)" }}
          >
            {alreadyAMember ? ALREADY_A_MEMBER.title : COMMUNITY_COPY.successTitle}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            {alreadyAMember ? ALREADY_A_MEMBER.body : COMMUNITY_COPY.successBody}
          </p>
          <button
            type="button"
            onClick={onClose}
            className={`mt-6 flex h-11 items-center justify-center rounded-full px-8 text-sm font-medium ${accentClasses}`}
          >
            Done
          </button>
        </div>
      ) : (
        <>
          <span className="text-xs uppercase tracking-[0.3em] text-muted">
            {copy.eyebrow}
          </span>
          <h2
            id="join-modal-title"
            className={`${archivo.className} mt-3 text-balance font-bold leading-[1.15] tracking-[-0.03em] text-foreground`}
            style={{ fontSize: "clamp(22px, 4vw, 28px)" }}
          >
            {copy.title}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            {copy.description}
          </p>

          {/* Mode first, so "Register" vs "Login" is chosen before either the
              Google route or the email form is offered. Google itself handles
              both cases in one click — first sign-in creates the account, every
              one after logs in. */}
          {isAuth && !signupSent && (
            <div className="mt-6 flex rounded-full border border-line bg-surface p-1">
              {(["register", "login"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={isPending}
                  onClick={() => switchMode(m)}
                  className={`h-9 flex-1 rounded-full text-sm font-medium transition-colors ${
                    mode === m
                      ? "bg-bg text-text shadow-sm"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  {m === "register" ? "Register" : "Login"}
                </button>
              ))}
            </div>
          )}

          {isAuth && !signupSent && (
            <>
              <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-[13px] leading-5 text-text-2">
                <input type="checkbox" checked={legalAccepted} disabled={isPending} onChange={(e) => setLegalAccepted(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-accent" />
                <span>I agree to the <a href="/terms" target="_blank" rel="noreferrer" className="text-foreground underline decoration-line-strong underline-offset-2 hover:decoration-current">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noreferrer" className="text-foreground underline decoration-line-strong underline-offset-2 hover:decoration-current">Privacy Policy</a>.</span>
              </label>
              <div className="mt-4">
                <GoogleSignInButton
                  onCredential={handleGoogleCredential}
                  disabled={isPending || !legalAccepted}
                />
                {!legalAccepted && <p className="mt-2 text-center text-xs text-muted">Accept the terms above to enable Google sign-in.</p>}
              </div>
              <div className="my-5 flex items-center gap-3">
                <span className="h-px flex-1 bg-line" />
                <span className="text-xs uppercase tracking-[0.2em] text-muted">
                  or
                </span>
                <span className="h-px flex-1 bg-line" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            {signupSent && mode === "register" && (
              <>
                <input type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="6-digit code" value={signupCode} maxLength={6}
                  onChange={(e) => setSignupCode(e.target.value.replace(/\D/g, ""))}
                  className="h-12 rounded-full border border-line bg-bg px-5 text-sm text-foreground placeholder:text-text-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25" />
                <button type="button" disabled={isPending || !resendReady} onClick={requestSignupCode} className="self-start px-1 text-xs text-muted underline disabled:opacity-60">{resendReady ? "Resend code" : "Resend available in 1 minute"}</button>
                <button type="button" disabled={isPending} onClick={() => { setSignupSent(false); setSignupCode(""); setValidationError(""); registerMutation.reset(); signupVerify.reset(); }} className="self-start px-1 text-xs text-muted underline">Change account details</button>
              </>
            )}
            {!signupSent && (!isAuth || mode === "register") && (
              <input
                type="text"
                placeholder="Full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-12 rounded-full border border-line bg-bg px-5 text-sm text-foreground placeholder:text-text-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            )}
            {!signupSent && <input
              type="email"
              placeholder="Email address"
              value={email}
              disabled={isPending}
              onChange={(e) => { setEmail(e.target.value); if (otpSent) { setOtpSent(false); setOtpCode(""); } }}
              className="h-12 rounded-full border border-line bg-bg px-5 text-sm text-foreground placeholder:text-text-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
            />}
            {!signupSent && isAuth && !(mode === "login" && useOtp) && (
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                className="h-12 rounded-full border border-line bg-bg px-5 text-sm text-foreground placeholder:text-text-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            )}
            {isAuth && mode === "login" && useOtp && otpSent && (
              <>
                <p className="px-1 text-xs text-muted">If an account exists for {otpEmail}, a code has been sent. It expires in 10 minutes.</p>
                <input
                  type="text" inputMode="numeric" autoComplete="one-time-code"
                  placeholder="6-digit code" value={otpCode} maxLength={6}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  className="h-12 rounded-full border border-line bg-bg px-5 text-sm text-foreground placeholder:text-text-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                />
                <button type="button" disabled={isPending || !resendReady} onClick={() => otpRequest.mutate(otpEmail, { onSuccess: () => { setResendReady(false); setOtpRequestedAt(Date.now()); } })} className="self-start px-1 text-xs text-muted underline disabled:opacity-60">{resendReady ? "Resend code" : "Resend available in 1 minute"}</button>
              </>
            )}
            {isAuth && mode === "login" && (
              <button type="button" disabled={isPending} onClick={() => { setUseOtp(!useOtp); setOtpSent(false); setOtpCode(""); setValidationError(""); otpRequest.reset(); otpVerify.reset(); }} className="self-start px-1 text-xs text-muted underline disabled:opacity-60">
                {useOtp ? "Use password instead" : "Email me a sign-in code"}
              </button>
            )}
            {errorMessage && (
              <span className="px-1 text-xs text-live">{errorMessage}</span>
            )}
            <button
              type="submit"
              disabled={isPending}
              className={`mt-1 flex h-12 w-full items-center justify-center rounded-full text-sm font-medium transition-transform hover:-translate-y-0.5 disabled:opacity-60 ${accentClasses}`}
            >
              {isPending ? "Submitting…" : mode === "login" && useOtp ? (otpSent ? "Verify code" : "Send code") : copy.submitLabel}
            </button>
          </form>
        </>
      )}
    </motion.div>
  );
}

export default function JoinModal({
  kind,
  accent = "white",
  open,
  onClose,
}: {
  kind: JoinModalKind;
  accent?: JoinModalAccent;
  open: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <motion.div
            className="absolute inset-0 bg-text/25 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden="true"
          />
          <JoinModalCard kind={kind} accent={accent} onClose={onClose} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
