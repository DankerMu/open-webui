## ADDED Requirements

### Requirement: Registry downloads are bound to a package generation

For every uploaded package, OCU SHALL validate the name under the existing registry-name rules, a generation of exactly 32 lowercase hexadecimal characters and a ZIP digest of exactly 64 lowercase hexadecimal characters before using them in any request, cache path or mount. The same checks SHALL apply to fresh registry data and cached user configurations. An invalid or unversioned entry SHALL be dropped without affecting built-in skills. A download SHALL carry both `generation` and `zip_sha256` from that entry. OCU SHALL verify the downloaded bytes against the requested SHA-256 before extraction or publication. It SHALL NOT retry a rejected request by name alone or substitute the current generation for an old reader.

#### Scenario: Legacy or malformed metadata

- **WHEN** a fresh or cached user configuration includes an unversioned entry, a path-like generation, a trailing newline or a malformed digest
- **THEN** no such entry reaches the prompt, download or mount list, and valid built-in entries still work

#### Scenario: Unexpected ZIP

- **WHEN** the registry returns a valid ZIP whose digest differs from the requested digest
- **THEN** no bytes are extracted or published and existing directories and manifest entries remain unchanged

#### Scenario: Stale metadata

- **WHEN** the registry rejects a cached generation and digest with 409 or reports deletion with 404
- **THEN** OCU neither retries by bare name nor uses another generation's bytes or mount
- **AND** a new download for a different generation requires a fresh eligible entry for that user

### Requirement: Mounted package directories are isolated across recreations

The cache directory relative to both the orchestrator and host cache roots SHALL be `generations/{generation}/{name}`. The manifest SHALL distinguish each pair of generation and name. Every cache lookup, refresh, offline fallback and mount selection SHALL be confined to that pair. OCU SHALL ignore legacy name-only cache data. A directory without a matching verified cache record SHALL NOT be mounted. A fresh successful configuration omitting a package SHALL take precedence over older user configurations. Only an offline lookup may fall back to a previously verified cache for the same user's eligible pair. Sandbox paths SHALL remain read-only at `/mnt/skills/user/{name}`. Existing archive validation and extraction limits still apply.

A successful in-place replacement SHALL refresh the original generation's directory, preserving the mounted directory identity. Recreating a deleted package SHALL use a separate directory even if its bytes, name and owner are identical. Concurrent refreshes SHALL NOT cross generations or publish an unverified manifest entry.

#### Scenario: Private recreation with a running reader

- **WHEN** B has mounted A's published package, A deletes it and recreates it privately, and A refreshes the cache
- **THEN** A's new mount source differs from B's old source, both target the same read-only container path and B's old directory never receives A's new content
- **AND** a successful new registry response for B supplies no mount for that package

#### Scenario: Identical ZIP followed by a private edit

- **WHEN** the new private generation initially contains the same ZIP as the deleted one and the owner later replaces its contents
- **THEN** only the new generation's directory is refreshed and an old reader's mount stays on the deleted generation

#### Scenario: Administrator takes over a name

- **WHEN** an administrator recreates a deleted owner's package and a previous reader's offline configuration names only the old generation
- **THEN** the reader can at most mount a previously verified directory for that old generation, never the administrator's new one
- **AND** if only the new directory or a legacy name-only directory exists, there is no fallback mount

#### Scenario: Ordinary replacement

- **WHEN** a live package is replaced without deletion and its authorized refresh downloads bytes matching the new digest
- **THEN** the directory serving existing mounts remains the same and reflects the replacement after refresh
- **AND** the manifest records the verified digest for the same name and generation

#### Scenario: Old download finishes after a new generation was cached

- **WHEN** a download authorized before deletion finishes after a reader of the recreated package has filled the new cache
- **THEN** it can update at most the old generation's directory and manifest entry and leaves the new generation untouched
