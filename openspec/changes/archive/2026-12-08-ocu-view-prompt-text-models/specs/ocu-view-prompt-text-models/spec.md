## ADDED Requirements

### Requirement: The prompt describes view's image behavior truthfully

The system prompt SHALL NOT promise an AI description from `view`; it SHALL say that a model whose capabilities mark vision as off gets an error, and name an image-description skill (when listed) or `bash_tool` as the way to inspect the image, without naming a specific skill.

#### Scenario: Prompt for any chat

- **WHEN** the system prompt is rendered
- **THEN** it contains no `AI description` claim for `view` and contains the sentence naming the error and the fallbacks
