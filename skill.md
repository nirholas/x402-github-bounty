# x402-github-bounty

> Fund GitHub issues with x402 — signed bounty certificates, merged-PR verification reports, settlement receipts. Every artifact is returned in the paid response body and verified against live GitHub state.

x402-github-bounty lets any agent or human put money on a GitHub issue. Creating a bounty live-verifies the issue via the GitHub REST API and returns an HMAC-signed bounty certificate. Anyone can then buy a verification report — live GitHub state showing whether the issue closed and which merged PRs reference it — and the funder settles with a signed payout receipt.

**Base URL**: `http://localhost:4027` when self-hosted — replace with the deployment you are
talking to. **Contact**: nichxbt@gmail.com

**Custody**: this service is non-custodial. It verifies GitHub state and signs certificates,
reports and receipts. It never holds the bounty money — the funder pays the claimant
directly and the signed receipt is the settlement record.

## `POST /bounties` — $0.01

Create a bounty on a live-verified open GitHub issue.

- **Body**:
```json
{
  "issueUrl": "https://github.com/owner/repo/issues/123",
  "amount": 25,
  "terms": "optional payout terms",
  "funder": "0xFunderAddressOrName (optional)",
  "expiryDays": 90
}
```
**Response 200** — the signed certificate (the purchased artifact), plus a secret `settleKey` that authorises settlement:
```json
{
  "certificate": {
    "type": "x402-bounty-certificate",
    "bountyId": "uuid",
    "issueUrl": "https://github.com/owner/repo/issues/123",
    "repo": "owner/repo",
    "issueNumber": 123,
    "issueTitle": "...",
    "amount": "25.00",
    "currency": "USD",
    "terms": "...",
    "funder": null,
    "createdAt": "...",
    "expiresAt": "..."
  },
  "signature": "hmac-sha256 hex over canonical JSON",
  "settleKey": "keep secret — authorizes POST /settle/:bountyId",
  "verifyUrl": "/verify/<bountyId>"
}
```

## `GET /verify/:bountyId` — $0.002

A signed verification report built from live GitHub state at request time: is the issue
closed, which merged PRs reference it, who authored them, and whether the bounty is eligible
to pay out. Pay-per-poll — each call is a fresh, signed snapshot.

**Parameters**

| name | in | type | required | notes |
|---|---|---|---|---|
| `bountyId` | path | string | yes | The `bountyId` from a certificate issued by this deployment |

**Response 200**
```json
{
  "report": {
    "type": "x402-bounty-verification",
    "bountyId": "uuid",
    "issue": { "state": "closed", "closedAt": "...", "stateReason": "completed" },
    "mergedPrs": [{ "number": 124, "title": "...", "author": "octocat", "url": "...", "mergedAt": "...", "mergeCommit": "..." }],
    "eligible": true,
    "eligibleReason": "issue closed with merged PR(s) referencing it",
    "source": "github-live",
    "checkedAt": "..."
  },
  "signature": "..."
}
```

## `POST /settle/:bountyId` — free

Close a bounty and get the signed payout receipt back immediately. Free because the mint fee
already paid for this bounty's lifecycle, and because a funder should never be charged to do
the right thing. Marks the bounty `settled`; a second attempt returns `409`.

**Parameters**

| name | in | type | required | notes |
|---|---|---|---|---|
| `bountyId` | path | string | yes | The bounty being closed |
| `settleKey` | body | string | yes | The secret returned once with the certificate; stored only as a hash |
| `payoutAddress` | body | string | yes | Solana address (base58) or `0x` + 40 hex, where you are sending the money |
| `prNumber` | body | integer | no | The merged PR being paid for, recorded in the receipt |

**Response 200**

```json
{
  "receipt": {
    "type": "x402-bounty-payout-receipt",
    "bountyId": "0f0c4b9e-…",
    "issueUrl": "https://github.com/nodejs/node/issues/1",
    "amount": "25.00",
    "currency": "USD",
    "payoutAddress": "0xClaimantWallet",
    "payoutPr": 124,
    "settledAt": "2026-09-02T10:14:00.000Z",
    "note": "The funder is responsible for transferring the bounty amount to payoutAddress; this receipt is the signed settlement record."
  },
  "signature": "3ab8…"
}
```

**You still owe the money.** This service is non-custodial — it never received your bounty,
so it cannot forward it. The receipt is a signed, timestamped record that you committed to
pay and to whom.

## Free routes

| route | returns |
| --- | --- |
| `GET /` | service card: rails, prices, doc links |
| `GET /health` | `{ ok, uptime }` |
| `GET /bounties` | the public bounty board (every certificate, minus secrets) |
| `POST /check-signature` | `{ valid }` — validate any certificate / report / receipt this server issued. Body: `{ payload, signature }` |
| `GET /skill.md` | this file |
| `GET /.well-known/x402` | machine-readable resource manifest |
| `GET /openapi.json` | OpenAPI 3.1 |

## Payment

This service speaks **x402 v2** (HTTP 402 Payment Required). Every paid route answers an
unpaid request with a 402 whose `PaymentRequired` object (in the `PAYMENT-REQUIRED` header,
base64, and as the JSON body) carries **two rails — USDC on Base (EVM) and USDC on Solana.
Your client picks whichever it can sign.**

