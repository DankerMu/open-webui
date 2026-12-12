---
id: 2026-12-12-harness-embedding-endpoint-loopback
title: The harness's embedding endpoint is a closed loopback port
kind: testing
status: implemented
date: 2026-12-12
supersedes: none
references: issue 1087; openspec change webui-agent-center
---

# The harness's embedding endpoint is a closed loopback port

## Problem

The harness disables the Ollama and OpenAI chat connections so that its checks need no model. It also sets `RAG_EMBEDDING_ENGINE=openai`, to keep the backend from loading a local embedding model, and set no endpoint for it. The code default is `https://api.openai.com/v1`.

Creating or renaming a knowledge base embeds its name and description. Under the harness that call went to the outside host with those texts as its content and an empty key (the key defaults to the parent's `OPENAI_API_KEY` or `OPENAI_API_KEYS` when the shell exports one); the 401 it got back was caught, so the request still answered 200. Measured on 2026-12-12: 0.63 s per knowledge base. The call has no total timeout, so a machine that cannot reach the host waits for the connection to fail: 5.0 s behind a local proxy with an unreachable address.

No browser or smoke check created a knowledge base until issue 1087 needed one.

## Decision

`scripts/dev-env.sh` exports `RAG_OPENAI_API_BASE_URL` as `http://127.0.0.1:9/v1` unless the parent supplies a value: the closed loopback port the harness already uses for the absent OCU service. It also exports `RAG_OPENAI_API_KEY` as empty unless the parent supplies one. The embedding fails at once and locally (0.009 s measured) and the knowledge base is created as before.

A stored retrieval configuration wins over the environment, as a stored permission record does: a data directory created before this change keeps its endpoint until `make db-reset`.

## Alternatives considered

- **Leave it and accept the outside call** — a check would depend on the network and send row names to a third party; offline it would wait on a call without a timeout.
- **Create knowledge rows without the route** — there is no route that skips the embedding; inserting through the model layer is what backend unit tests do and a browser check cannot.
- **A stub embedding server in the harness** — a process to start, stop and own for an answer no check reads.
- **Set a total timeout (`AIOHTTP_CLIENT_TIMEOUT`)** — bounds the wait and still sends the content out; it also changes every other outbound call of the backend.
- **Another embedding engine** — the local engine loads a model at start, which the harness avoids on purpose.

## Consequences

- The embedding session trusts the environment's proxy settings: a parent `HTTP_PROXY` or `HTTPS_PROXY` whose `NO_PROXY` does not cover 127.0.0.1 still receives the request. The harness does not change proxy settings.
- Under the harness every embedding fails. Checks may rely on rows, grants and bindings of a knowledge base, never on retrieval.
- The backend log of a harness run holds one `Failed to embed knowledge base … Cannot connect to host 127.0.0.1:9` line per created or renamed knowledge base. That is the expected outcome, not a defect.
- A developer who wants real embeddings in a harness stack sets `RAG_OPENAI_API_BASE_URL` before starting it, on a fresh data directory.
