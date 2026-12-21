# chat-oauth-redirect-lifetime Specification

## Purpose

Only a chat page that is still shown starts the automatic OAuth sign-in redirect (#1234).

## Requirements

### Requirement: Only a live chat page starts the automatic sign-in redirect

The automatic OAuth sign-in redirect that a new chat's setup starts for an unauthorized default tool SHALL be started only by a chat page that is still shown. A chat page that the user has left SHALL NOT start the redirect, even when its setup finishes after the user left.

#### Scenario: Leaving the home page while its setup is still loading

- **WHEN** the home page's new chat is still loading its setup lists, the selected model's default tools include one that needs an OAuth sign-in, and the user opens another page before the lists answer
- **THEN** no sign-in redirect starts when the lists answer, and the user stays on the page they opened

#### Scenario: A live home page still redirects

- **WHEN** the home page's new chat finishes its setup while it is shown, and the selected model's default tools include one that needs an OAuth sign-in
- **THEN** the sign-in redirect starts as before
