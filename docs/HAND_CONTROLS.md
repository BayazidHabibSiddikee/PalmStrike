# Webcam fighting controls

## Keyboard play

Select **Use Keyboard Controls** on the title screen to play without camera
permission. The choice applies to the current session. Select **Enable Camera**
to return to webcam controls.

| Keys | Action |
| --- | --- |
| WASD or arrow keys | Move |
| J / K | Left / right punch |
| L / G | Hold block / strong guard |
| Q / E | Dodge left / right |
| H / U | Heavy strike / special |
| Escape | Pause or resume |

Training Dojo shows the controls for the selected input mode. A special still
requires sufficient charge.

Select a style in Fighters. The preview mirrors the camera. L and R identify your anatomical hands, even when your fighter turns. The badges describe the gesture the camera sees. Recovery, range and guard still determine whether an attack lands.

PalmStrike passes the raw video frame to the Tasks Hand Landmarker and normally mirrors
the preview. The [Hand Landmarker documentation](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker)
states that labels correspond to the subject's hands and invert when the
input image is horizontally mirrored. If a camera driver mirrors its output,
verify the labels by raising each hand separately before play. In Settings, enable
“Camera already mirrors video” if your left hand is labeled R. The preference is
saved separately for each selected camera. Check both hands again afterward.
Physical camera verification remains necessary for that device.

For continuous wrist movement, start with both hands visible in your normal
guard. PalmStrike uses each palm's initial apparent size as its reference
for forward and backward movement. This is a relative estimate, and turning
or partly hiding a hand can affect it. Re-enable the camera to reset the
reference if needed. Strike detection retains its separate input path.

| Style | Movement |
| --- | --- |
| Boxing | Thrust the left fist for a jab or the right for a cross. Sweep inward for a hook or up for an uppercut. |
| Karate | Chop down with an open hand. A stationary open hand guards. |
| Iron Mantis | Extend the index and middle fingers together and thrust toward the camera. |
| Aegis Guard | Lift an open palm quickly for strong guard. |
| Tempest Crane | Sweep one palm outward to evade toward that side. |
| Crimson Dragon | Bring a raised fist down for a hammer strike. |

The styles share ordinary punches. In unarmed play each has a different pair of heavy and special animations. Technique paths affect the local animation. Online attacks use the existing server move IDs and hit rules.

## Sword Duel

1. Open Fighters and select Sword Duel. For calibrated positioning, print either [Chevalier](../public/pose-marker-chevalier.svg) or [Soulsucker](../public/pose-marker-soulsucker.svg) square marker at its 72 mm page size. The square identity selects the matching local sword. The [legacy ring marker](../public/weapon-marker.svg) remains supported for 2D selection and slash input.
2. For metric depth and orientation, complete camera calibration in the [camera workbench](../camera-workbench.html), then return to Sword Duel using the same camera and resolution. Calibration is stored locally by camera ID and resolution. Without a matching profile the square marker still identifies the sword but does not provide metric pose control.
3. Hold the marker beside the intended hand, facing the camera. Keep both hands visible and use paper or soft foam only. Wait for the weapon badge and hold still briefly while the hand pose baseline settles; then move the marker to steer that weapon hand. Pause before another slash. Open the free palm to block.
4. If marker tracking is lost, keep the hand visible and hold the marker still to reacquire. The pose controller briefly holds its last position then yields back to hand tracking. Combat hit validation and multiplayer weapon authority remain server/gameplay controlled.
