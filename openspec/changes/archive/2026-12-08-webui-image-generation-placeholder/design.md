## Decisions

- **Seam.** New component `ImageGenerationPlaceholder.svelte` next to the other message components; `ToolCallDisplay.svelte` gains one `{#if}` branch rendering it when `isActive && (attributes.name === 'generate_image' || attributes.name === 'edit_image')`. `ToolCallDisplay` only decodes `arguments` when the row is open; the branch parses `aspect_ratio` from `decode(attributes.arguments)` itself, so a closed row still gets the right shape. Arguments may be partial JSON while the model streams them (preparing); a parse failure means 1:1.
- **Aspect ratio.** Accept `^\d+:\d+$` with both parts > 0; render with CSS `aspect-ratio: W / H`. The card's width is capped so a 9:16 card is no taller than the generated image would show (same max width/height as the message `Image` component; implementer checks `Image.svelte`). Anything else → 1:1. `edit_image` has no ratio argument → 1:1.
- **Dots.** A fixed grid (for example 24 × 24 cells scaled to the card) drawn with CSS or an SVG; a diagonal wave modulates dot size/opacity over ~2.5 s, repeating. No canvas loop when hidden: pure CSS animation, so it costs nothing off-screen. Orange from the existing Tailwind palette (`orange-400`/`orange-300` in dark mode); idle dots gray at low opacity.
- **Elapsed time.** A 1 s interval started on mount and cleared on destroy; shows whole seconds. It counts from when the placeholder mounted, so a reload mid-generation restarts at 0 — stated, accepted (no tool start time is stored client-side). Label text: `$i18n.t('Creating image')` and `$i18n.t('{{COUNT}}s', …)`-style key chosen to match existing duration keys in the locale files if one exists (grep `秒` in zh-CN).
- **Accessibility.** `role="status"` with `aria-live="polite"` on the label only (not the seconds), `aria-busy="true"`; the dots are `aria-hidden`.
- **No percentage, no spider webs.** Progress is not reported by the backend; the reference's webs are seasonal decoration.

## Risks

- `ToolCallDisplay.svelte` is upstream: the diff stays to an import and one block.
- A tool named `generate_image` from a user-installed tool server would also get the placeholder; acceptable, the name means the same thing.

## As built (PR #710)

- The card sits in a 24rem box (`Image.svelte` has no size cap to match): width `24rem × min(1, W/H)`, `max-width: 100%`. Dots are two `radial-gradient` layers with a moving `mask-image` wave, not per-dot elements.
- One predicate, `runningImageCall(attributes, resolvable, messageDone)`, in the component's module script, used by both renderers. A tool row inside a `ConsecutiveDetailsGroup` never draws a card; the group draws one per running image call outside its slot, open or closed, so toggling the group keeps the same card and counter. Upstream touch: `ToolCallDisplay` (+10), `ConsecutiveDetailsGroup` (+13), `StructuredOutputRenderer` and `MarkdownTokens` (+1 each, `messageDone={done}`).
- The card hides once the message is done, so a stopped generation does not leave it counting. The upstream tool row's own spinner still spins after a stop; unchanged.
- Known limitation: with tool approval mode on, if the page is reloaded while an image call awaits approval and the user then clicks Allow, the reload has already marked the message done, so the card does not appear while the image is generated; the tool row shows its spinner as before. Fixing it means resetting `message.done` in `Chat.svelte` on approval, which is out of scope.
- The image appears above the tool row (upstream `chat:message:files`), and the card below it disappears; positions are unchanged from upstream.
