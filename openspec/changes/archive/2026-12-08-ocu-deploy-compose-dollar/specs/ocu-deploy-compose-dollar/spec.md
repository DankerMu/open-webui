## ADDED Requirements

### Requirement: Deploy snapshots carry values unchanged

`deploy/up.sh` SHALL start each stack from the `docker compose config` document unchanged, and SHALL refuse to start any stack when the snapshot's `config --hash` differs from the source configuration's in the same run.

#### Scenario: Value containing a dollar sign

- **WHEN** a provider key is `fake$KEY` in the deploy shell and `up.sh` runs against real Compose
- **THEN** the container's variable is `fake$KEY` byte for byte

#### Scenario: Snapshot does not match the source

- **WHEN** the snapshot's hash differs from the source configuration's hash, or either hash command fails or prints nothing
- **THEN** `up.sh` exits non-zero naming the stack and runs no `compose up`

#### Scenario: Configuration without dollar signs

- **WHEN** no value contains `$`
- **THEN** every service's `config --hash` equals the one the previous `up.sh` produced, so nothing is recreated

### Requirement: runtime.env values load intact

`safe_dotenv_value` SHALL reject `;`, `&`, `|`, `(`, `)`, `<`, `>` and any backslash, in addition to the characters it rejects today.

#### Scenario: Shell metacharacter

- **WHEN** a value written to `runtime.env` contains `;`
- **THEN** bootstrap fails naming the variable

### Requirement: Provider-file values mean the same to the shell and to recovery

A provider-file line `KEY='value'` SHALL yield `value` both when the deploy shell sources the file and when recovery reads it with `parse_dotenv`.

#### Scenario: Quoted key with a dollar sign

- **WHEN** the provider file contains `DMXAPI_API_KEY='fake$KEY'` and recovery `activate` runs `up.sh`
- **THEN** `up.sh` receives `fake$KEY`
