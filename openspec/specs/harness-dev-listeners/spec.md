# harness-dev-listeners Specification

## Purpose

How the dev-server harness (`scripts/dev-bg.sh`) finds the processes that listen on its ports: from the socket table on macOS, from `lsof` elsewhere, and never reading a scan it cannot read as a free port.

## Requirements

### Requirement: On Darwin the port scan reads the socket table

On Darwin, `scripts/dev-bg.sh` SHALL take the processes that listen on a port from `netstat -anv -p tcp`: the rows whose protocol starts with `tcp`, whose state is `LISTEN`, and whose local address has the port as its last dot-separated component. The pid of a row SHALL be the digits after the last colon of its `name:pid` field, and that field SHALL be located from the end of the row at the offset the header gives (the number of header tokens after `process:pid`), never at a fixed position. Each pid SHALL be reported once. Darwin SHALL run no `lsof` query that is not limited to one process. On every other system the scan SHALL be `lsof -w -nP -tiTCP:<port> -sTCP:LISTEN`, unchanged.

#### Scenario: This checkout's server is found

- **WHEN** this checkout's backend listens on its port on Darwin and `dev-bg.sh status` runs
- **THEN** the status reports it as this checkout's, and no `lsof` call without `-p` was made

#### Scenario: A foreign listener is named

- **WHEN** a process whose working directory is outside this checkout listens on the port and `dev-bg.sh stop` runs on Darwin
- **THEN** the process keeps running, the output names the port, its pid and its command, the exit code is 0, and no `lsof` call without `-p` was made

#### Scenario: Listeners on IPv6 rows only: two rows of one process, a name with spaces

- **WHEN** the table holds two `tcp6` rows, on `::1.<port>` and on `fe80::1%lo0.<port>`, for one process whose name holds spaces and a colon, a `tcp46` row on `*.<port>` for a second process, and no `tcp4` row for either
- **THEN** each of the two pids is reported, once

#### Scenario: A row of the port that is not a listener

- **WHEN** the table holds a row on `127.0.0.1.<port>` in state `TIME_WAIT`, as a server that was just stopped leaves behind
- **THEN** its process is not reported for `<port>`

#### Scenario: Another port that ends or begins with the same digits

- **WHEN** the table holds `LISTEN` rows on `127.0.0.1.1<port>` and on `127.0.0.1.<port>0`
- **THEN** their process is not reported for `<port>`

### Requirement: A scan that cannot be read is a failure, never a free port

When the scan's tool is missing, exits with a failure, prints a table without the `process:pid` column, or prints a matching row whose pid cannot be read, `start`, `stop` and `status` SHALL exit with code 2 and a message that names the tool. A missing tool is caught by the requirement check (`dev-bg.sh:14-19`) before anything else runs, so nothing is signalled and no pidfile is removed. A scan that fails at run time fails `stop` after `stop_one` has handled the pidfile (`dev-bg.sh:81-90` precede the sweep at `:96`), exactly as an `lsof` failure does today; `start` fails in its preflight (`:113-114`) before staging or starting anything.

#### Scenario: netstat is missing on Darwin

- **WHEN** `dev-bg.sh stop` runs on Darwin with no `netstat` on the path
- **THEN** it exits 2 with `requires netstat`, signals nothing and keeps the pidfile

#### Scenario: A matching row without a readable pid

- **WHEN** the table holds a `LISTEN` row for the frontend port whose `name:pid` field does not end in a colon and digits
- **THEN** `dev-bg.sh stop` exits 2 with `netstat failed on port <port>`

#### Scenario: netstat exits with a failure

- **WHEN** `netstat` prints a valid table and exits 1
- **THEN** `dev-bg.sh stop` exits 2 with `netstat failed on port <port>`

#### Scenario: The table has no pid column

- **WHEN** `netstat` prints a title and a header without `process:pid`
- **THEN** `dev-bg.sh stop` exits 2 with `netstat failed on port <port>: no process:pid column`, and `dev-bg.sh status` exits 2 and does not report health as OK

#### Scenario: lsof is missing

- **WHEN** `dev-bg.sh stop` runs with no `lsof` on the path, on any system
- **THEN** it exits 2 and names `lsof`, as before: ownership needs it

### Requirement: A listener the scan does not list is not trusted

When the port answers but the scan lists no listener for it, `status` SHALL report that the listener is not this checkout's and SHALL NOT report health as OK.

#### Scenario: An answering port without a listed listener

- **WHEN** something answers `/health` on the backend port and the scan lists no pid for the port
- **THEN** `dev-bg.sh status` exits 1 with `health: listener on <port> is not this checkout's`

### Requirement: Stop waits for its own dying listeners and never names them foreign

`scripts/dev-bg.sh stop` SHALL remember every listener pid it has classified as owned: those owned right before it signals the pidfile's process group, and those its sweep signals. In the sweep, a remembered pid that no longer attributes to this checkout SHALL be waited for until its listener is gone, SHALL NOT be signalled again and SHALL NOT be named as a foreign listener. A remembered listener that outlasts the wait SHALL fail `stop` with exit 1, as an owned survivor does. A pid never classified as owned SHALL be named foreign and left running, as before.

#### Scenario: The killed server is still exiting

- **WHEN** `stop` kills its own server and the next scan still lists the server's pid, whose working directory can no longer be read
- **THEN** `stop` waits until the row is gone, prints no foreign-listener line and exits 0
