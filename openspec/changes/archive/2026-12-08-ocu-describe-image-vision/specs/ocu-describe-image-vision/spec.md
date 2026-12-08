## ADDED Requirements

### Requirement: describe-image is listed only when Vision is configured

The system prompt, the `/skill-list` text and the `sub_agent` skill text SHALL list `describe-image` only when the orchestrator has a non-empty `VISION_API_KEY`; the skill files in the sandbox are unchanged. The production-like deployment SHALL NOT pass `VISION_*` to `computer-use-server`, and its documentation SHALL say Vision is not provided and what enabling it would expose.

#### Scenario: Vision not configured

- **WHEN** `VISION_API_KEY` is empty and a prompt is rendered for a user, or without a user
- **THEN** no listing names `describe-image`, and the cached skill list is unchanged

#### Scenario: Vision configured

- **WHEN** `VISION_API_KEY` is non-empty
- **THEN** every listing contains `describe-image` exactly as before this change

### Requirement: describe-image answers in a requested language, Chinese by default

`describe.py` SHALL ask the Vision model to answer in the language given by `-l/--language`, defaulting to Chinese, and `SKILL.md` SHALL describe that behavior.

#### Scenario: Default language

- **WHEN** `describe.py -i img.png` runs
- **THEN** the user message sent to the Vision API ends with `Respond in Chinese.`

#### Scenario: Language override

- **WHEN** `describe.py -i img.png -l English` runs, or a folder is described with `-l English`
- **THEN** every user message sent to the Vision API ends with `Respond in English.`
