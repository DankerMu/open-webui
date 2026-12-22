# harness-vite-watch-scope Specification

## Purpose

Which paths a Vite dev server of this checkout watches (`server.watch.ignored` in `vite.config.ts`), so that a write outside app source does not reload a page under test.

## Requirements

### Requirement: The Vite dev server watches app source only

A Vite dev server started from this checkout SHALL watch, under the repository root, only `src/`, `static/`, SvelteKit's output directory, the root config files it reads (`vite.config.ts`, `svelte.config.js`, `tailwind.config.js`, `postcss.config.js`, `tsconfig.json`) and root dotenv files. A write to any other path under the root SHALL NOT reload or update a connected page. The rule SHALL match whole path segments from the root. It SHALL NOT apply under Vitest.

#### Scenario: A non-source write does not reach the page

- **GIVEN** a dev server from the real config that has transformed `src/tailwind.css`
- **WHEN** an `.html` file and a `tsconfig.json` are written under `.run/`, and tracked files under `docs/`, `openspec/`, `e2e/`, `backend/` and a root `.md` file get a change event
- **THEN** the server logs no page reload, no full reload and no update for those paths

#### Scenario: A source edit still updates the page

- **GIVEN** the same dev server
- **WHEN** a module under `src/` that the server has loaded gets a change event
- **THEN** the server logs its update

#### Scenario: The isolated frontend still watches its own output directory

- **GIVEN** a dev server whose SvelteKit output directory is under `.run/`
- **WHEN** a file under `generated/` in that output directory changes
- **THEN** the server still sees the change
