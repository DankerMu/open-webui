## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 3. Evidence

- a. OCU pytest, red first: backup includes the component (manifest + checksum); restore to a new root reproduces the bytes and rebinds the key; empty file round-trips; symlink at backup refused; pre-#712 backup restores with an empty file, the key and the message; activate of an older release fixture not refused over newer bind paths (or, if the design keeps it, the refusal documented and tested).
- b. Mutation proof: drop the rebind; drop the component from backup.

## 4. Implement

- [x] 4.1 Backup/restore of the company prompt + rollback check (#715).
