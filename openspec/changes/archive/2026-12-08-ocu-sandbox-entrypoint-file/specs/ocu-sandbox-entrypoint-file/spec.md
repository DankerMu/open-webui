## ADDED Requirements

### Requirement: The sandbox entrypoint is a repository file

The sandbox image SHALL install `/home/assistant/.entrypoint.sh` by copying a repository file, and the CLAUDE.md the entrypoint writes SHALL keep its Markdown headings. Apart from the restored `#` lines, the script SHALL be identical to the one the image ran before.

#### Scenario: New sandbox

- **WHEN** a container starts from the rebuilt sandbox image
- **THEN** `/home/assistant/.claude/CLAUDE.md` begins with `# Environment` and contains `## File Locations`, `## Output Rules`, `## Plan Mode — MANDATORY`, `## Verification`, `## Self-Improvement` and `## Useful Commands`
