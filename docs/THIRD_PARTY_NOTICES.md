# Third-party browser resources

## Fonts

PalmStrike self-hosts Latin-subset WOFF2 files for the existing Cinzel, JetBrains Mono, and Space Grotesk families. This preserves the current type design without sending font requests or page IP/referrer data to Google Fonts.

Each family is licensed under SIL Open Font License 1.1. The complete upstream license texts are included next to the font files:

- Cinzel: `public/fonts/OFL-Cinzel.txt`; upstream metadata at <https://github.com/google/fonts/tree/main/ofl/cinzel>.
- JetBrains Mono: `public/fonts/OFL-JetBrains-Mono.txt`; upstream metadata at <https://github.com/google/fonts/tree/main/ofl/jetbrainsmono>.
- Space Grotesk: `public/fonts/OFL-Space-Grotesk.txt`; upstream metadata at <https://github.com/google/fonts/tree/main/ofl/spacegrotesk>.

The browser smoke test checks that all three local font files load and that requests to `fonts.googleapis.com` and `fonts.gstatic.com` do not occur.

## Advertising

The Google AdSense publisher verification meta tag remains in `index.html`. The AdSense JavaScript was removed because the application contains no ad slots and has no documented advertising-consent policy. No AdSense request is made by the game. Add an advertising provider only after the product has ad placements and an approved consent/privacy flow. The browser smoke test rejects requests to `pagead2.googlesyndication.com`.

## Camera data

The camera workbench processes camera frames locally. Explicit local recording and replay remain user-triggered. This resource audit does not authorize uploading camera footage, marker data, or recordings.

## Unarmed motion pack

The unarmed fallback motions originate from Quaternius's Universal Animation
Library and were exported by KinemIQ under CC0 1.0. See
[CC0 unarmed motions](CC0_UNARMED_MOTIONS.md) for the source and modifications.
