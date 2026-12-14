## ADDED Requirements

### Requirement: Stop waits for its own dying listeners and never names them foreign

`scripts/dev-bg.sh stop` SHALL remember every listener pid it has classified as owned: those owned right before it signals the pidfile's process group, and those its sweep signals. In the sweep, a remembered pid that no longer attributes to this checkout SHALL be waited for until its listener is gone, SHALL NOT be signalled again and SHALL NOT be named as a foreign listener. A remembered listener that outlasts the wait SHALL fail `stop` with exit 1, as an owned survivor does. A pid never classified as owned SHALL be named foreign and left running, as before.

#### Scenario: The killed server is still exiting

- **WHEN** `stop` kills its own server and the next scan still lists the server's pid, whose working directory can no longer be read
- **THEN** `stop` waits until the row is gone, prints no foreign-listener line and exits 0
