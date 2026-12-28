# PalmStrike LAN / Hotspot Edition — private development preview

The online game's verified source is preserved at
`backup/online-2026-12-29` (27c898619d011466259163a4f33bfe129f29c1c5).
This separate branch, `edition/lan-hotspot`, is intended for friends on
the same local network without a Cloudflare room service. New LAN features
can be developed here without altering the online game.

## Build once, host offline

From a checkout of this private branch with Bun installed:

```sh
bun install --frozen-lockfile
bun run package:lan-preview
```

The initial build needs internet access for dependencies and the pinned
MediaPipe model unless already cached. The output `lan-bundle/` contains
`lan-host.mjs`, `dist/` (all local game and hand AI assets), and this guide.
It requires a separately installed Bun runtime, but does not require
node_modules, API keys, a Cloudflare deployment, or internet at runtime.
For a single-device sanity check, run:

```sh
cd lan-bundle
bun lan-host.mjs
```

Open http://127.0.0.1:3000 on that same host. The normal default intentionally
binds only to loopback. For the LAN host:

1. Connect a computer with Bun and the prepared host bundle to your private
   Wi-Fi or hotspot. Find its **actual private IPv4 address**, for example
   192.168.1.42. Players must be able to reach one another; some hotspots
   enable client isolation.
2. Provision a TLS certificate whose subject alternative name matches that
   private IP and whose issuing CA the participating devices trust. Keep
   the host key private. Use the network owner's approved certificate
   setup; never disable browser certificate checks or camera protections.
   A plain HTTP private IP is not a secure camera context.
3. From the bundle folder, set the host address and certificate paths:

```sh
LAN_BIND=192.168.1.42 LAN_TLS_CERT=/path/to/cert.pem LAN_TLS_KEY=/path/to/key.pem bun lan-host.mjs
```

   On Windows PowerShell, set the same three variables using
   `$env:LAN_BIND='192.168.1.42'`, `$env:LAN_TLS_CERT='...'` and
   `$env:LAN_TLS_KEY='...'` before running `bun lan-host.mjs`.
4. Permit the selected local port only on the trusted private network.
   Other players open `https://192.168.1.42:3000` on their phones/computers,
   rotate phones to landscape, and enable camera tracking. In LAN Rooms,
   the host creates a room, friends join by code, and the host starts the
   match. Each device renders locally; the host runs the authoritative
   match simulation. No camera images are transmitted.

The [browser camera security requirement](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts)
means a trusted HTTPS context is necessary for remote phones; localhost
works on the hosting device. A simple mobile-host installer/certificate
onboarding is a **future** task. This package is not an Android APK, and
mobile hotspot compatibility has not been physically tested.

## LAN boundaries

- Five maps, combat packs, room codes, 1v1/4v4/royale, countdowns and
  camera-first gameplay are preserved from the online snapshot.
- Automatic external font/advertising requests and the cloud arena default
  are removed **only from this edition**. System fonts are used offline.
- No external signaling/STUN/SFU is needed; direct peer beta is disabled.
  The LAN server does not implement cloud voice chat. Remote VRM URLs
  entered manually require internet; default bundled characters are local.
- Only a private IPv4 address with TLS or local loopback is allowed.
  Arbitrary Host and cross-origin browser WebSocket requests are rejected.
  LAN room codes are for a trusted network, not authentication for the open
  internet. No router port-forwarding.
- Do not publish the preview package publicly yet. The four existing VRM
  provenance holds and active camera/physical device testing remain.
  A distributable release must pass the strict asset audit before packaging
  and support a simple secure setup on real phones.

## Next developments (separate from online)

1. Installable host launcher for desktop and Android; trusted local
   connection onboarding without disabling browser security.
2. Real two-phone hotspot/Wi-Fi tests and camera gesture/FPS tests.
3. LAN room discovery, reconnect, tournament options, local leaderboards,
   optional entirely local voice, and signed release packages after the
   asset audit.

## Verified private-preview results

- Built a 143 MiB host directory with bundled server and verified local
  MediaPipe/model assets. Copied it to a standalone temporary directory
  with no node_modules and launched the bundled host.
- On loopback HTTPS with an ephemeral test certificate explicitly
  trusted by the test client, the actual multiplayer client completed
  the authoritative room/match regression (countdown, KO, rematch,
  spectator, all four combat packs and room cleanup).
- Actual WSS handshake accepted matching Origin and rejected a foreign
  Origin with HTTP 401; unrelated Host received HTTP 403.
- Actual Chromium landscape title initialized the local worker from
  a synthetic camera, reached ready, revoked readiness when the hand
  was removed, and terminated the worker and camera. The browser
  intercepted **zero attempted external HTTP requests**.
- Physical two-phone hotspot connectivity and trusted certificate
  onboarding remain unverified. The active software-renderer tracking
  freshness limitation inherited from the online snapshot remains.

To repeat the packaged-host room suite, set
`PALMSTRIKE_LAN_BUNDLE_ENTRY` to the absolute `lan-host.mjs` path and
run `bun run test:local-match`. For HTTPS, set the LAN cert and key
variables plus `NODE_EXTRA_CA_CERTS` to the local test CA certificate
before running. This test does not change system trust settings.
