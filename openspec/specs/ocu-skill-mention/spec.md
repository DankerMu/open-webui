# ocu-skill-mention Specification

## Purpose

Turn the `/` skill marker into a readable message plus an explicit instruction to the model to read the named skill, without changing OCU's server or native mention handling.

## Requirements

### Requirement: Marker rewrite and instruction

After successful prompt injection, the OCU filter SHALL recognise the marker `<$ocu--{name}|{label}>` and replace it with `{label}` in user-message strings and text parts. Only markers in the last user message SHALL append the existing sentence 「用户通过 / 指定使用 skill `{name}`，先阅读 `<available_skills>` 中它的 `SKILL.md` 再动手」, once per distinct name in encounter order. Earlier mentions SHALL only be rewritten. A binding with the same name SHALL NOT add another sentence. A binding SHALL NOT rewrite user content or change native mentions, non-text parts or earlier messages.

#### Scenario: Single marker

- **WHEN** the last user message is `请用 <$ocu--invoice-builder|invoice-builder> 生成发票` and there are no bindings
- **THEN** the forwarded message is `请用 invoice-builder 生成发票` and the system message ends with the instruction naming `invoice-builder`

#### Scenario: Repeated marker

- **WHEN** the same marker appears twice in the last user message
- **THEN** both are replaced and the instruction appears once

#### Scenario: No marker

- **WHEN** no message contains a marker and no binding qualifies
- **THEN** the body equals the body produced before this change

#### Scenario: Earlier and mixed-content mentions

- **WHEN** only a prior user message names `a` and the last user message contains an image plus text naming `b` with a Chinese label
- **THEN** each mention becomes its label, the image is unchanged and only `b` gets a manual instruction

### Requirement: Fallback without the filter

When no OCU filter runs, the marker SHALL still be removed from the forwarded text by Open WebUI's native mention stripping, which leaves `{label}`. This relies on `SKILL_MENTION_STRIP_RE` (`middleware.py:2293`) matching the `$` form, and on the unknown id `ocu--{name}` being skipped as a native skill (`:2775-2780`).

#### Scenario: Model without OCU filter

- **WHEN** a message with `<$ocu--invoice-builder|invoice-builder>` is sent to a model that has no OCU filter
- **THEN** the content forwarded to the model contains `invoice-builder` and not the raw marker

### Requirement: The dynamic skills manifest distinguishes data from markup

OCU SHALL keep the plain-text system prompt and the existing skill entry fields. The dynamically generated `<available_skills>` opening line SHALL be followed by the line `<!-- ocu-skill-list: escaped -->`. After applying the existing description length limit, the producer SHALL replace each code point forbidden in XML 1.0 with U+FFFD and then escape dynamic fields as XML text. This normalization SHALL apply only to the generated manifest, leaving upload acceptance and stored data intact. A description SHALL NOT introduce a skill, location or boundary into the manifest.

#### Scenario: A description contains markup

- **WHEN** the description includes `A & B`, tags or text resembling a second package
- **THEN** the generated list carries the marker, the parsed description retains the literal text up to the existing limit and the only entries are the real listed skills

#### Scenario: A legal package contains a character that XML cannot represent

- **WHEN** a stored package's YAML description decodes to text containing U+0001 and the same list contains a second valid package bound to the agent
- **THEN** the generated list parses with U+FFFD at that position and the model receives the instruction for the second package

### Requirement: The filter instructs only for available agent packages

For an agent request with a saved chat and an injected OCU prompt, the filter SHALL read the agent's `__model__.info.meta.ocuSkills` and append a reading instruction for each distinct qualifying name in binding order after manual instructions. It SHALL identify the agent binding separately from a user selection and tell the model to read that package's `SKILL.md` in `<available_skills>` first. It SHALL append at most one instruction per English name across both sources, giving priority to the explicit last-user marker.

The filter SHALL accept exactly one structurally valid, marked manifest with standalone boundaries from the OCU prompt selected for this request. Only string entries of an array matching the complete English upload-name grammar `[a-z0-9][a-z0-9-]{0,63}` SHALL qualify, and only when one direct skill entry pairs the exact name with `/mnt/skills/user/{name}/SKILL.md`. Text in descriptions, surrounding prose, user messages or pre-existing system messages SHALL NOT establish membership. Missing or ambiguous manifest data SHALL yield no inferred binding. The filter SHALL NOT change a shared prompt, add skills to an account, request new mounts or change feature selection.

The filter SHALL infer bindings only when `__model__.info.base_model_id` is a nonblank string. Missing, null, empty, whitespace-only or non-string values SHALL suppress implicit bindings even if `__model__.info.meta.ocuSkills` contains valid package names. Explicit user markers keep their normal behavior.

#### Scenario: Only an agent can supply an implicit binding

- **WHEN** a plain LLM carries `["invoice"]` explicitly or via `models.default_metadata` and an agent with a nonblank base model ID carries the same binding against the same eligible manifest
- **THEN** only the agent adds an implicit instruction
- **AND** an explicit last-message marker for `invoice` yields one manual instruction for either model

#### Scenario: An available binding needs no manual marker

- **WHEN** the agent binds `["invoice","report","invoice"]` and the current OCU manifest contains both exact user-package paths
- **THEN** the model receives one agent reading instruction for `invoice` followed by one for `report`, without a manual mention or user-text change

#### Scenario: Manual and bound names overlap

- **WHEN** the last user message selects `report` twice and the available agent bindings are `invoice` and `report`
- **THEN** the two markers become their labels and the system message adds the manual `report` instruction once, then the agent `invoice` instruction once

#### Scenario: Absent or misleading entries

- **WHEN** the binding `invoice` is absent from the request's user package list, including when it has not been added or has been disabled
- **THEN** there is no binding instruction for it, even if a built-in of that name, a longer name, a mismatched path, a description or a message contains matching text

#### Scenario: Malformed input or unavailable manifest

- **WHEN** the binding field is missing or not an array, or the manifest is absent, unmarked, duplicated or malformed
- **THEN** no binding instruction is inferred and valid manual markers retain their prior handling

#### Scenario: Mixed binding values

- **WHEN** the binding array is `[null,"","invoice",["report"],"A"]` and the marked list contains the user packages `invoice` and `report`
- **THEN** only `invoice` yields a binding instruction

#### Scenario: No injection

- **WHEN** the chat is temporary, injection is disabled, there are no messages or no authorized prompt can be obtained under the existing cache rules
- **THEN** no binding instruction is added and ordinary filter fallback and tool behavior are unchanged

#### Scenario: Reusing a prompt

- **WHEN** two agents with different bindings use the same cached prompt, or another user or video feature selection has a different manifest
- **THEN** each request sees only its own eligible instructions and the cached prompt, video feature header behavior and other requests' data are unchanged
