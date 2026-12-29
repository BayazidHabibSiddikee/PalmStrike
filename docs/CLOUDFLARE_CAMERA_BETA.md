# Cloudflare camera beta

The static, camera/solo preview is intentionally separate from the paid-risk
multiplayer backend. Live URL:

https://palmstrike-camera-beta.2208053-mte-ruet.workers.dev

Deploy the audited original fighter assets only. Never add the four held
community VRMs to this public beta. The production Worker named palmstrike
and its domain bindings, Durable Objects, settings, and the LAN branch are
not changed by this static deployment.

Build with:

```sh
PALMSTRIKE_HAND_AI_OFFLINE=1 bun run build:static-beta
```

The output is dist-static-beta, distinct from the private tester and
ordinary graphics builds. Ads and external fonts are removed; the app
announces the solo-beta limitation, disables online-room creation and join,
and ignores online invitation URLs. Hand recognition stays on-device.
The HTML carries a local-resource CSP and noindex directive.

Deployment uses Cloudflare's documented static-assets-only upload API:
register the exact file manifest, upload requested assets in buckets,
then PUT the completion JWT in metadata with no JavaScript module, no
Worker invocation, no AI, no KV, no databases, and no Durable Objects.
Cloudflare documents static asset delivery as free on both plans.
See https://developers.cloudflare.com/workers/static-assets/direct-upload/
and https://developers.cloudflare.com/workers/platform/pricing/.

The connected Cloudflare identity could not read billing subscriptions
(HTTP 403, missing billing-read grant); therefore do not attach or enable
a cloud multiplayer Worker or assume it is free. Real phone tests remain
required before the public multiplayer release. The separate secure local
tester supports multiplayer without a Cloudflare bill.
