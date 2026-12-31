import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import type { VaultGateway, VaultRecord } from "./settlement.js";

export interface StellarVaultOptions {
  rpcUrl: string;
  vaultId: string;
  /** Secret key (`S…`) of the account that the vault knows as its verifier. */
  signerSecret: string;
}

const STATUS: Record<string, VaultRecord["status"]> = { Funded: "funded", Settled: "settled", Refunded: "refunded" };
const TX_TIMEOUT_SECONDS = 60;

/** True when a simulation failed only because nobody funded the campaign. */
export function isMissingCampaign(simulationError: string): boolean {
  return /Error\(Contract, #1\)/.test(simulationError) || simulationError.includes("campaign does not exist");
}

/** Decodes the contract's `Campaign` struct. */
export function vaultRecordFromScVal(value: xdr.ScVal): VaultRecord {
  const native = scValToNative(value) as {
    verifier: string; token: string; amount: bigint; manifest_hash: Uint8Array; deadline_ledger: number; status: unknown;
  };
  const variant = Array.isArray(native.status) ? native.status[0] : native.status;
  const status = STATUS[String(variant)];
  if (!status) throw new Error("The Rush Vault returned an unknown campaign status.");
  return {
    status,
    verifier: native.verifier,
    token: native.token,
    amount: BigInt(native.amount),
    manifestHash: Buffer.from(native.manifest_hash).toString("hex"),
    deadlineLedger: Number(native.deadline_ledger),
  };
}

/** Talks to one Rush Vault on Stellar Testnet. The network is fixed on purpose. */
export function createStellarVaultGateway(options: StellarVaultOptions): VaultGateway {
  const signer = Keypair.fromSecret(options.signerSecret);
  const server = new rpc.Server(options.rpcUrl);
  const contract = new Contract(options.vaultId);
  const bytes = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(hex, "hex"));

  const build = (source: Account, method: string, ...args: xdr.ScVal[]) =>
    new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(contract.call(method, ...args))
      .setTimeout(TX_TIMEOUT_SECONDS)
      .build();

  return {
    verifierAddress: signer.publicKey(),
    nativeToken: Asset.native().contractId(Networks.TESTNET),

    async read(vaultCampaignId) {
      const simulation = await server.simulateTransaction(
        build(new Account(signer.publicKey(), "0"), "get_campaign", bytes(vaultCampaignId)),
      );
      if (rpc.Api.isSimulationError(simulation)) {
        if (isMissingCampaign(simulation.error)) return { record: undefined, currentLedger: simulation.latestLedger };
        throw new Error("The Rush Vault could not be read.");
      }
      if (!simulation.result) throw new Error("The Rush Vault returned no campaign.");
      return { record: vaultRecordFromScVal(simulation.result.retval), currentLedger: simulation.latestLedger };
    },

    async settle({ vaultCampaignId, winner, resultHash }) {
      const source = await server.getAccount(signer.publicKey());
      const transaction = await server.prepareTransaction(
        build(
          source,
          "settle",
          bytes(vaultCampaignId),
          Address.fromString(signer.publicKey()).toScVal(),
          Address.fromString(winner).toScVal(),
          bytes(resultHash),
        ),
      );
      transaction.sign(signer);
      const sent = await server.sendTransaction(transaction);
      if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
        throw new Error(`Stellar did not accept the settlement (${sent.status}).`);
      }
      const final = await server.pollTransaction(sent.hash, { attempts: 40 });
      if (final.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
        throw new Error(`The settlement transaction ended as ${final.status}.`);
      }
      return { transactionHash: sent.hash };
    },
  };
}
