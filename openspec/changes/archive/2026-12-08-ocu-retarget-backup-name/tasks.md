## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 3. Evidence

- a. OCU pytest, red first: the WebUI-only scenario succeeds and both backups exist with the expected names; the same-release scenario refuses and leaves runtime.env and the backup byte-identical; an inventory without `webui_source_sha` is refused.
- b. Mutation proof: drop the WebUI part of the name.

## 4. Implement

- [x] 4.1 recovery backup name (#711).
