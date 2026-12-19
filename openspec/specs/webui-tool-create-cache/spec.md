# webui-tool-create-cache Specification

## Purpose

A created tool's module enters the process's tool cache, and its cache directory is made, only after the tool's row is stored, so a failed or losing create leaves the cache as it was (#1201).

## Requirements

### Requirement: A created tool is cached only after it is stored

When a tool is created, the system SHALL put its loaded module into the process's tool cache, and create its cache directory, only after the tool's row was stored. A create whose insert fails SHALL leave the cache and the cache directory as they were.

#### Scenario: The insert fails

- **WHEN** a tool create loads its module but storing the row fails
- **THEN** the route answers an error, the tool cache has no entry for that id, and no cache directory for it is created

#### Scenario: A concurrent create of the same id loses

- **WHEN** a second create of an id that another create has just stored fails at the insert
- **THEN** the cache still holds the module of the stored tool

#### Scenario: A create succeeds

- **WHEN** a tool is created and stored
- **THEN** its module is in the tool cache and its cache directory exists, as before
