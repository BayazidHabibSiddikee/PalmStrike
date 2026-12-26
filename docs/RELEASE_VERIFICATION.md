# Release verification

## Browser media access

The local suite passed 392 tests. Chromium verified camera and microphone
diagnostics on an insecure HTTP hostname and in a permissions-blocked iframe.
The HTTP check also exposed and verified a fix for local ID creation when
the browser does not provide `crypto.randomUUID()`. The browser still requires
HTTPS or localhost for device access.

## Arena presentation

The local suite passed 388 tests. Shadow-frustum tests cover dispersed
fighters, sun direction and sub-texel stability. The village grove uses
instanced branch sprays with blended normals. A staged Chromium training
session rendered the updated scene without page errors. Target-device
frame rates and subjective visual quality still need hardware review.

## Opponent sequence adaptation

The local suite passed 386 tests. New checks cover repeated three- and
four-punch patterns, unexpected actions, idle expiry and delayed reactions.
The opponent retains its normal attack telegraphs.

## Continuous wrist control

The local suite passed 382 tests. Camera landmark tests cover relative palm
depth, independent hand tracking and bounded depth estimates. Skeleton tests
exercise tracking and return to guard on the four bundled VRM 0.x models and
a generated VRM 1.0 humanoid. Physical camera depth accuracy remains unverified.

## Nested static hosting

The staged production build was served under `/PalmStrike/` on localhost.
Chromium entered a duel with a synthetic camera and verified successful
responses for the hand model, default player VRM and release manifest.
The check also rejected HTTP requests outside the configured path, except API
requests. The full local suite passed with 377 tests, along with lint, build,
bundle budget and Worker syntax checks. Physical devices and a live hosting
provider were not tested by this check.

The production Chromium checks `check-keyboard-browser.cjs` and
`check-keyboard-online-browser.cjs` verified camera-free training and
authoritative duel movement on localhost. The online check used one rendered
client and one WebSocket peer.

## Two-browser online duel check

`scripts/check-duel-browser.cjs` passed against the local production server.
Two independent Chromium contexts used synthetic cameras to create and join a
1v1 room, ready up, start, and display the active duel HUD without a pause
overlay or page errors. Rendering was alternated between clients to reduce
software WebGL load. Simultaneous rendering, physical tracking and remote
network conditions remain unverified by this check.

The following checks were run against commit `daefba3` on the local feature branch.

| Check | Result |
| --- | --- |
| Bun 1.4.5, `bun run lint` | Passed |
| `bun run test` | 279 passed |
| `bun run build` | Passed |
| `bun run check:bundle` | Passed |
| `node --check cloudflare/worker.js` | Passed |
| Built asset inventory | Passed with `--inventory-only --dist` |
| Strict built asset release gate | Failed with seven pending permission reviews |
| Production HTTP health and readiness | Both returned success |
| Production Chromium camera startup | Entered the game with a synthetic camera |

The Chromium run used the production server and the repository's
`scripts/check-camera-startup-browser.cjs`. It verified the game transition and
round display. Physical camera and microphone behavior, live multi-device
gameplay, deployed voice connectivity and target-device frame rates still need
verification.

Before publishing, resolve the permission reviews described in
`docs/DEPLOYMENT.md` and run the strict gate again. Review repository history
separately before making it public. A passing inventory check alone does not
authorize distribution.

## Local feature branch verification

At `4ac5e27`, the local feature branch passed lint, all 286 automated tests,
the production build, the bundle budget and Worker syntax checks. The build
still reports a large-chunk advisory. Voice recovery tests cover stalled
requests, blocked playback and replacement tracks. Live voice service and
physical microphone testing remain unverified.

The remote repository's `main` was at `37f0f7c` and its
`codex/full-combat-transformation` branch was at `333aca5` when checked.
The local `feature/palmstrike-combat` branch was not present on the remote.
No deployment or merge was performed.

## Round presentation and Arcade recovery verification

At `5ba507c`, lint, all 291 automated tests, the production build, bundle
budget and Worker syntax checks passed. A production Chromium run entered
gameplay using a synthetic camera. The new tests cover saved-score recovery,
final knockout poses and time-limit decisions. The browser run does not
verify a complete match or physical hand tracking.

## Round lifecycle browser check

At `9d19ba3`, lint, 294 tests, the production build, bundle budget and
Worker syntax passed. The local development browser check
`scripts/check-round-lifecycle-browser.cjs` verified an automatic round
transition under software rendering, then exercised timed victory and
knockout defeat with deterministic simulation steps. It injects outcomes
in the test browser and does not validate physical gestures or hit detection.
The test handle is inserted into the browser's development response only.

## Static scene and adaptive resolution verification

At `2192e60`, lint, 297 tests, the production build, bundle budget and
Worker syntax passed. The shipped village dojo batches 195 source meshes
into nine material groups. A geometry test compares world-space vertices
and normals before and after batching. Production Chromium camera startup
also passed. These checks establish geometry preservation and reduced
mesh count. Representative-device frame rates remain unmeasured.

