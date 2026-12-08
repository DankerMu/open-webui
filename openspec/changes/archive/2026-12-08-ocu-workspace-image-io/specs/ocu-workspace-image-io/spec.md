## ADDED Requirements

### Requirement: The model can view workspace images

OCU's `view` tool SHALL return a workspace image to the chat model as an image, not as text. The Open WebUI wrapper SHALL return it as a `data:image/…;base64,` string, which Open WebUI routes to the model as an input image. When the model is marked as not vision-capable, the wrapper SHALL return a text error and SHALL NOT send the image.

#### Scenario: Check frame

- **WHEN** the model views a PNG check frame in the sandbox
- **THEN** the model receives the image, and the chat history keeps only a short text result

#### Scenario: Text-only model

- **WHEN** the model's capabilities mark vision as false and it views an image
- **THEN** the tool returns an error saying the model cannot view images, and no MCP call is made

### Requirement: Chat-generated images reach the sandbox

Before a tool call, the wrapper SHALL copy every image that WebUI generated in the same chat into `/mnt/user-data/files/`, at most once per image, and SHALL name the new paths in the tool result. Only files referenced by that chat's own messages SHALL be read.

#### Scenario: Generated picture used in a video

- **WHEN** an image was generated in the chat and the model then calls an OCU tool
- **THEN** the image appears under `/mnt/user-data/files/`, and the result names its path

#### Scenario: Already synced

- **WHEN** the model calls another tool later in the same chat
- **THEN** the same image is not uploaded again
