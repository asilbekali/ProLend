"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiFetch } from "@/lib/api-client";
import { completeAuthAndRedirect } from "@/lib/session";
import type { AuthHandoff } from "@/lib/queries/useLoginMutation";

export default function VerifySignupPage() {
  const capturedToken = useRef<string | null | undefined>(undefined);
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (capturedToken.current === undefined) {
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      const candidate = fragment.get("token");
      capturedToken.current = candidate && /^[A-Za-z0-9_-]{43}$/.test(candidate) ? candidate : null;
      // The link is a credential: remove it from the address bar and history.
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setToken(capturedToken.current ?? null); });
    return () => { cancelled = true; };
  }, []);

  async function finish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || busy) return;
    if (password.length < 8) { setError("Use a password with at least 8 characters."); return; }
    if (new TextEncoder().encode(password).length > 72) { setError("Use a password no longer than 72 bytes."); return; }
    if (password !== confirmation) { setError("The passwords do not match."); return; }
    if (!accepted) { setError("Please accept the Terms of Service and Privacy Policy."); return; }
    setError("");
    setBusy(true);
    try {
      const handoff = await apiFetch<AuthHandoff>("/api/auth/register/verify-link", {
        method: "POST", body: JSON.stringify({ token, password, accepted: true }),
      });
      setToken(null);
      completeAuthAndRedirect(handoff);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not finish signup. Please try again.");
      setBusy(false);
    }
  }

  return (
    <main data-theme="dark" className="landing flex min-h-screen flex-1 items-center justify-center px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-line bg-bg p-6 text-foreground shadow-2xl sm:p-8">
        <Link href="/" className="font-brand text-sm font-bold tracking-tight text-foreground">TH-Labs</Link>
        <p className="mt-8 text-xs uppercase tracking-[0.24em] text-muted">Email verification</p>
        <h1 className="mt-3 text-2xl font-medium tracking-tight">Finish creating your account</h1>
        {token === undefined ? <p className="mt-4 text-sm text-muted">Opening your link…</p> : !token ? (
          <div className="mt-4 space-y-5 text-sm leading-relaxed text-text-2">
            <p>This link is missing or has already been opened in this tab. Open the link in your email again, or request a new one.</p>
            <Link href="/" className="inline-flex h-11 items-center rounded-full bg-accent px-6 font-medium text-white">Back to sign up</Link>
          </div>
        ) : (
          <>
            <p className="mt-3 text-sm leading-relaxed text-muted">Choose a password to verify your email and activate your account. The link can be used once.</p>
            <form onSubmit={finish} className="mt-6 flex flex-col gap-3">
              <label className="text-xs text-text-2" htmlFor="signup-password">Password</label>
              <input id="signup-password" type="password" autoComplete="new-password" required minLength={8} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" className="h-12 rounded-full border border-line bg-bg px-5 text-sm text-foreground placeholder:text-text-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25" />
              <label className="mt-1 text-xs text-text-2" htmlFor="signup-confirm">Confirm password</label>
              <input id="signup-confirm" type="password" autoComplete="new-password" required value={confirmation} onChange={(e) => setConfirmation(e.target.value)} className="h-12 rounded-full border border-line bg-bg px-5 text-sm text-foreground focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25" />
              <label className="mt-2 flex items-start gap-3 text-[13px] leading-5 text-text-2">
                <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-accent" />
                <span>I agree to the <a href="/terms" target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">Privacy Policy</a>.</span>
              </label>
              {error && <p role="alert" className="text-sm text-live">{error}</p>}
              <button type="submit" disabled={busy} className="mt-2 h-12 rounded-full bg-accent px-5 text-sm font-medium text-white transition-colors hover:bg-accent-strong disabled:opacity-60">{busy ? "Finishing signup…" : "Verify email and create account"}</button>
              {error && <p className="text-xs leading-relaxed text-muted">If your link has expired or was already used, <Link href="/" className="text-foreground underline underline-offset-2">start signup again</Link>.</p>}
            </form>
          </>
        )}
      </section>
    </main>
  );
}