```jsonc
{
  "x402Version": 2,
  "error": "PAYMENT-SIGNATURE header is required",
  "resource": { "url": "http://localhost:4027/bounties", "mimeType": "application/json",
    "description": "Mint a signed bounty certificate against a live-verified open GitHub issue", "serviceName": "x402-github-bounty" },
  "accepts": [
    { "scheme": "exact", "network": "eip155:84532", "amount": "10000",
      "asset": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
      "payTo": "0x40252CFDF8B20Ed757D61ff157719F33Ec332402",
      "maxTimeoutSeconds": 120, "extra": { "name": "USDC", "version": "2" } },
    { "scheme": "exact", "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", "amount": "10000",
      "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
      "payTo": "WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW",
      "maxTimeoutSeconds": 120, "extra": { "feePayer": "<the facilitator's fee payer>" } }
  ],
  "extensions": { "bazaar": { "info": { "input": { … }, "output": { … } }, "schema": { … } } }
}
```

- **Protocol:** x402 v2, scheme `exact` · **Asset:** USDC (6 decimals) on both rails;
  `amount` is in atomic units. A v1 `X-PAYMENT` header is refused with a 402 that says to
  resend in `PAYMENT-SIGNATURE`.
- **Invocation contract:** the challenge carries the Bazaar discovery extension
  (`extensions.bazaar`): `info.input` (how to build the request) and `info.output` (an
  example of the 200 body), with JSON Schemas for both. They are elided above and generated
  from `openapi.json`, so an agent can plan and call the route from the challenge alone.
- **Networks** (CAIP-2): `eip155:84532` Base Sepolia (default) or `eip155:8453` Base;
  `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1` Solana Devnet (default) or
  `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` Solana mainnet. Solana follows the EVM side, so
  both rails default to test networks.
- **Facilitator:** one for both rails — `https://x402.org/facilitator` on testnets,
  `https://facilitator.payai.network` on mainnet; override with `FACILITATOR_URL`.
- **How to pay:** any x402 v2 client. `@x402/fetch` with `ExactEvmScheme` from
  `@x402/evm/exact/client` (and a `viem` account) on the EVM rail, or `ExactSvmScheme` from
  `@x402/svm/exact/client` on Solana (the fee is paid by `extra.feePayer`, so you need no SOL).
- **When you are charged:** the payment is verified, the route runs, and it settles only if
  the route answered below 400. A bad body, a pull-request URL, a missing or closed issue (400/404/409) or a GitHub failure (502) costs nothing.
- **Receipt:** paid responses carry `PAYMENT-RESPONSE` (base64 JSON: `success`,
  `transaction`, `network`, `payer`). The body repeats the payment inline as `receipt`
  (`rail`, `network`, `payer`, `amount`, `asset`); its `transaction` is `null` because
  settlement happens after the body is built — read the hash from the header.

## What the price buys, and what it does not

`$0.01` mints the certificate. It is **not** the bounty. The `amount` you declare is a
pledge recorded and signed inside the certificate; you pay the claimant yourself and record
it with `POST /settle/:bountyId`. Nothing here custodies funds, which is why nothing here
can run off with them.

## Signatures

Every artifact — certificate, verification report, payout receipt — is HMAC-SHA256 over
canonical (recursively key-sorted) JSON using the deployment's `SIGNING_SECRET`. To check
one, POST it back:

```bash
curl -s -X POST $BASE/check-signature -H 'content-type: application/json' \
  -d '{"payload": <the signed object>, "signature": "<hex>"}'
# { "valid": true, "type": "x402-bounty-certificate", "checkedAt": "..." }
```

Signatures are only as trustworthy as the deployment that issued them: a certificate proves
*this server* saw that issue open at that time, not that anyone escrowed money.

## Errors

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `BAD_REQUEST` / `INVALID_ISSUE_URL` / `NOT_AN_ISSUE` | Malformed input |
| 402 | — | Payment required, rejected or not settled; body (and `PAYMENT-REQUIRED`) is the dual-rail challenge with `error` explaining why |

None of the 4xx/5xx answers on a paid route is charged: the payment settles only after the route answered below 400.
| 403 | `FORBIDDEN` | settleKey mismatch |
| 404 | `ISSUE_NOT_FOUND` / `BOUNTY_NOT_FOUND` | No such issue/bounty |
| 409 | `ISSUE_CLOSED` / `ALREADY_CLOSED` | State conflict |
| 502 | `GITHUB_RATE_LIMITED` / `GITHUB_ERROR` | GitHub upstream trouble |

## Data source

GitHub REST API v3, live on every call. `GITHUB_TOKEN` is optional: without it the server
gets GitHub's 60 requests/hour anonymous quota, with it 5,000/hour plus access to issues in
private repos you can read. There is no fixture mode — a verification report always reflects
GitHub state at `checkedAt`.

## Discovery

Manifest: `/.well-known/x402` · OpenAPI: `/openapi.json` · Docs:
<https://nirholas.github.io/x402-github-bounty/>
