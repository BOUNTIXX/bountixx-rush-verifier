import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { Address, Asset, Keypair, nativeToScVal, Networks, xdr } from "@stellar/stellar-sdk";
import { vaultCampaignId, type RushManifest } from "@bountixx/rush-sdk";
import { attestResult, sha256 } from "./attestation.js";
import { createVerifierHttpServer } from "./http.js";
import { createSettlementService, type VaultGateway, type VaultRecord } from "./settlement.js";
import { isMissingCampaign, vaultRecordFromScVal } from "./stellar.js";

const manifest: RushManifest = {
  campaignId: "settle-rush", arenaId: "settle-arena", title: "Settle Rush", challengeType: "coding", rulesVersion: 1,
  scoringMethod: "published-tests", startsAt: "2026-12-01T12:00:00.000Z", endsAt: "2026-12-01T13:00:00.000Z",
  prize: { asset: "XLM", amount: "2.5", network: "TESTNET" }, payout: "winner-takes-all", resultPolicy: "deterministic",
};
const winner = Keypair.random().publicKey();
const verifierAddress = Keypair.random().publicKey();
const nativeToken = Asset.native().contractId(Networks.TESTNET);
const { privateKey, publicKey } = generateKeyPairSync("ed25519");

function attest(winnerAddress = winner, key = privateKey) {
  return attestResult(manifest, {
    campaignId: manifest.campaignId, arenaId: manifest.arenaId, winnerAddress, score: 3,
    submissionIds: ["submission-1"], resolvedAt: "2026-12-01T12:30:00.000Z",
  }, "key-1", key);
}

function setup(change: Partial<VaultRecord> | null = {}, currentLedger = 10) {
  let record: VaultRecord | undefined = change === null ? undefined : {
    status: "funded", verifier: verifierAddress, token: nativeToken, amount: 25_000_000n,
    manifestHash: sha256(manifest), deadlineLedger: 100, ...change,
  };
  const payments: Array<{ vaultCampaignId: string; winner: string; resultHash: string }> = [];
  const gateway: VaultGateway = {
    verifierAddress, nativeToken,
    read: async () => ({ record, currentLedger }),
    settle: async (input) => {
      if (record?.status !== "funded") throw new Error("Error(Contract, #7)");
      record = { ...record, status: "settled" };
      payments.push(input);
      return { transactionHash: "f".repeat(64) };
    },
  };
  const service = createSettlementService({
    gateway, publicKey, verifierKeyId: "key-1",
    manifestReader: { find: (campaignId) => campaignId === manifest.campaignId ? manifest : undefined },
  });
  return { service, gateway, payments };
}

test("pays the attested winner once, even when asked twice at the same time", async () => {
  const { service, payments } = setup();
  const attestation = attest();
  const [first, second] = await Promise.all([service.settle({ attestation }), service.settle({ attestation })]);
  assert.deepEqual(first, { status: "settled", transactionHash: "f".repeat(64) });
  assert.deepEqual(second, { status: "settled" });
  assert.deepEqual(payments, [{ vaultCampaignId: await vaultCampaignId(manifest.campaignId), winner, resultHash: attestation.resultHash }]);
});

test("reports a settlement whose answer was lost", async () => {
  const { service, gateway } = setup();
  const settle = gateway.settle;
  gateway.settle = async (input) => { await settle(input); throw new Error("connection lost"); };
  assert.deepEqual(await service.settle({ attestation: attest() }), { status: "settled" });
});

test("a failed settlement does not block the next one", async () => {
  const { service, gateway } = setup();
  const settle = gateway.settle;
  gateway.settle = async () => { throw new Error("rpc down"); };
  await assert.rejects(service.settle({ attestation: attest() }), /rpc down/);
  gateway.settle = settle;
  assert.equal((await service.settle({ attestation: attest() })).status, "settled");
});

test("pays nothing when there is nothing to pay", async () => {
  for (const [change, ledger, status] of [
    [null, 10, "unfunded"], [{ status: "refunded" }, 10, "refunded"], [{}, 100, "expired"],
  ] as const) {
    const { service, payments } = setup(change, ledger);
    assert.deepEqual(await service.settle({ attestation: attest() }), { status });
    assert.equal(payments.length, 0);
  }
});

test("refuses forged, altered and mismatched requests without paying", async () => {
  const good = attest();
  const cases: Array<[string, Partial<VaultRecord>, unknown]> = [
    ["no attestation", {}, {}],
    ["another key", {}, { attestation: attest(winner, generateKeyPairSync("ed25519").privateKey) }],
    ["changed winner", {}, { attestation: { ...good, winnerAddress: Keypair.random().publicKey() } }],
    ["bad address", {}, { attestation: attest("GNOTREAL") }],
    ["other rules", { manifestHash: "0".repeat(64) }, { attestation: good }],
    ["smaller prize", { amount: 1n }, { attestation: good }],
    ["look-alike token", { token: "CFAKE" }, { attestation: good }],
    ["other verifier", { verifier: winner }, { attestation: good }],
  ];
  for (const [name, change, body] of cases) {
    const { service, payments } = setup(change);
    await assert.rejects(service.settle(body), { name: "SettlementRequestError" }, name);
    assert.equal(payments.length, 0, name);
  }
});

test("decodes the contract's campaign record", () => {
  const field = (key: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
  const record = vaultRecordFromScVal(xdr.ScVal.scvMap([
    field("amount", nativeToScVal(25_000_000n, { type: "i128" })),
    field("deadline_ledger", xdr.ScVal.scvU32(100)),
    field("manifest_hash", xdr.ScVal.scvBytes(Buffer.from(sha256(manifest), "hex"))),
    field("sponsor", Address.fromString(winner).toScVal()),
    field("status", xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Funded")])),
    field("token", Address.fromString(nativeToken).toScVal()),
    field("verifier", Address.fromString(verifierAddress).toScVal()),
  ]));
  assert.deepEqual(record, {
    status: "funded", amount: 25_000_000n, deadlineLedger: 100, manifestHash: sha256(manifest), token: nativeToken, verifier: verifierAddress,
  });
  assert.equal(isMissingCampaign("HostError: Error(Contract, #1)"), true);
  assert.equal(isMissingCampaign("HostError: Error(Contract, #10)"), false);
});

test("the HTTP endpoint is private, optional, and maps errors", async () => {
  const secret = "local-test-secret-that-is-long-enough-for-authentication";
  const service = { attest: async () => ({ attestation: {}, replayed: false }) };
  const call = async (settlement: ReturnType<typeof setup>["service"] | undefined, authorization: string, body: unknown) => {
    const server = createVerifierHttpServer({ sharedSecret: secret, service, settlement });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      return await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/settlements`, {
        method: "POST", headers: { authorization, "content-type": "application/json", connection: "close" }, body: JSON.stringify(body),
      });
    } finally { server.close(); }
  };
  const attestation = attest();
  assert.equal((await call(setup().service, "Bearer wrong", { attestation })).status, 401);
  assert.equal((await call(undefined, `Bearer ${secret}`, { attestation })).status, 503);
  assert.equal((await call(setup().service, `Bearer ${secret}`, {})).status, 400);
  const paid = await call(setup().service, `Bearer ${secret}`, { attestation });
  assert.equal(paid.status, 200);
  assert.equal((await paid.json() as { status: string }).status, "settled");
});
