# chat-request-failure Specification

## Purpose

A completion request that fails as a whole leaves none of its replies pending: every model's reply of that send shows the failure and ends (#1258).

## Requirements

### Requirement: A request that fails as a whole ends every reply it asked for

When a message is sent to several models and its request fails as a whole, by a rejected request or by an error answer, every reply of that send that is still pending SHALL show the failure and SHALL end. The chat SHALL NOT stay busy. A reply that already ended, and a reply that belongs to another request, SHALL NOT change. An error that arrives for one model only SHALL end only that model's reply.

#### Scenario: An error answer to a first send to several models

- **WHEN** a new chat's first send to two models is answered with an error
- **THEN** both replies show the failure, no reply is pending, and the Stop button is not shown

#### Scenario: A rejected first send to several models

- **WHEN** a new chat's first send to two models is rejected
- **THEN** both replies show the failure, and no reply is pending

#### Scenario: The composer after such a failure

- **WHEN** the user then sends another message from the composer
- **THEN** the composer refuses as after any failed reply: nothing is sent and nothing is queued

#### Scenario: Regenerate after such a failure

- **WHEN** a message was queued while that send was in flight, and the user regenerates one of the failed replies and its answer names the chat
- **THEN** the queued message goes out once, with that chat's id, after the regenerated reply ends
