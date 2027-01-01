<div align="center">

<img src=".github/assets/logo.png" alt="Bountixx logo" width="145" />

# Bountixx Rush Verifier

The service that signs who won and tells the vault to pay them.

[![CI](https://github.com/BOUNTIXX/bountixx-rush-verifier/actions/workflows/ci.yml/badge.svg)](https://github.com/BOUNTIXX/bountixx-rush-verifier/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Stellar Testnet](https://img.shields.io/badge/Stellar-Testnet_only-7C5CFF.svg)](https://github.com/BOUNTIXX/bountixx-rush-contracts/blob/main/docs/TESTNET_RELEASE_2026-12-31.md)
[![Telegram](https://img.shields.io/badge/Telegram-@cjstixx12-26A5E4.svg)](https://t.me/cjstixx12)

<a href="https://github.com/BOUNTIXX/bountixx-app">App</a> · <a href="https://github.com/BOUNTIXX/bountixx-rush-contracts">Contracts</a> · <a href="https://github.com/BOUNTIXX/bountixx-rush-sdk">SDK</a> · <b>Verifier</b> · <a href="https://bountixx.github.io/bountixx-app/">Guide</a> · <a href="https://bountixx-app.vercel.app">Live site</a>

</div>

The service that stands between a finished Bountixx challenge and its prize. It signs
who won, and then tells the vault on Stellar Testnet to pay that person.

## What it does

1. **Signs results.** The Bountixx app sends a finished result. The verifier fetches the
   locked rules itself, checks that the result belongs to them, and signs a Proof Mark
   with its Ed25519 key. The same request always gets the same signature.
2. **Pays winners.** Given one of its own Proof Marks, it checks that the vault holds the
   exact published prize, in real Testnet XLM, for the same rules, and then submits one
   `settle` call. The vault can only pay once, so asking twice is safe.

It never holds the prize and never sees a player's or sponsor's wallet key.

| Route | Who may call it | Result |
| --- | --- | --- |
| `GET /health` | anyone | `200` when the service is up |
| `POST /v1/attestations` | the app, with the shared secret | A signed Proof Mark |
| `POST /v1/settlements` | the app, with the shared secret | `settled`, `unfunded`, `refunded` or `expired` |

## Quick start

```bash
git clone https://github.com/BOUNTIXX/bountixx-rush-sdk.git
git clone https://github.com/BOUNTIXX/bountixx-rush-verifier.git
(cd bountixx-rush-sdk && npm ci && npm run build)
cd bountixx-rush-verifier
npm ci
npm test
```

The tests need no keys and no network. To run the service, fill in the settings in
`.env.example` and use `npm run build` and `npm start`.
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) covers a real deployment, and
[docs/SECURITY.md](docs/SECURITY.md) covers what it trusts and refuses.

## Where things are

| File | Job |
| --- | --- |
| `src/attestation.ts` | Validates a result and signs it |
| `src/service.ts` | One signature per request, even after a retry |
| `src/settlement.ts` | Every check before a payout |
| `src/stellar.ts` | The only file that talks to Stellar |
| `src/http.ts` | The routes above |
| `src/runtime.ts` | Reads the settings and connects the parts |

The [app README](https://github.com/BOUNTIXX/bountixx-app#how-the-parts-connect) has a picture of how the four
repositories connect.

## The other repositories

| Repository | What it does |
| --- | --- |
| [bountixx-app](https://github.com/BOUNTIXX/bountixx-app) | The website: live Arenas, Community Rush pages, prize funding |
| [bountixx-rush-contracts](https://github.com/BOUNTIXX/bountixx-rush-contracts) | The Soroban vault that holds and pays a prize |
| [bountixx-rush-verifier](https://github.com/BOUNTIXX/bountixx-rush-verifier) | Signs the result and tells the vault to pay |
| [bountixx-rush-sdk](https://github.com/BOUNTIXX/bountixx-rush-sdk) | Shared types, hashing and checks for all three, and for other sites |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first, then pick an open issue. Ask on the issue
before starting if anything is unclear. Everyone follows the
[code of conduct](CODE_OF_CONDUCT.md).

## Maintainer

| Name | GitHub | Contact |
| --- | --- | --- |
| cjay | [@Cjay-Cyber-2](https://github.com/Cjay-Cyber-2) | Telegram [@cjstixx12](https://t.me/cjstixx12) |

[![Contributors](https://contrib.rocks/image?repo=BOUNTIXX/bountixx-rush-verifier)](https://github.com/BOUNTIXX/bountixx-rush-verifier/graphs/contributors)

## Security

Not audited, and Stellar Testnet only. Report a problem privately, as
[SECURITY.md](SECURITY.md) explains.

## Licence

[MIT](LICENSE)
