# PalmStrike private device-test build

**Tester only, not the public launch.** Contains all five combat arenas and
the original Ronin Zero / Arcane Shade VRM fighters. The four existing
high-detail community VRMs under review are not included. The original
online and LAN backup branches remain unchanged.

## Run on your own computer

Extract the package into an ordinary folder. Install the free Bun runtime
from https://bun.com/ if it is not already installed. Open a terminal in the
extracted folder and run:

```sh
bun device-host.mjs
```

Open http://127.0.0.1:3000 on that computer. The bundled game and local hand
recognition assets run without node_modules, model downloads, advertising
scripts, external fonts, a Cloudflare account, or paid inference. Keep the
terminal open; Ctrl+C stops the host. This default binds **only** to loopback.

## Test two real devices on the same private network

The browser requires a secure context for access to a phone camera. For
a LAN or hotspot, use trusted HTTPS rather than bypassing certificate checks:

1. Join the same trusted Wi-Fi/hotspot and find the host computer's actual
   private IPv4 address, such as 192.168.1.42. Client isolation must be off.
2. Obtain a TLS certificate and key for that IP which the participating
   devices trust. Do not distribute the private key, disable browser
   certificate validation, or use a public port forward. No certificates
   or keys are embedded in this package.
3. From the package folder, run (replace the illustrative address and paths):

```sh
LAN_BIND=192.168.1.42 LAN_TLS_CERT=/path/to/cert.pem LAN_TLS_KEY=/path/to/key.pem bun device-host.mjs
```

   Windows PowerShell: set the three variables with `$env:LAN_BIND`,
   `$env:LAN_TLS_CERT`, and `$env:LAN_TLS_KEY` before the Bun command.
4. Open the host's trusted https://192.168.1.42:3000 on both devices.
   Rotate to landscape, choose Smooth graphics, enable camera on both,
   and open Online Rooms. Create a 1v1 room, enter its code on the other
   device, then start once both show ready.
5. Check both fighters can move/strike, all rounds, rematch, device rotation,
   losing hands, network dropout and safe camera shutdown on exit.
   Report device model, graphics mode, observed glitches or lag, and
   recognition problems. No camera footage is required for reporting.

The host rejects wildcard/public bind addresses, mismatched Host and browser
WebSocket Origin, and remote/private-camera HTTP without trusted TLS.
Third-party network connections are disallowed by the rehearsal page policy.
The camera remains local; the game server receives action and movement
messages rather than raw camera images. Voice is not enabled in this tester.

## Verification and public launch gate

The package includes SHA256SUMS.txt to verify all files (on Linux/macOS,
`sha256sum -c SHA256SUMS.txt` where available). It includes no source checkout,
secret settings, camera photos, credentials, or private CA keys.

The automated two-browser test uses independent synthetic camera streams
and the real MediaPipe models, not physical phones. Real camera accuracy and
performance on the intended devices are still unverified. Public release
requires that physical test, an approved asset inventory, a free-tier
hosting/abuse budget check, and a separately authorized deployment.
