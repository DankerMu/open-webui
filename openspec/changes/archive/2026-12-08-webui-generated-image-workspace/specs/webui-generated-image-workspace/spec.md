## ADDED Requirements

### Requirement: Generated images are saved into the chat workspace

When the workspace is enabled and the requester owns the saved chat, `generate_image` and `edit_image` SHALL upload each generated image into the chat's workspace before returning, and SHALL name the stored workspace paths in the tool result. A failure to upload SHALL NOT fail image generation; the result SHALL say the image was not saved to the workspace.

#### Scenario: Image appears in the workspace

- **WHEN** the model generates an image in a saved chat with the workspace enabled
- **THEN** the image is under `/mnt/user-data/files/` with the name OCU stored, the tool result lists that path, and no OCU tool call was needed

#### Scenario: Two images with the same name

- **WHEN** two images are generated in the same chat
- **THEN** both are in the workspace under distinct stored names, and each tool result lists its own

#### Scenario: Later OCU tool call

- **WHEN** the model later calls an OCU tool in that chat
- **THEN** the generated images are not uploaded again

#### Scenario: OCU unavailable

- **WHEN** OCU cannot be reached
- **THEN** the image is generated and shown, and the tool result says it was not saved to the workspace

#### Scenario: Not the owner or workspace disabled

- **WHEN** the workspace is disabled, the chat is temporary or a channel, or the requester does not own the chat
- **THEN** nothing is uploaded and the tool result has no workspace keys (a given `name` still renames the file)

### Requirement: Generated images have descriptive names

`generate_image` and `edit_image` SHALL accept an optional `name`. When given, the workspace copy and the WebUI file's display name SHALL use the cleaned name with the image's real extension; otherwise `generated-image`.

#### Scenario: Named image

- **WHEN** the model generates an image with `name` `雪崩`
- **THEN** the workspace holds `雪崩.png` (or a suffixed name if taken), and the file shows as `雪崩.png` in the chat

#### Scenario: Unsafe name

- **WHEN** the model passes `../../etc/passwd` or a name with control characters
- **THEN** the stored name contains no path separators or control characters and stays inside the chat's workspace
