# Proposal

## Why

(#1226): The per-skin test in `e2e/skins.e2e.ts` (`:288`) waits for the wallpaper response of the skin it picks and requires status 200 (`:290-294`). The tests share one page and browser context. Earlier tests already load `snow-plateau.webp` (`:261`) and `starfield.webp` (`:275`, `:279`). Vite serves `static/skins/` through sirv with `Cache-Control: no-cache` and an ETag. The browser can therefore revalidate a cached wallpaper, and Vite answers 304. CI run 50748176942 failed at `:294` with `Received: 304`, and the 13 serial tests after it did not run.

A 304 shows the same thing the 200 check is meant to show: the page requested the wallpaper and the server confirmed the cached copy is current.

## What Changes

- The per-skin test accepts 200 or 304 for the wallpaper response. Any other status, a 4xx or 5xx included, still fails the test.
- The test still waits for a wallpaper response, so a pick that never requests the wallpaper still fails (the `waitForResponse` times out).
- A comment at the check names why 304 is accepted.

## Capabilities

New: `e2e-skins-wallpaper-status`.

## Out of scope

- The skin feature itself, and the Vite and backend caching headers.
- The other tests in `e2e/skins.e2e.ts`. No other test in the file checks a wallpaper status.
- A cold cache per iteration (new context per skin or CDP `Network.setCacheDisabled`): it costs a sign-in per skin, or CDP code in a cross-browser spec (issue, "Alternative").

## Impact

- Issue type: bugfix (flaky test)
- Upstream suggested level: absent (the issue names none).
- Fixture level: compact (one reviewer seat). The change is one assertion in one e2e test; no product code changes. `design.md` is omitted at compact.
- Blast radius: `e2e/skins.e2e.ts:290-294`.
- Risk packs: Concurrency / shared state / ordering (the 304 comes from the browser cache the serial tests share); Error handling / rollback / partial outputs (a 4xx/5xx and a missing request must still fail). Selection reasons in `tasks.md`.
- Downstream consumer: the CI browser shard that runs this file, `make verify-ui SHARD=i/n`; a failure there stops the 13 serial tests after it.
- Evidence floor: 1.1 red (or the CI fallback), 2.3 green with the observed wallpaper status, 3.1 repeat with n ≥ 5 and 0 failures, `make verify-ui`.
- Must preserve: every other assertion of the per-skin test (skin applied, mode class, persistence across reloads, screenshots, no console errors) and the file's other tests.
