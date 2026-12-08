## ADDED Requirements

### Requirement: Generated file names always carry a real extension

`upload_image`, `upload_audio` and the fork's generated-image renaming SHALL derive the extension from the content type without parameters, case-insensitively, with a fallback, so a name never contains `None` and a named image keeps its extension.

#### Scenario: Image content type with parameters

- **WHEN** an image service returns `image/png; charset=binary`
- **THEN** the stored file is named `generated-image.png`, and a model-given name `cat` becomes `cat.png`

#### Scenario: Generated speech

- **WHEN** speech audio arrives as `audio/wav`
- **THEN** the stored file is named `generated-.wav`
