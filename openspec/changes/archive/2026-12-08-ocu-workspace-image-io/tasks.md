## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 2. Risk packs

Auth (file reads limited to the chat's own messages), legacy compatibility (text and directory `view` unchanged; non-vision models), size (bounded sync).

## 3. Evidence

- a. OCU pytest:
  - **View:**
    - MCP `view` on a PNG returns an image content block and the path text, with no validation error;
    - the wrapper returns a `data:image/jpeg;base64,` string for it;
    - `capabilities.vision == false` gives the text error without calling MCP;
    - text files and directories are unchanged.
  - **Sync:**
    - a chat whose messages hold two generated images and one non-image file syncs exactly the two images, once (a second call skips them);
    - a missing file id is skipped;
    - the result lists the synced paths;
    - a chat-read failure does not fail the call.
- b. Mutation proof: the vision guard, the image-type filter, the receipt skip.
- c. Real engine on the acceptance VPS after packaging: `view` of a Remotion check frame reaches the model, which describes it; an image generated in the chat appears under `/mnt/user-data/files/` and renders inside a video.

## 4. Implement

- [x] 4.1 OCU view images + chat image sync + skill text (#706, #707).
- [ ] 4.2 Package: rebuild, VPS upgrade, init re-run, evidence c; update DEPLOY-AGENT (vision-capable chat model note).
