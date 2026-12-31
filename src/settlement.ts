import type { KeyObject } from "node:crypto";
import {
  isStellarAccountAddress,
  vaultCampaignId,
  xlmToStroops,
  type ResultAttestation,
} from "@bountixx/rush-sdk";
import { sha256, verifyAttestation } from "./attestation.js";
import type { LockedManifestReader } from "./service.js";

/** One campaign as the Rush Vault contract records it. */
export interface VaultRecord {
  status: "funded" | "settled" | "refunded";
  verifier: string;
  token: string;
  amount: bigint;
  manifestHash: string;
  deadlineLedger: number;
}

/** The only two things this service ever does on Stellar. */
export interface VaultGateway {
  /** The account that authorizes settlements. */
  readonly verifierAddress: string;
  /** The contract address of native Testnet XLM. */
  readonly nativeToken: string;
  read(vaultCampaignId: string): Promise<{ record: VaultRecord | undefined; currentLedger: number }>;
  settle(input: { vaultCampaignId: string; winner: string; resultHash: string }): Promise<{ transactionHash: string }>;
}

export interface SettlementOutcome {
  /**
   * `settled`: the prize is with the winner. `unfunded`, `refunded` and
   * `expired`: there is nothing to pay, and retrying will not change that
   * unless a sponsor funds an unfunded campaign.
   */
  status: "settled" | "unfunded" | "refunded" | "expired";
  /** Missing when an earlier call already paid the prize. */
  transactionHash?: string;
}

export interface SettlementServiceOptions {
  gateway: VaultGateway;
  manifestReader: LockedManifestReader;
  /** Public half of the key that signs Proof Marks. */
  publicKey: KeyObject;
  verifierKeyId: string;
}

/** The request can never succeed as it stands. */
export class SettlementRequestError extends Error {
  override name = "SettlementRequestError";
}

function readAttestation(input: unknown): ResultAttestation {
  const attestation = (input as { attestation?: unknown } | null)?.attestation as ResultAttestation | undefined;
  if (!attestation || typeof attestation !== "object") {
    throw new SettlementRequestError("An attestation is required.");
  }
  for (const field of ["manifestHash", "campaignId", "arenaId", "winnerAddress", "resultHash", "verifierKeyId", "signature"] as const) {
    if (typeof attestation[field] !== "string" || !attestation[field]) {
      throw new SettlementRequestError(`attestation.${field} is required.`);
    }
  }
  return attestation;
}

/**
 * Pays an attested winner from the Rush Vault.
 *
 * It accepts only a Proof Mark that this verifier signed itself, checks that the
 * vault holds the exact prize that the published rules promise, and submits one
 * `settle` call. It is safe to call again: the contract pays once, and a
 * campaign that is already settled is reported as settled.
 */
export function createSettlementService(options: SettlementServiceOptions) {
  const { gateway } = options;
  // One Stellar account signs every settlement, and an account's transactions
  // are strictly ordered, so settlements run one after another.
  let queue: Promise<unknown> = Promise.resolve();

  async function settle(input: unknown): Promise<SettlementOutcome> {
    const attestation = readAttestation(input);
    if (attestation.verifierKeyId !== options.verifierKeyId || !verifyAttestation(attestation, options.publicKey)) {
      throw new SettlementRequestError("This verifier did not sign that attestation.");
    }
    if (!isStellarAccountAddress(attestation.winnerAddress)) {
      throw new SettlementRequestError("The winner address is not a valid Stellar account.");
    }

    const manifest = await options.manifestReader.find(attestation.campaignId, attestation.arenaId);
    if (!manifest || sha256(manifest) !== attestation.manifestHash) {
      throw new SettlementRequestError("The attestation does not match a locked manifest.");
    }
    if (manifest.prize.asset !== "XLM" || manifest.prize.network !== "TESTNET") {
      throw new SettlementRequestError("Only Testnet XLM prizes can be settled.");
    }

    const key = await vaultCampaignId(attestation.campaignId);
    const { record, currentLedger } = await gateway.read(key);
    if (!record) return { status: "unfunded" };
    if (record.status !== "funded") return { status: record.status };
    if (record.manifestHash !== attestation.manifestHash) {
      throw new SettlementRequestError("The vault was funded for different rules.");
    }
    if (record.token !== gateway.nativeToken || record.amount !== xlmToStroops(manifest.prize.amount)) {
      throw new SettlementRequestError("The vault does not hold the published prize.");
    }
    if (record.verifier !== gateway.verifierAddress) {
      throw new SettlementRequestError("The vault assigned this campaign to another verifier.");
    }
    if (currentLedger >= record.deadlineLedger) return { status: "expired" };

    try {
      const { transactionHash } = await gateway.settle({
        vaultCampaignId: key,
        winner: attestation.winnerAddress,
        resultHash: attestation.resultHash,
      });
      return { status: "settled", transactionHash };
    } catch (error) {
      // Another instance may have settled first, or an answer may have been lost.
      const after = await gateway.read(key).catch(() => undefined);
      if (after?.record?.status === "settled") return { status: "settled" };
      throw error;
    }
  }

  return {
    settle(input: unknown): Promise<SettlementOutcome> {
      const next = queue.then(() => settle(input));
      queue = next.catch(() => undefined);
      return next;
    },
  };
}
