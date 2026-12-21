# e2e-skins-wallpaper-status Specification

## Purpose

Keep the per-skin browser case of the skins suite from failing on a wallpaper the shared browser context already cached, while it still fails on a wallpaper that does not load or is never requested (#1226).

## Requirements

### Requirement: The per-skin browser case accepts a revalidated wallpaper

The per-skin browser case in the skins e2e suite SHALL require that picking a skin requests that skin's wallpaper and that the response status is 200 or 304. It SHALL fail on any other status and when no wallpaper request is made.

#### Scenario: The wallpaper is already in the browser cache

- **WHEN** an earlier test in the same browser context has loaded the skin's wallpaper, and the server answers the revalidation with 304
- **THEN** the per-skin case accepts the response and goes on to its other checks

#### Scenario: The wallpaper fails to load

- **WHEN** the wallpaper request is answered with a 4xx or 5xx status
- **THEN** the per-skin case fails

#### Scenario: The wallpaper is never requested

- **WHEN** picking the skin makes no request for its wallpaper
- **THEN** the per-skin case fails when waiting for the wallpaper response times out
