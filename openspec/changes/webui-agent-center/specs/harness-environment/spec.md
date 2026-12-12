## ADDED Requirements

### Requirement: The harness's embedding endpoint is a closed local port

The shared harness environment SHALL set the OpenAI-compatible embedding endpoint of retrieval (`RAG_OPENAI_API_BASE_URL`) to a closed port on the loopback address, unless the parent supplies one, so that a backend started from it never sends content to an outside service when it embeds: creating or renaming a knowledge base embeds its name and description, and the code default is `https://api.openai.com/v1`, called without a total timeout. It SHALL set the endpoint's key (`RAG_OPENAI_API_KEY`) to empty unless the parent supplies one, since the code default is the parent's `OPENAI_API_KEY`. The embedding session trusts the environment's proxy settings: a parent proxy whose `NO_PROXY` does not cover the loopback address still receives the request, and this requirement does not change that.

#### Scenario: A knowledge base is created under the harness

- **WHEN** a knowledge base is created through the API of a backend started by `make dev-bg` on a data directory created after this change
- **THEN** the request answers 200 with the row, and the embedding failure the backend logs names the loopback address, not an outside host

#### Scenario: A data directory created before this change

- **WHEN** the data directory already holds a stored retrieval configuration
- **THEN** the stored value wins and the endpoint stays what it was until `make db-reset`
