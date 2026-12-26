# Arena connection limits

The Worker checks valid WebSocket create and join attempts before forwarding to RoomHub. Creates consume both budgets. A denied attempt returns HTTP 429 with Retry-After of 60 seconds. Binding exceptions return 503. Existing sockets and voice operations are outside this limit.

## Staging configuration

The isolated [Cloudflare staging configuration](cloudflare.config.ts) declares
both bindings for `palmstrike-arena-staging`. Verify that its namespace IDs
are unused in the target account before deploying. Local validation is
documented in [Deployment](../docs/DEPLOYMENT.md).

For an existing Wrangler-managed deployment, the equivalent entries are below.
Choose two unused namespace IDs for the account and preserve existing Durable
Object bindings and migrations. Use separate namespaces for staging and production.

```toml
[[ratelimits]]
name = "ARENA_CONNECTIONS"
namespace_id = "41001"
simple = { limit = 60, period = 60 }

[[ratelimits]]
name = "ARENA_CREATES"
namespace_id = "41002"
simple = { limit = 12, period = 60 }
```

The proposed thresholds are starting points. Clients sharing a public address also share budgets. Verify a full classroom or shared Wi-Fi session and simultaneous reconnects before rollout. The key uses CF-Connecting-IP, with one shared bucket for missing addresses. Cloudflare counters are local to a location and approximate. See [Workers rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

If either binding is missing, both limits use per-isolate memory with fixed minute windows. This fallback resets on isolate replacement, caps the map at 4096 addresses, and rejects new addresses once full until the next window. It cannot enforce a shared quota across isolates.

## Verification

1. Run `node --import tsx --test tests/arena-admission.test.ts` with project dependencies installed. The tests stub the platform bindings.
2. After an authorized staging deployment, check that GET /api/health reports `arenaRateLimits: "bindings"`. A result of `"isolate"` means the binding setup is incomplete. Health indicates binding presence only.
3. Use a staging client with a small test quota. Confirm that exhausting creates still permits joining an existing room, that exhausting connections blocks both actions, and that retries recover after the window. Inspect HTTP upgrade responses in developer tools. Check that established matches continue.
4. Run `PALMSTRIKE_ARENA_URL=https://YOUR-STAGING-HOST node scripts/check-deployed-worker.mjs` for the separate voice health contract. Record observations before changing production.
