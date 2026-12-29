# Restore clarity and familiar camera control

BHS reported that the scene was blurry and the opponent rendered normally while their hand-controlled fighter responded poorly. Compare against the earlier simple-camera beta (2beefef) instead of replacing the models or increasing gesture sensitivity at random.

## Clear image
- Remove the camera-specific .60/.35 pixel-ratio overrides. Auto and Smooth retain their selected graphics resolution (with the existing bounded Blood policy); Cinematic still opts out. Preserve the original model textures, geometry, colors and corrected wrists.
- Prioritize input with optional effects, shadows and scenery material simplification, and suppress only separate tagged MToon outline passes during severe camera contention. Restore each material's original visibility when leaving the mode; geometry, base material and skinned animation are untouched.

## Restore camera response
- Restore earlier camera negotiation of 320×240 ideal, with 30fps ideal, full frame and no microphone. A device may provide a larger frame; the existing adaptive capture guard still bounds it.
- Restore middle-knuckle steering/punch motion reference, wrist-to-knuckle scale and the earlier preview smoothing factor. Keep the improved anatomical identity assignment and corroborated scale/depth checks. No absolute depth inferred from wrist-relative Z.
- Previously, a pending fresh worker reading could overlap the previous sample's 400ms held-input expiry, erase motion history and reset the attack cooldown. Expired input is still neutral immediately, but preserve the prior timestamped motion sample only while a new frame really is in flight. The new result must itself be timely, the positions consecutively observed, and the identity unambiguous. A truly stale, empty or lost-hand observation cannot inherit strike velocity; the motion window is now up to 400ms rather than 260ms.
- No additional three-frame recovery blockade after the first timely result in an existing round. New arena entry still requires the separate initial three-hand-observation gate. Valid steering resumes immediately; only continuous observed motion can emit a punch.
- Moving two separated hands with one ambiguous/open pose now steers rather than accidentally carrying the slow guard. A fresh non-guard pose instantly releases held guard; intentional close guard and single-hand block remain. Earlier guard speed was 0.6 versus 2.9 units/sec, a 79% reduction. Punch and special priority fixes remain intact.
- No stale-frame attack, hidden camera processing, automatic pause merely because hands disappear, or changed online simulation.

Tests explicitly cover expiry overlapping an in-flight timely jab, true stale-result loss and fresh re-acquisition, close guard release into intentional movement, slower consecutive labelled jabs, exact resolution preservation and outline pass visibility restoration. No physical handset accuracy claim without the user's test.
