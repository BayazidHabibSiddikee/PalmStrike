# CC0 unarmed motions

The release fallback contains ten unarmed clips from the KinemIQ export of
Quaternius's Universal Animation Library. The source archive identifies the
motion and mannequin as CC0 1.0. Quaternius also publishes the library under
[CC0](https://quaternius.com/packs/universalanimationlibrary.html).

The source is the [KinemIQ dataset](https://huggingface.co/datasets/Kinemiq/free-game-animations/tree/6a6edb571a1be3441d777298aa0e6eb078228d94)
at revision `6a6edb571a1be3441d777298aa0e6eb078228d94`.
The GLB ZIP SHA-256 is
`64ca5ab4a92c9da079c5e88ca509391b0a58a24ccf2a1307b16e2f0fc6b23ffc`.
The included motions are relaxed idle, forward walk, forward jog, left jab,
right cross, right hook, head hit reaction, knockback, backward fall and getting up. Meshes and
finger curves are omitted. The pack reconstructs the skeleton rest rotations
from the source mannequin's inverse bind matrices. Translation curves are
omitted so the simulation retains control of movement.

To reproduce, download the pinned `KinemIQ_Free_Animations_CC0_GLB.zip`
and run `node scripts/pack-cc0-unarmed.mjs /path/to/archive.zip --check`.
The script requires the `unzip` command. Omit `--check` to regenerate.

These clips are used for unarmed states when the preferred supplied motion is
unavailable. The procedural pose remains available while loading or on failure.
The hook's peak extension is mapped to the simulation's strike contact phase.
Backward movement uses a separate reversed walking action so it can crossfade
with forward movement. A guard overlay keeps both hands raised during the
cleared idle and locomotion clips while preserving their leg animation.
