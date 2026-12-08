## ADDED Requirements

### Requirement: Users can switch wallpaper skins from the chat top bar

The chat top bar SHALL offer a palette button that opens a picker with "None" and the nine skins (thumbnail and name each). Choosing an entry SHALL apply it immediately to the whole app, including the sidebar.

#### Scenario: Choose a skin

- **WHEN** the user opens the palette button and clicks a skin
- **THEN** the wallpaper of that skin is shown behind the sidebar, top bar and chat pane, and the picker marks that skin as current

#### Scenario: Choose None

- **WHEN** the user chooses "None" after a skin
- **THEN** `<html>` has no `data-skin` and no `--skin-*` property, and the computed backgrounds of the body, shell, sidebar, top bar, chat pane and input equal those before any skin was chosen

#### Scenario: Keyboard

- **WHEN** the user tabs to the palette button, opens it with Enter, moves to a skin and presses Enter
- **THEN** the skin is applied, and Escape closes the picker

### Requirement: A skin switches to its suggested mode

Choosing a skin SHALL set light/dark to that skin's suggested mode. The user SHALL be able to change light/dark afterwards without losing the skin. Choosing "None" SHALL NOT change light/dark.

#### Scenario: Dark skin from light mode

- **WHEN** the app is in light mode and the user chooses a skin whose suggested mode is dark
- **THEN** the app switches to dark mode and shows the skin

#### Scenario: Override after choosing

- **WHEN** the user then picks light mode in Settings
- **THEN** the app is in light mode and the skin stays

### Requirement: The skin choice follows the user

The choice SHALL be stored in the user's settings so it survives a reload and appears on another device after login. A stored skin that the release no longer knows SHALL be treated as "None". Pages outside the signed-in app SHALL never show a skin.

#### Scenario: Reload

- **WHEN** the user reloads the page after choosing a skin
- **THEN** the same skin is applied

#### Scenario: Another device

- **WHEN** the same user logs in from a second browser
- **THEN** the skin chosen on the first browser is applied, and light/dark stays that browser's own setting

#### Scenario: Unknown stored skin

- **WHEN** the user's settings name a skin id this release does not have
- **THEN** the app shows "None" and logs no error

#### Scenario: Save fails

- **WHEN** saving the choice to the server fails
- **THEN** the skin stays applied for this session and an error toast appears

#### Scenario: Sign out

- **WHEN** a user with a skin signs out
- **THEN** the sign-in page has no `data-skin`

### Requirement: Text stays readable on every skin

Sidebar entries, chat messages, the input box and the content of non-chat pages SHALL stay readable on every skin in both light and dark mode. Readability is judged by the orchestrator's review of the screenshots.

#### Scenario: Every skin, both modes

- **WHEN** each skin is shown in its suggested mode and in the other mode with a chat list, one user message, one assistant message and the input visible
- **THEN** the text of all three surfaces is legible in the screenshot and no console error appears

#### Scenario: Non-chat page

- **WHEN** a skin is active and the user opens `/workspace`
- **THEN** the page content sits on a readable backing
