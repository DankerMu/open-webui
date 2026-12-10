# e2e-skins-keyboard-picker Specification

## Purpose

Keep the browser case that drives the wallpaper skin picker from the keyboard deterministic, so a late refocus of the chat composer cannot turn the required browser check red (#1058).

## Requirements

### Requirement: The keyboard picker case converges through the menu opening

The browser case "the picker works from the keyboard" SHALL retry, as one unit, the focus walk to the Skin trigger, the `Enter` press and the check that the skin menu is visible. Each attempt SHALL start with the menu closed, and the case SHALL drive the trigger only from the keyboard.

#### Scenario: The composer takes focus after the walk

- **WHEN** the chat composer takes focus after the walk reached the Skin trigger and before `Enter` is pressed
- **THEN** that attempt's menu check fails within its short timeout, the next attempt closes any open menu, walks to the Skin trigger again and presses `Enter`, and the case continues once the menu is visible
