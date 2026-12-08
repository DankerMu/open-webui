## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 2. Risk packs

UI regression (upstream `ToolCallDisplay` minimal diff; other tools unchanged), performance (CSS-only animation, one interval per active card, cleared on destroy), accessibility (reduced motion, live region).

## 3. Evidence

- a. Vitest, red first:
  - placeholder renders for active `generate_image` and `edit_image`, not for other tool names, not when done, not when status failed;
  - aspect ratio: `16:9` → `16 / 9`; `9:16`; missing, `0:1`, `abc`, partial JSON → `1 / 1`;
  - the seconds counter advances with fake timers and the interval is cleared on destroy;
  - no `%` text anywhere in the placeholder.
- b. Mutation proof: drop the name check; drop the `isActive` condition; ignore `aspect_ratio`.
- c. Playwright (`make verify-ui-ocu` family or a new spec in `e2e/`): with the stub OpenAI model emitting a `generate_image` tool call and a stub image endpoint that delays, the placeholder is visible with the label and an increasing counter, then is replaced by the image; screenshots in light and dark under `.run/ui-evidence/`; zero console errors. If the stub harness cannot emit native tool calls, extend the stub minimally and say so.
- d. `make test-frontend`, `make typecheck`, `make lint-scoped`, `make coverage-gate` for the new file.

## 4. Implement

- [x] 4.1 Placeholder component + ToolCallDisplay branch + i18n + tests (#709).
- [ ] 4.2 Package: rebuild the branded open-webui image, VPS upgrade, owner checks it in the browser.
