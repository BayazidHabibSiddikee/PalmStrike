# Security and privacy audit

**Checked:** 2026-12-21  
**Branch:** `feature/palmstrike-combat`  
**Scope:** repository source, locked dependencies, quality workflow, and read-only GitHub repository settings.

## Verified controls

- Webcam initialization requests video only with `audio: false`. Hand landmarks and weapon-marker pixels are processed in the browser. No camera-frame upload path was found in `src`.
- The Node WebSocket server caps payloads at 16 KiB and disconnects clients exceeding 90 messages per second. The Cloudflare Worker applies the same message limits in its room handler.
- Room invite codes use cryptographic random generation in both the Node server and Cloudflare Worker.
- Combat damage, weapon IDs and match state are checked by the server. Weapon selection is constrained to registered IDs and the proper mode.
- Cloudflare voice operations require a random per-connection `voiceToken`, look up the connection in its room, and reject spectators. Voice secrets are read by the Worker and the health route exposes only configured booleans.
- The quality workflow sets `contents: read` and uses a frozen Bun lockfile install.
- External quality-workflow actions are pinned to reviewed full commit SHAs. Dependabot checks the GitHub Actions ecosystem weekly.
- Dependabot version updates use a seven-day cooldown. GitHub documents that cooldown applies to version updates and not security updates. [Dependabot cooldown options](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#cooldown)
- Trivy 0.77.0 found zero HIGH or CRITICAL dependency vulnerabilities in `bun.lock` on this date.
- Trivy secret and misconfiguration scanning, excluding generated `node_modules` and `dist`, found no tracked project findings.

## Findings and remaining work

| Priority | Finding | Evidence | Follow-up |
| --- | --- | --- | --- |
| High | `main` has no branch protection and the repository has zero rulesets. | Read-only GitHub API reported `protected: false`; ruleset count was 0. | Configure a ruleset requiring pull requests and the quality workflow, disallow force pushes and deletion, and require the latest commit to pass. This needs a repository setting change outside this checkout. |
| Medium | Repository Actions policy currently allows all actions. | Read-only Actions permissions API. | Restrict allowed actions to the approved set. This is an external repository setting. |
| Medium | No edge-level connection or room-creation rate limit was found. Existing 90 messages/second limit is per WebSocket connection, so it does not bound rapid connection churn or room creation across connections. | Worker and Node room handlers; no rate-limit binding or middleware in repository configuration. | Configure Cloudflare edge rate limiting for room creation and handshake abuse. Add automated abuse tests for the chosen limits. |
| Resolved | Google AdSense JavaScript and Google Fonts CSS previously loaded without ad placements or a documented consent policy. | `index.html` and the 2026-12-22 browser network regression. | Removed the AdSense JavaScript while retaining the publisher verification meta tag, and self-hosted the used OFL font files. Reopen before adding ad placements or another third-party resource. See `docs/THIRD_PARTY_NOTICES.md`. |
| Low | Gitleaks reported two generic API key matches. Both were verified as false positives: the save localStorage namespace in `src/storage.ts` and the public AdSense publisher identifier in `index.html`. No credential value was found. | Gitleaks scanned 84 commits; report was inspected with secret values redacted. | Keep scanning and re-review if the matching lines change. |
| Low | A Trivy misconfiguration scan that included `node_modules` reported the `comlink` package's development Dockerfile. The Dockerfile is not used by PalmStrike deployment. | `node_modules/comlink/Dockerfile`; findings disappear when generated directories are excluded. | Continue scanning the lockfile and tracked deployment configuration. Do not edit package-owned files. |

## Validation commands

- `gitleaks detect --source . --redact --no-banner --exit-code 1` — exit 1 for two reviewed false positives described above.
- `trivy fs --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --quiet .` — 0 dependency findings in `bun.lock`.
- `trivy fs --scanners secret,misconfig --severity HIGH,CRITICAL --exit-code 1 --quiet --skip-dirs node_modules --skip-dirs dist .` — no tracked project secret or misconfiguration findings.
- Read-only GitHub API checks for `main` protection, repository rulesets, and Actions permissions. No repository settings were changed.
- Verified pinned action SHAs against GitHub's commit endpoint for their release tags.
- Semgrep `p/security-audit` scanned 55 source, server, Worker, script and configuration files with no findings. Generic auto rules flagged the expected dynamic ad/font resources, a local-only Playwright URL setting, trusted GLB JSON rewriting, and Dependabot cooldown; code context was inspected. Seven general auto-rule timeouts affected bundled MediaPipe WASM and one large app source file, so the focused security ruleset is the completed Semgrep evidence.

This audit is source and configuration evidence. It is not a penetration test, Cloudflare account configuration audit, production traffic abuse test, or assurance that every dependency and deployment surface is secure.
