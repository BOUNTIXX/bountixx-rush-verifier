# Private verifier deployment

The verifier is a private service-to-service component. It signs deterministic
results only after reading a locked manifest from the Bountixx app, and it can
authorize the payout of a prize that a Rush Vault already holds. It never holds
funds, browser credentials, or anyone else's wallet key.

## Required deployment configuration

Store each value in the deployment platform's secret manager:

| Verifier variable | Purpose | Matching app variable |
| --- | --- | --- |
| `RUSH_VERIFIER_SHARED_SECRET` | Bearer credential for the app-to-verifier attestation request | `RUSH_VERIFIER_SHARED_SECRET` |
| `RUSH_VERIFIER_PRIVATE_KEY_PEM` | Ed25519 key used to sign Proof Marks | Derive and configure its public key as `RUSH_VERIFIER_PUBLIC_KEY_PEM` |
| `RUSH_VERIFIER_KEY_ID` | Public rotation label included in each Proof Mark | — |
| `RUSH_VERIFIER_DATABASE_URL` | Dedicated PostgreSQL/Neon connection for durable idempotency | — |
| `RUSH_MANIFEST_READER_URL` | HTTPS base URL of the deployed Bountixx app | — |
| `RUSH_MANIFEST_READER_SECRET` | Credential for the locked-manifest reader | `RUSH_VERIFIER_MANIFEST_SECRET` |
| `RUSH_VERIFIER_STELLAR_SECRET` | Stellar Testnet secret key of the account the vault names as its verifier. Without it the service signs results but pays nobody | — |
| `RUSH_VAULT_TESTNET_ID` | The vault contract | `NEXT_PUBLIC_RUSH_VAULT_TESTNET_ID` |
| `RUSH_STELLAR_RPC_URL` | Optional Testnet RPC address | `RUSH_STELLAR_RPC_URL` |

`node scripts/testnet.mjs setup` in `bountixx-rush-contracts` deploys a vault and
makes a matching set of all of these, except the database and the app address.

`RUSH_VERIFIER_INGEST_SECRET` belongs to the app only if an independent worker
uses `POST /api/rushes/:slug/attestations`; the standard Arena bridge writes
the verified Proof Mark through the app's database after validating the
signature.

## Start command

The SDK is a sibling folder, so a platform's build command must fetch it first.
Build and launch with:

```text
git clone https://github.com/BOUNTIXX/bountixx-rush-sdk.git ../bountixx-rush-sdk
npm ci --prefix ../bountixx-rush-sdk
npm run build --prefix ../bountixx-rush-sdk
npm ci
npm run build
npm start
```

The service listens on `PORT` (default `8080`). Restrict it to private
networking or an authenticated service gateway. Expose only the app backend to
`POST /v1/attestations` and `POST /v1/settlements`; `GET /health` can be used by the platform's health
probe.

The idempotency table is created automatically at first use. The database role
needs only the ability to create and read/write `rush_verifier_idempotency`.

## Release checks

1. Generate an Ed25519 signing key in the secret manager and configure the
   public half on the app. Never put either private material or a Bearer secret
   in a browser-visible variable.
2. Configure the matching app and verifier secrets from the table above.
3. Deploy both services privately, then check the verifier's `/health` route
   through the platform's internal health mechanism.
4. Publish one Verified Rush linked to a real Arena and lock its prize from the Rush
   page. Play it with a participant who saved a Stellar Testnet address, and check that
   the Rush page shows the signed result and the payout transaction.
5. Publish a second Rush, let it end without a winner, and check that the sponsor can
   take the prize back after the refund date.

The Ed25519 key signs results and the Stellar key authorizes payouts. They are
separate, and each can be replaced alone. A new Stellar key applies to campaigns
funded after the vault's admin calls `set_verifier`; campaigns funded earlier still
need the old one.

This service is for Testnet only.
