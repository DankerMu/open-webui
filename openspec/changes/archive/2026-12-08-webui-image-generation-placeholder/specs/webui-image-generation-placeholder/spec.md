## ADDED Requirements

### Requirement: Image generation shows a placeholder while it runs

While a `generate_image` or `edit_image` tool call is in progress, the chat SHALL show a placeholder card shaped like the requested image, with an animated dot grid, the label "正在创建图像" and the elapsed seconds. The placeholder SHALL disappear when the call finishes, and SHALL NOT show a progress percentage.

#### Scenario: 16:9 image in progress

- **WHEN** the model calls `generate_image` with `aspect_ratio` `16:9` and the call has not finished
- **THEN** a 16:9 placeholder with the label and a seconds counter appears under the tool row, and the counter increases each second

#### Scenario: Image arrives

- **WHEN** the call finishes and the image is returned
- **THEN** the placeholder is gone and the image is shown as before

#### Scenario: Error

- **WHEN** the call finishes with an error
- **THEN** the placeholder is gone and the tool row shows its error state as before

#### Scenario: Other tools unchanged

- **WHEN** any other tool call is in progress
- **THEN** no placeholder appears

#### Scenario: Reduced motion

- **WHEN** the user's system prefers reduced motion
- **THEN** the dots do not animate, and the label and counter still show
