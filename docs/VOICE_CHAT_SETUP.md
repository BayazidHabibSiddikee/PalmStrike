# PalmStrike Room Voice Chat

Voice chat is optional, open-mic audio for fighters in an authoritative room. It does not record, transcribe, inspect, or filter what players say. Players control their own microphone with **Join Voice**, **Mute/Unmute**, and **Leave**.

## Media architecture

- The browser requests microphone permission only after the player presses **Join Voice**.
- Each fighter publishes one audio-only track to Cloudflare Realtime SFU.
- Each fighter receives the other active voice publications through a separate SFU subscription session.
- The browser never creates a peer-to-peer connection to another player. Voice media is routed through Cloudflare Realtime SFU; opponents do not receive one another's ICE candidates or direct network addresses.
- Combat movement and game state remain on the existing authoritative room WebSocket. Microphone media does not travel through that socket.
- Only connected fighters in the same room can publish or subscribe. Spectators cannot publish voice.

## Cloudflare configuration

Configure the following secrets on the target Worker. The public default
Worker did not expose the current voice readiness fields during the
2026-12-26 preflight, so its voice configuration is unverified.

- `REALTIME_SFU_APP_ID` — the Realtime SFU application's ID.
- `REALTIME_SFU_BEARER_TOKEN` — the Realtime SFU application's App Secret.
- `REALTIME_TURN_KEY_ID` — the TURN key ID.
- `REALTIME_TURN_KEY_SECRET` — the TURN key secret.

Keep all secret values out of the repository and browser bundles. The isolated
staging configuration and deployment checks are documented in
[Deployment](DEPLOYMENT.md). Use a separate SFU application for staging.

Create the TURN key with an account API token scoped to Realtime Admin, Realtime, or Calls Write. Store the resulting key secret as a Worker secret. PalmStrike requests one hour ICE credentials from the Worker only after a fighter joins voice; it never embeds the TURN key in the browser. If no TURN key is configured, the worker falls back to STUN, which can fail on restrictive networks.

`GET /api/health` reports `voice.sfuConfigured` and `voice.turnConfigured` booleans without exposing values.

Cloudflare's Realtime SFU connection API uses `https://rtc.live.cloudflare.com/v1/apps/{appId}`; the Worker creates publisher and subscriber sessions and performs the track publication/subscription and renegotiation calls. Use a separate SFU app for a future staging environment.

## Expected experience

1. A player joins a server room and starts or joins the match.
2. They press **Join Voice**. The browser asks for microphone permission.
   The microphone can be selected under Settings → Sound before joining. Leave voice before changing the selected device. Device names may become visible only after the browser grants microphone permission.
3. Other fighters who have joined voice become audible as their publications are discovered.
4. **Mute** disables the local microphone track. **Unmute** restores it. **Leave** stops the microphone, closes both media connections, and removes the player's voice publication from room discovery.

Audio is not saved by PalmStrike. Voice activity does not affect match results or leaderboard records.

## Release verification

Before releasing a fork, verify the deployed frontend and Worker point to the same room service and configure all four Worker secrets above. Automated build and syntax checks do not prove live microphone permissions, two-device voice, several simultaneous speakers, mute/unmute, or disconnect cleanup. Test those flows on separate devices and at least one network that restricts UDP.

## Node server configuration

The Node room server supports the same optional SFU signaling flow as the
Worker. Set `REALTIME_SFU_APP_ID` and `REALTIME_SFU_BEARER_TOKEN` in the
server process environment. For relay support, also set
`REALTIME_TURN_KEY_ID` and `REALTIME_TURN_KEY_SECRET`. Keep these values on
the server and out of source control. Without SFU configuration, voice requests
return a configuration error. Without TURN configuration, the server returns
STUN only and voice may fail on restrictive networks.

Check `/api/health` for the two configuration flags. Each room member receives
a private voice token over its room socket. The server limits publication and
subscription to connected members of that room. Disconnecting revokes the
member's voice sessions. Verify actual two-device audio, mute and leave behavior
with configured credentials before release.
