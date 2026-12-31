# Bountixx Rush Verifier Instructions

Read `PROJECT_CONTEXT.md`, `README.md`, and `docs/SECURITY.md` before changing behavior. This service verifies deterministic results and signs attestations; it never holds user funds or any user's wallet key. Its optional Stellar signer can only authorize payouts that a Rush Vault already assigned to it.

Every scoring adapter must be reproducible, input-validated, and tested. Preserve the distinction between objective scoring and organizer/judge moderation.
