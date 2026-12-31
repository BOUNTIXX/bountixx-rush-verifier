# Contributing to bountixx-rush-verifier

The service that signs results and pays winners.

## Setup and checks

Clone this repository next to `bountixx-rush-sdk` (it is a `file:` dependency):

```bash
git clone https://github.com/BOUNTIXX/bountixx-rush-sdk.git
git clone https://github.com/BOUNTIXX/bountixx-rush-verifier.git
(cd bountixx-rush-sdk && npm ci && npm run build)
cd bountixx-rush-verifier
npm ci
npm test      # builds, then runs the tests; no network or keys needed
```

## Ground rules

- Read `PROJECT_CONTEXT.md` before changing behaviour.
- Never commit secrets: no Stellar secret keys, PEM private keys, Bearer
  secrets, or database URLs. Use `.env.example` for variable names only.
- Stellar **Testnet only**. Do not add Mainnet configuration.
- Keep the trust model honest. The verifier is the authorised attester; do not
  describe results as trustless or fully on-chain.
- One focused change per pull request, with tests for new behaviour.

## Drips Wave contributors

Issues labelled for a Drips Wave program are scoped so they can be completed
within one Wave. Please:

- Apply through the Drips Wave app and wait to be assigned before starting.
- Ask questions on the issue if the scope is unclear, rather than guessing.
- Submit work you understand and have tested yourself. Untested or
  copy-pasted generated code, and trivial PRs made to farm points, will be
  closed.
