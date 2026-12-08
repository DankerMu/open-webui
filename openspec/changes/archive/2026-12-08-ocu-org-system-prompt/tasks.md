## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 2. Risk packs

Deployment (new required file, upgrade step, refuse when missing), legacy compatibility (existing system prompts and the Computer Use prompt still present; order), data exposure (the prompts directory never contains runtime.env; read-only mount).

## 3. Evidence

- a. OCU pytest, red first:
  - filter: prepends to an existing system message / inserts one; empty and whitespace-only inject nothing; missing, > 64 KiB, invalid UTF-8 raise with the path in the message; structured content handled; task requests skipped (if they reach the inlet); order with `computer_link_filter` both ways round gives company prompt first;
  - a file replaced by rename is read fresh on the next call (directory semantics);
  - up.sh refuses (non-zero, before any docker call) for missing / oversized / non-UTF-8, accepts empty;
  - resolved compose: open-webui mounts the prompts directory read-only at the fixed path, and nothing mounts `config/`;
  - init installs, activates and globalizes `org_prompt_filter`; release bind list includes it (the existing BindPathCoverageTests);
  - bootstrap creates an empty file for a new deployment.
- b. Mutation proof: append instead of prepend; return body unchanged on a read error; drop the size check.
- c. Real engine on the acceptance VPS after packaging: write a short identity into the file, ask the model "你是谁", the answer reflects it; edit the file, the next answer reflects the edit with no restart.

## 4. Implement

- [x] 4.1 org prompt file + filter + deploy wiring (#712).
- [ ] 4.2 Package, VPS upgrade, evidence c; DEPLOY-AGENT section.
