## Decisions

- Follow how the existing small file components are captured (read the backup component list in recovery_resources.py; e.g. how runtime-adjacent files or the skills cache are handled) — one more component, same manifest, checksum and restore path; no parallel mechanism.
- The file may be empty; an empty file is captured as empty. A symlink at backup time is refused (same rule as `read_org_prompt`).
- Rebinding: add `OCU_PROMPTS_DIR` to the set of runtime keys rewritten to the new root, so a restored deployment never points back at the old root.
- Old backups: the restore detects that the component is absent, creates `<new root>/prompts/system-prompt.md` empty (0644, dir 0755, root), writes the key, and prints one line naming the situation. Do not raise: the backup is otherwise valid, and refusing would make every pre-#712 backup unrestorable.
- Activate/rollback: investigate `verify_tracked_source` / `SOURCE_BIND_PATHS` against an older selected release; prefer the selected release's inventory or source as the authority for what must exist.
