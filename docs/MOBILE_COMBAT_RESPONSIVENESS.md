# Mobile combat responsiveness pass

## Product references

- [PUBG Mobile 0.16.0 patch notes](https://www.pubgmobile.com/webplat/info/news_version3/35372/35373/54207/54208/m22148/201912/839688.shtml): adaptive graphics and smoother action transitions. Apply a stable movement clock and keep expensive visual work separated from input.
- [Free Fire accessibility developer blog](https://ff.garena.com/en/article/964/): limit boot-time content and tune for real devices. Preserve lightweight title, existing on-demand exact cast, before expanding graphics.
- [Call of Duty Mobile practice range](https://www.callofduty.com/uk/en/blog/2022/03/call-of-duty-mobile-season-3-radical-raid-multiplayer-snoop-dogg): isolated practice plus clear feedback. PalmStrike's original camera-only practice target does not attack, with visible registered move checks.

## Implementation
- Local gameplay simulation step is bounded at 100 ms, rather than 50 ms. At 10 updates/sec, a one-second move now advances one second rather than half a second. At lower frequencies, bounded movement prevents massive jumps. A separate bounded visible clock controls countdown and round time; 3 seconds at 5, 10, 15, 20, 30, 60 update frequencies is tested. Hidden page and arena preparation are excluded. Network simulation step remains 50 ms.
- Impact pause consumes elapsed frame time; it cannot unnecessarily discard the rest of a slow frame.
- Only update the normalized humanoid hierarchy before the arm solver, not the entire VRM scene; the normal raw skeleton, spring and draw routines still run. A/B tests against the former whole-scene path compare both exact Ao character bone hierarchies with matching clocks, 150 updates each, all sampled normalized/world/raw joints matching within 1e-6.
- Optional Practice button uses the same camera gate, same original cast, and lightweight existing Training Village. The stationary sparring target cannot attack. Move checks reflect accepted actions; an additional clean-hit check requires an unblocked hit to reach the target. Local strikes and spell casts require authoritative-style range and facing gates before impact. The local timing readout distinguishes detection latency from draw submission rate. Camera-free practice and online/anonymous match behavior stay separate. No paid inference or additional asset model.
- Preserve prior gesture mapping, freshness, selected sharp raster resolution and cinematic profile.

## Acceptance
Check 3-2-1 in visible time, both hands steering, jab and cross triggering distinct arms, deliberate kick visible on original VRMs, no phantom moves after stale/lost hands, clean return to title, and performance on a real phone or laptop. The test harness injects synthetic detector replies only; it is not a physical camera/FPS benchmark.

## Local fighting check

Training keeps per-action gesture checks and adds a separate clean-hit
confirmation. Out-of-range attacks and ordinary attacks thrown outside the
forward cone do not trigger hit feedback or advance a clean-hit combo. Special
attacks retain the existing facing bypass, but still require the target to be
inside their range. Blocking still reports a block and does not satisfy the
clean-hit check. `tests/local-strike-check.test.ts` covers the contact boundary,
facing cone, close contact and special bypass; these synthetic checks do not
replace physical-camera or rendered gameplay validation.
