// After sign-in, the dashboard redeems a short-lived, single-use code and
// removes it from the URL. Access and refresh tokens are never put in the URL.
// Studio's separate-origin resume flow still uses studioUrlWithCode below.

import type { AuthHandoff } from "@/lib/queries/useLoginMutation";

// `||` rather than `??`: this is inlined by `next build`, and a build that runs
// with the variable declared-but-empty (an unset CI variable passed as a build
// arg) would leave "" here. `??` only guards null/undefined, so the empty
// string would survive and `new URL("")` in buildHandoffUrl would throw at the
// exact moment a user finishes signing up.
// Defaults to the live Modal deployment rather than a placeholder, so a build
// that runs without the variable set still redirects somewhere real. Override
// via the repository variable when the Studio moves to its own domain.
const MAIN_APP_URL =
  process.env.NEXT_PUBLIC_MAIN_APP_URL ||
  "https://isoqovjorabek2--th-labs-dubbing-web.modal.run";

// Build the Studio URL carrying the one-time code. The code is a credential for
// the next few seconds, so it is the ONLY thing added — no email, no user id.
// Anything else here would be permanently readable in history and logs without
// the code's saving grace of expiring.
export function studioUrlWithCode(code: string): string {
  const url = new URL(MAIN_APP_URL);
  url.searchParams.set("code", code);
  return url.toString();
}

// The Studio runs on a GPU container that Modal stops after 5 idle minutes,
// and starting one takes ~15 s, over a minute when GPUs are scarce. The
// redirect after sign-in used to wait all of that out on this page, under
// "Taking you to TH-Labs…". So the sign-in modal wakes the Studio the moment it
// opens: by the time a password is typed, it is usually up. The response is
// opaque (no-cors) and ignored — the request is the point. Once per page load.
let studioWarmed = false;
export function warmStudio() {
  if (typeof window === "undefined" || studioWarmed) return;
  studioWarmed = true;
  fetch(MAIN_APP_URL, { mode: "no-cors", cache: "no-store" }).catch(() => {});
}

export function buildHandoffUrl(handoff: AuthHandoff): string {
  return studioUrlWithCode(handoff.code);
}

// Send a newly authenticated user to their dashboard.
export function completeAuthAndRedirect(handoff: AuthHandoff) {
  if (typeof window === "undefined") return;
  const dashboard = new URL("/dashboard", window.location.origin);
  dashboard.searchParams.set("code", handoff.code);
  window.location.replace(dashboard.toString());
}
