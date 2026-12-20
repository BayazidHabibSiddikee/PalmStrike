# PalmStrike engineering instructions

- Preserve existing gameplay, user data, supplied assets and authoritative multiplayer rules.
- Work on the current feature branch. Never force-push, deploy or merge without explicit authorization.
- Inspect callers before changing shared interfaces. Keep procedural fallbacks for optional assets.
- Separate webcam pose estimation from server-owned combat, damage and equipment validation.
- Keep `TASKS.md` current and append evidence-backed outcomes to `PROGRESS.md` after implementation.
- Run focused tests after changes, then `bun run lint`, `bun run test`, `bun run build` and `bun run check:bundle` when applicable.
- Never claim a feature or gate passed without recorded command output. Document platform and asset limitations.
- Do not overwrite unrelated user files. `codex.sh` is user-owned and must remain untouched.

Read `ROADMAP.md`, `TASKS.md`, `ARCHITECTURE.md`, `TESTING.md` and `KNOWN_ISSUES.md` before resuming work.
