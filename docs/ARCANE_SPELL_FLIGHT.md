# Arcane Sorcery: four actual gesture spells

| Gesture | Spell | Visual / existing combat role |
|---|---|---|
| Left fist jab | Ember Bolt | Orange ember orb and curved sigil; quick spell. |
| Right fist cross | Arcane Lance | Elongated cyan lance and diamond sigil; stronger hit. |
| Two fists fast together | Rune Shatter | Broad violet angular sigil; existing heavy guard-break rules. |
| Both fists raised | Astral Nova | Golden star-ring cast, requires full Chi; local twin orbs, server sends one bolt per enemy up to three. |

Dark Arena uses scarlet/burgundy variants. The four sprites and mesh proportions are original generated geometry, not copied spells or remotely generated media. Cast sigils attach to the animated hand during player/peer wind-up; magic bolts have separate shape, color and rotation. AI/versus rivals now launch virtual spells rather than resolving their magic as an immediate close-range strike. Damage tuning, Chi rules, gesture recognition, and VRM asset provenance are otherwise preserved.

## Authoritative online flight
Both the local Bun server and Cloudflare Worker simulate the magic. An authorized existing offensive action creates a bounded spell at the existing wind-up threshold, selects an enemy within the original pack's range/facing, and advances a homing virtual particle using the existing 20 Hz simulation. At arrival, it evaluates the captured move's damage/guard/parry/dodge rules; it cannot hit a teammate, resolve twice, or target a new respawn. Nova may target up to three different eligible opponents, one hit each. A move with no eligible target creates no damaging spell. Up to 24 live spells per room, expiry at 1.35 seconds. No new timers, model calls, GPU hosting, or extra persistence cadence.

The state snapshot sends only bounded spell IDs, moves, owner/target IDs and virtual coordinates. Clients display received positions; they cannot claim an impact or choose damage. Older Worker/client versions safely omit or ignore the new list, but true online spell travel requires deploying the matching server source. Nothing is deployed by this branch.

## Replay
Local spell positions, visual identity and age are captured in optional keyframe fields. Seeking interpolates only matching IDs in the same round; never runs damage callbacks or fabricates flights in older recordings. The rendered path is sampled at the existing replay cadence. Local packet/CPU overhead and real mobile FPS must still be measured.

## Verification
Unit tests exercise the actual Worker and local server functions with a deterministic clock, bounded casts, dodge/parry/guard timing, target death/disconnect, restoration, distinct glyphs, unchanged local projectile callback timing despite visual changes, and spell replay/seek. The real loopback multiplayer test verifies clients see the same spell flight before synchronized HP loss. No paid requests or deployment.
