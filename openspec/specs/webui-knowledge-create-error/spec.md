# webui-knowledge-create-error Specification

## Purpose

A knowledge base that could not be created is reported as a failed create, not as a file that is already registered (#1202).

## Requirements

### Requirement: A failed knowledge create says the knowledge base was not created

When storing a new knowledge base fails, the knowledge create, external knowledge create and external source create routes SHALL answer 400 with a message saying the knowledge base could not be created. They SHALL NOT answer that a file is already registered.

#### Scenario: Storing the knowledge base fails

- **WHEN** any of the three create routes cannot store the new knowledge base
- **THEN** it answers 400 with the message that the knowledge base could not be created, and stores no knowledge base

#### Scenario: The external source create rolls its connection back

- **WHEN** the external source create cannot store the new knowledge base
- **THEN** it removes the connection it added, as before, and answers with the same message