## Animation pose isolation

At `180abda`, lint, 301 tests, the production build, bundle budget and
Worker syntax passed. Tests exercise held unarmed clip poses alongside
procedural updates on all four bundled VRM skeletons. Production Chromium
camera startup passed using a synthetic camera. Physical tracking and visual
animation quality still require representative-device playtesting.

## Opponent timing verification

At `080da2f`, lint, 305 tests, the production build, bundle budget and
Worker syntax passed. Seeded tests cover combo spacing and delayed reactions
to observed misses, including short strikes that finish before the reaction
delay. Counters retain their telegraph and expire after the observation window.
Human playtesting is still needed to assess difficulty and feel.

## Replay control recovery

At `7a214a5`, lint, 308 automated tests, the production build, bundle
budget and Worker syntax checks passed. The local Chromium check
`scripts/check-replay-seek-browser.cjs` exercised dragging outside the
slider, keyboard seeking and pointer cancellation. Replay controls now
recover when a pointer gesture is interrupted and expose their position
to assistive technology.

## Duel camera continuity

At `3d1ae33`, lint, 310 automated tests, the production build, bundle
budget and Worker syntax checks passed. Camera damping now follows an arc
around the duel focus when fighters exchange sides. Tests cover opposite
camera positions, angle wrapping and recovery from a centered camera.
Visual comfort during rapid crossings still needs human playtesting.

## VRM foot grounding

At `033de7c`, lint, 313 automated tests, the production build, bundle
budget and Worker syntax checks passed. Grounded poses now use a bounded,
smoothed vertical correction based on each foot's calibrated rest height.
Tests cover missing feet, correction limits, reset behavior and procedural
walking on all bundled VRM skeletons. Airborne and cinematic poses release
the correction. Sole contact and visual comfort still need playtesting.

## Production 4v4 browser verification

`scripts/check-team-browser.cjs` passed twice against the production server.
A Chromium game client created a room using the UI and entered the 4v4 HUD
with seven additional local WebSocket clients. All peers received the
fighting state, balanced teams and a movement update. The browser used a
synthetic camera. This verifies one rendered client and seven protocol
clients on localhost, with no physical tracking, remote network conditions
or eight simultaneous renderers tested.

## Webcam input lifecycle

At `9aca4da`, lint, 315 automated tests, the production build, bundle budget
and Worker syntax checks passed. The webcam provider clears held input on
stream changes and drops expired gesture events. A production Chromium
startup initially timed out in the video stage under software rendering.
After extending the video startup allowance from 10 to 30 seconds, the
synthetic-camera smoke test entered gameplay. Physical camera startup and
tracking still need device testing.

## Reviewed asset staging

At `4c9fa32`, lint, 316 tests, production build, bundle budget and Worker
syntax passed. The staging command excluded six pending assets. Chromium
entered gameplay with a synthetic camera from the staged files, and the Node
server reported readiness when pointed at the staged directory. The full
build still contains pending assets and cannot pass the strict release gate.
The staged build has fewer available animations and needs visual review.

## Unarmed procedural contact timing

At `fa40ae8`, lint, 319 tests, build, bundle budget and Worker syntax passed.
The procedural fallback anticipates, extends at the simulation contact phase,
and recovers smoothly. Tests on all four bundled VRM skeletons confirm each
hand can extend independently without motion assets. The release staging
command also passed. Visual timing still needs human playtesting.

## Production route failures

At `42f86b7`, lint, 319 tests, build, bundle budget and Worker syntax passed.
A production server integration test verifies that missing asset files and
unknown API endpoints return 404, while client-side game routes still serve
the entry page. This makes missing deployment files visible to clients.

## Boss phase transition

At `0244278`, lint, 321 tests, build, bundle budget and Worker syntax passed.
Boss phases are now explicitly enabled for the boss arena. Tests verify that
the transition clears an interrupted attack and parry, stays neutral briefly,
and does not trigger for regular or training opponents. The cinematic and
subsequent fight still need human playtesting.

## Unarmed footwork and VRM recovery

At `c07fdbf`, lint, 339 automated tests, the production build, bundle
budget and Worker syntax checks passed. Seeded tests cover eased lateral
movement, alternating direction and suppression during committed actions,
training and hitstun. The previous VRM recovery change was also checked in
Chromium with bundled models and a corrupt opponent model. Footwork feel
and physical camera tracking still need human playtesting.

## Staged startup and manifest recovery

Lint, 341 tests, the production build, bundle budget and Worker syntax passed.
The optional motion manifest now has a bounded request and retries after
transient failures. Tests cover missing, malformed and stalled responses.
The staged build excluded six pending assets. Its local production server
returned healthy status, and Chromium entered the game with a synthetic
camera. This does not establish physical device compatibility.

## VRM 1.0 and camera startup verification

The feature branch passed 351 automated tests, lint, production build, bundle
budget and Worker syntax checks. Production Chromium verified startup with
external requests blocked and persistence of the camera mirroring preference.

