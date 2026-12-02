# TH-Labs dashboard

This is the account-side dashboard, adapted from the TH-Labs Studio frontend.
It is built into `public/dashboard-app/` and served at `/dashboard`. Video
dubbing opens the separate Studio through a single-use authentication handoff.

Install the dashboard dependencies with `npm ci` in this directory; the root
`npm run build` and `npm run dev` build it before starting Next.js. The Docker
build installs both sets of dependencies. Generated files and `node_modules`
are not committed.

The account API remains at `/v1`. `/pipeline-api` and `/pipeline-media` proxy
the existing speech and media endpoints to the Studio deployment. Set
`NEXT_PUBLIC_MAIN_APP_URL` at build time if the Studio origin changes.

The source was copied from TH-Labs-full's `frontend/` at commit `6d6856d`;
shared tool changes need to be carried across until the applications share a
package. The dashboard's own home, routing, and Studio handoff are intentional
differences.
