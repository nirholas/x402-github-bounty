/**
 * examples/agent-client.ts — the whole bounty lifecycle, paid end to end.
 *
 *   PRIVATE_KEY=0x… ISSUE_URL=https://github.com/owner/repo/issues/123 npm run client
 *
 * ① show the raw dual-rail 402   ② mint a certificate ($0.01)
 * ③ buy a verification report ($0.002)   ④ settle (free) when eligible
 *
 * `wrapFetchWithPayment` from the official `@x402/fetch` client (x402 v2) catches
 * each 402, reads the `PAYMENT-REQUIRED` header, picks the EVM requirement out of
 * the dual-rail `accepts` array, signs an EIP-3009 authorisation for the exact
 * amount, and retries with `PAYMENT-SIGNATURE`. The payment settles only if the
 * route answers below 400. The Solana rail is shown at the bottom.
 */
import { decodePaymentRequiredHeader, decodePaymentResponseHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { privateKeyToAccount } from "viem/accounts";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:4027";
const ISSUE_URL = process.env.ISSUE_URL ?? "https://github.com/expressjs/express/issues/5555";
const PRIVATE_KEY = process.env.PRIVATE_KEY as `0x${string}` | undefined;

async function showChallenge(): Promise<void> {
  console.log(`\n① Unpaid request → expect a dual-rail 402\n   POST ${BASE_URL}/bounties`);
  const res = await fetch(`${BASE_URL}/bounties`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ issueUrl: ISSUE_URL, amount: 25 }),
  });
  console.log(`   HTTP ${res.status}`);
  const header = res.headers.get("PAYMENT-REQUIRED");
  for (const a of header ? decodePaymentRequiredHeader(header).accepts : []) {
    console.log(`   accepts: ${a.network.padEnd(42)} ${a.amount} atomic units USDC → ${a.payTo}`);
  }
}

async function main(): Promise<void> {
  await showChallenge();

  if (!PRIVATE_KEY) {
    console.log(
      "\nSet PRIVATE_KEY to a funded Base Sepolia wallet to complete the purchase." +
        "\nTestnet USDC faucet: https://faucet.circle.com\n",
    );
    return;
  }

  const account = privateKeyToAccount(PRIVATE_KEY);
  // "eip155:*" covers Base and Base Sepolia: the server's 402 says which one.
  const client = new x402Client().register("eip155:*", new ExactEvmScheme(account));
  const pay = wrapFetchWithPayment(fetch, client);

  console.log(`\n② Minting a certificate from ${account.address} — $0.01`);
  const created = await pay(`${BASE_URL}/bounties`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      issueUrl: ISSUE_URL,
      amount: 25,
      funder: account.address,
      terms: "Payable to the author of the first merged PR that closes this issue.",
    }),
  });
  const cert = (await created.json()) as {
    certificate: { bountyId: string } & Record<string, unknown>;
    signature: string;
    settleKey: string;
  };
  if (!created.ok) throw new Error(`mint failed: ${created.status} ${JSON.stringify(cert)}`);

  console.log("\n   the artifact — a signed bounty certificate:");
  console.log(JSON.stringify(cert.certificate, null, 2));
  console.log(`   signature: ${cert.signature}`);
  console.log(`   settleKey: ${cert.settleKey}   ← keep this secret, it closes the bounty`);
  const r1 = created.headers.get("PAYMENT-RESPONSE");
  if (r1) console.log("   PAYMENT-RESPONSE:", decodePaymentResponseHeader(r1));

  const bountyId: string = cert.certificate.bountyId;

  console.log(`\n③ Buying a verification report for ${bountyId} — $0.002`);
  const verified = await pay(`${BASE_URL}/verify/${bountyId}`);
  const verification = (await verified.json()) as {
    report: { eligible: boolean; eligibleReason: string; mergedPrs: { number: number }[] } & Record<string, unknown>;
  };
  if (!verified.ok) throw new Error(`verify failed: ${verified.status}`);
  console.log(JSON.stringify(verification.report, null, 2));

  // Anyone can check a signature for free — no payment, no secret required.
  const check = await fetch(`${BASE_URL}/check-signature`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ payload: cert.certificate, signature: cert.signature }),
  });
  console.log(`   certificate signature valid: ${((await check.json()) as { valid: boolean }).valid}`);

  if (verification.report.eligible) {
    console.log(`\n④ Settling ${bountyId} — free`);
    const settled = await fetch(`${BASE_URL}/settle/${bountyId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        settleKey: cert.settleKey,
        payoutAddress: account.address,
        prNumber: verification.report.mergedPrs[0]?.number,
      }),
    });
    console.log(JSON.stringify(await settled.json(), null, 2));
    console.log(
      "\n   Remember: the receipt records the payout. Transferring the $25 to the claimant " +
        "is yours to do — this service is non-custodial.",
    );
  } else {
    console.log(`\n④ Not settleable yet: ${verification.report.eligibleReason}`);
  }
}

main().catch((err) => {
  console.error("\nfailed:", err instanceof Error ? err.message : err);
  process.exit(1);
});

/* ---------------------------------------------------------------------------
 * Paying on the SOLANA rail instead
 * ---------------------------------------------------------------------------
 * The same 402 carries a Solana entry (Solana Devnet next to Base Sepolia,
 * Solana mainnet next to Base). Register the official SVM scheme next to (or
 * instead of) the EVM one; the client picks whichever rail it has a signer for.
 * The facilitator's fee payer (`extra.feePayer`) covers the SOL network fee, so
 * the buyer spends USDC only.
 *
 *   import { ExactSvmScheme } from "@x402/svm/exact/client";
 *   import { createKeyPairSignerFromBytes } from "@solana/kit";
 *   import { base58 } from "@scure/base";
 *
 *   const signer = await createKeyPairSignerFromBytes(base58.decode(process.env.SOLANA_PRIVATE_KEY!));
 *   const client = new x402Client().register("solana:*", new ExactSvmScheme(signer));
 *   const pay = wrapFetchWithPayment(fetch, client);
 *
 * ---------------------------------------------------------------------------
 * The raw dual-rail 402, for reference
 * ---------------------------------------------------------------------------
 *   $ curl -s -X POST localhost:4027/bounties -H 'content-type: application/json' \
 *       -d '{"issueUrl":"https://github.com/nodejs/node/issues/1","amount":25}' \
 *     | jq '.accepts[] | {network, payTo, amount}'
 *   { "network": "eip155:84532", "payTo": "0x40252CFDF8B20Ed757D61ff157719F33Ec332402", "amount": "10000" }
 *   { "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", "payTo": "WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW", "amount": "10000" }
 */