A generated VRM 1.0 humanoid test verifies required bone mapping, playback of
bundled locomotion, and procedural fallback. Local browser checks also imported
a supplied VRM 1.0 and a supplied VRM 0.x model and exported both byte-for-byte.
The VRM 1.0 model restored after a browser reload. These supplied files are not
included in the repository. Visual quality on physical devices remains unverified.

## Microphone and keyboard browser checks

Production Chromium verified that the local microphone test reports a simulated
permission denial, retries successfully, displays a nonzero input level from a
generated test tone, and releases audio tracks when stopped or when settings
close. The device selection check also verifies that saving a preference does
not open the microphone. These checks use synthetic input and do not verify
physical microphones, browser permission dialogs on every platform or remote
voice connectivity.

The online keyboard check verified movement through the input hub and server
replication in a local duel. The production build, bundle budget and Worker
syntax checks passed. The automated suite passed all 371 tests.

## Release-cleared unarmed motion pack

The staged production build loaded the CC0 unarmed pack in Chromium and
completed keyboard training without camera access. The pack includes eight
motions. Retargeting tests cover both punch sides at contact on generated VRM
1.0 skeletons with and without optional shoulder bones. A missing shoulder's
rotation is folded into the upper arm. The preferred supplied motions remain
available in the development build.

Skeleton-only checks also retarget all eight clips to each of the four
bundled VRM 0.x models and verify forward reach for both punches. The
released idle uses the fighting guard overlay.

The pack reproduced byte-for-byte from its pinned source archive. Lint, all
374 automated tests, production build, bundle budget, Worker syntax and asset
inventory checks passed. The strict full-build release gate still reports five
pending assets. The staged release excludes those assets.

## Eight browser clients

`scripts/check-team-eight-browser.cjs` passed against the staged production
server. Eight independent Chromium contexts joined through the room UI,
entered 4v4 with balanced teams and each sent keyboard movement that all
clients received. Rendering was resumed one client at a time to accommodate
software WebGL. This check does not establish eight simultaneous 60 FPS
renderers or behavior over a remote network.

Run with Playwright and Chromium installed and set
`PALMSTRIKE_TEST_URL` to the local server URL. Set `CHROMIUM_PATH` when
using a separately installed Chromium binary.

## Deployment preflight on 2026-12-26

The default public arena health endpoint returned a Cloudflare Durable Objects
response with CORS enabled. It did not report the current voice readiness
fields, so `bun run check:deployed-worker --require-voice` failed. The local
Worker changes have not been deployed. Voice and rate-limit bindings need
verification on an authorized staging deployment before release.

The local `release-dist/` directory was generated from the production build.
Its Node server returned healthy and ready responses, served the cleared
motion pack, and omitted all five pending assets. Staging now makes the
output directory traversable by a separate static-server user on POSIX.

The isolated Cloudflare staging configuration passed a CLI dry run and a
local Worker smoke test. The local runtime reported bound rate limits, accepted
a duel join and replicated 4v4 movement to eight protocol clients. Voice secrets were absent in the local
check. No Cloudflare deployment was performed.

## Hook and knockback fallback verification

The cleared motion pack now includes a right hook and knockback. Tests verify
hook contact timing and forward reach on all four bundled VRM 0.x models.
The VRM 1.0 retargeting checks cover both new clips. The pack reproduced
byte-for-byte from the pinned archive. All 393 tests, lint, build, bundle
budget and Worker syntax checks passed. The staged server served the updated
pack. Five pending assets remain excluded from the staged release.

## Guarded locomotion

Cleared walking and running clips now retain the fighting guard. Backward
movement crossfades through a separate reversed walking action. Tests verify
guard height and unchanged leg rotations on all four bundled VRM 0.x models.
All 394 tests and the build checks passed. Chromium completed the four keyboard
training drills against the staged build without camera access.

## Camera disconnect recovery

Camera disconnects, stalled tracking and explicit stops now clear the same
gesture history and held input. Tests cover stale disconnect events and ensure
the next camera session starts with rearmed detectors. All 395 tests, lint,
build, bundle and Worker syntax checks passed. Synthetic camera startup also
entered the staged game in Chromium.

## Replay movement

Replay frames now retain each fighter's local movement direction and
interpolate it during playback. Older recordings recover direction from
positions and facing, with round resets excluded. All 398 tests, lint, build,
bundle and Worker syntax checks passed.
The local Chromium development smoke test also recorded backward keyboard
movement and verified its direction after replay seeking.

## Arcade completion history

The title menu now shows the last completed Arcade route, including difficulty,
total points and recorded round results for each stage. The view remains
available while another run is in progress. Older records without stage
results show that the result is unavailable. All 399 tests and build checks
passed. Production Chromium verified the saved active and completed routes.

## Opponent observation timing

Adaptive defense at a decision boundary now waits for the reaction delay after
the latest player action. Seeded tests cover fresh and observed sequences at
all four difficulty levels. All 400 tests, lint, build, bundle and Worker syntax
checks passed.
