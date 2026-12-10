## MODIFIED Requirements

### Requirement: Provider models visible to all users

In the production-like deployment, a provider model SHALL be visible to and usable by ordinary users once an administrator has made it public. The deployment SHALL NOT bypass model access control, so a provider model that no administrator has made public SHALL be offered to administrators only.

#### Scenario: Non-admin model choice

- **WHEN** an administrator has made the provider models public and a non-admin user opens the model selector
- **THEN** the provider models are listed and a chat with one of them succeeds with the Computer Use tool

#### Scenario: Before the administrator's step

- **WHEN** a non-admin user opens the model selector after a fresh bootstrap, before any provider model has been made public
- **THEN** no provider model is listed
