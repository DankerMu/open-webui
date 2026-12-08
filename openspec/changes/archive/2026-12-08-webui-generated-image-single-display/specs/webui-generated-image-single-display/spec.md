## ADDED Requirements

### Requirement: A generated image is shown once

When `generate_image` or `edit_image` has emitted its image to the chat, the model instructions SHALL tell the model that the image is already shown and must not be embedded, linked or given as a URL again, even though it is saved in the chat workspace. When the image was not emitted (no event emitter), the tool result SHALL NOT claim it is shown. The rule to embed other workspace images with Markdown image syntax SHALL stay.

#### Scenario: Emitted image in a chat with the workspace

- **WHEN** the model generates an image that is emitted to a saved chat with the workspace enabled, and then answers
- **THEN** the OCU system prompt carries the exception right after the image-embedding rule, the tool result's `workspace_note` forbids any Markdown image, link or URL for the image, and the answer shows no second copy of it

#### Scenario: Image not emitted

- **WHEN** the tool runs without an event emitter
- **THEN** `workspace_note` is the previous text and the result makes no claim that the image is shown
