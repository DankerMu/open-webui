## ADDED Requirements

### Requirement: Embedded Markdown past the real quote depth is shown as plain text

The embedded Markdown preview SHALL show Markdown as plain text with its notice, without calling `marked.parse`, when marked would nest blockquotes deeper than 16 levels, whether the depth comes from `>` markers on one line or from quote lines following lazy continuation lines. Markdown nested at most 16 levels SHALL render as before.

#### Scenario: Lazy continuation nesting

- **WHEN** an embedded Markdown file under 30,000 characters alternates `> > quote` and plain continuation lines for thousands of lines
- **THEN** it renders as plain text with the notice, `marked.parse` is not called, and it finishes within the existing plain-text time bound

#### Scenario: Exactly at the limit

- **WHEN** an embedded Markdown file nests quotes exactly 16 levels deep, on one line or through continuation lines
- **THEN** it renders as quotes
