## Decisions

- Name from the target inventory's `ocu_source_sha` and `webui_source_sha`, each lowercased and cut to 12 characters, joined by `-`. An inventory without `webui_source_sha` is already invalid for retarget (check that `retarget_runtime` validates it, or make it); never fall back to the OCU-only name.
- The existence check (`os.path.lexists`) and the refusal text stay; only the name changes.
- grep the repo (docs, scripts, tests) for `before-` and update every reference to the backup name.
