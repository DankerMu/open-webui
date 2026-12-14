# e2e-chat-cleanup Specification

## Purpose

Browser cases close their page before deleting, through the API, a chat that page has open, so a request still in flight cannot log a console error against the deleted chat (#1183).

## Requirements

### Requirement: A browser case closes the page before deleting a chat it has open

A browser case SHALL close its page before it deletes, through the API, a chat that page has open, so that a request still in flight cannot log a console error against the deleted chat. A failure to close SHALL NOT skip the case's restore, and the case's error check SHALL still count every page and console error raised before the page closed.

#### Scenario: A request in flight during cleanup

- **WHEN** a case's chat page still has a request to that chat in flight and the case reaches its cleanup
- **THEN** the page is closed before the chat is deleted, and no 401 console error is counted against the case
