# e2e-skins-keyboard-picker Specification

## Purpose

Keep the browser case that drives the wallpaper skin picker from the keyboard deterministic, so a late refocus of the chat composer cannot turn the required browser check red (#1058, #1121).

## Requirements

### Requirement: The keyboard picker case converges through the menu opening

The browser case "the picker works from the keyboard" SHALL retry, as one unit, the focus walk to the Skin trigger, the `Enter` press, the check that the skin menu is visible, the focus walk to the Starfield tile, its `Enter` press and the check that the tile is pressed. Each attempt SHALL start with the menu closed, and the case SHALL drive the trigger and the tile only from the keyboard.

#### Scenario: The composer takes focus after the walk

- **WHEN** the chat composer takes focus after the walk reached the Skin trigger and before `Enter` is pressed
- **THEN** that attempt's menu check fails within its short timeout, the next attempt closes any open menu, walks to the Skin trigger again and presses `Enter`, and the case continues once the menu is visible

#### Scenario: The composer takes focus during the walk to the tile

- **WHEN** the chat composer takes focus while the walk to the Starfield tile is under way, so that the walk never reaches the tile or `Enter` reaches another element
- **THEN** that attempt fails (the walk throws, or the tile check fails within its short timeout), the next attempt closes any open menu and repeats the walk to the Skin trigger, the menu opening and the walk to the tile, and the case continues once the Starfield tile is pressed
