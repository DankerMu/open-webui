## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 2. Risk packs

Auth (owner only; ids not paths), upstream diff (builtin.py minimal), failure isolation (generation never fails because of the workspace), duplicate prevention (receipt).

## 3. Evidence

- a. Backend pytest, red first, with OCU mocked at the HTTP boundary (not the module under test): owner + enabled → upload called with the receipt header and bytes from storage, result lists OCU's stored name; disabled / temporary / channel / non-owner → no upload, result unchanged; OCU error, timeout, redirect → image result still success with `workspace_error`; two images → two uploads; `edit_image` path too.
  - name: `雪崩` → `雪崩.png`; jpeg content type → `.jpg`/`.jpeg` as guessed; `../x`, `a/b`, NUL, `  `, `...`, 200 chars → cleaned or `generated-image`; display name updated; two images with the same name → OCU's distinct stored names in the result.
- b. Mutation proof: skip name cleaning; drop the owner check; drop the receipt header; let an upload failure propagate.
- c. Integration against the OCU stub (`make smoke-stub` family or a stub route) or a real OCU: the file lands in the chat's workspace listing, and a following `_imported_attachment_ids` call returns its id.
- d. Gates: the backend module's pytest, `make lint-scoped`, `make coverage-gate` for the new file, `make smoke` (route surface unchanged but the tool is on a critical path).
- e. Real engine on the acceptance VPS after packaging: draw an image in a chat that never used the workspace; it appears in the workspace sidebar; the model's reply has no "图片不可用".

## 4. Implement

- [x] 4.1 Save generated images into the workspace (#713).
- [ ] 4.2 Package, VPS upgrade, evidence e.
