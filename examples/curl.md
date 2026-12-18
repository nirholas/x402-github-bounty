# The raw 402 → pay → 200 walkthrough

No SDK — just HTTP, so you can see exactly what the protocol does.

```bash
npm install && npm run dev     # http://localhost:4027
```

## 0. Discover the service for free

```bash
curl -s localhost:4027/ | jq
curl -s localhost:4027/.well-known/x402 | jq '.resources[] | {resource, price}'
```

```
{ "resource": "POST /bounties",        "price": "$0.01" }
{ "resource": "GET /verify/:bountyId", "price": "$0.002" }
```

## 1. Mint a certificate without paying → 402 with **both** rails

```bash
curl -i -s -X POST localhost:4027/bounties \
  -H 'content-type: application/json' \
  -d '{"issueUrl":"https://github.com/nodejs/node/issues/1","amount":25}'
```

```http
HTTP/1.1 402 Payment Required
Content-Type: application/json
PAYMENT-REQUIRED: eyJ4NDAyVmVyc2lvbiI6Miwi…
```

The `PAYMENT-REQUIRED` header is the base64 of the same object the body carries (x402 v2):

```jsonc
{
  "x402Version": 2,
  "error": "PAYMENT-SIGNATURE header is required",
  "resource": {
    "url": "http://localhost:4027/bounties",
    "description": "Mint a signed bounty certificate against a live-verified open GitHub issue",
    "mimeType": "application/json",
    "serviceName": "x402-github-bounty"
  },
  "accepts": [
    {
      "scheme": "exact",
      "network": "eip155:84532",
      "amount": "10000",             // 10000 atomic units = $0.01 USDC (6 dp)
      "payTo": "0x40252CFDF8B20Ed757D61ff157719F33Ec332402",
      "maxTimeoutSeconds": 120,
      "asset": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
      "extra": { "name": "USDC", "version": "2" }
    },
    {
      "scheme": "exact",
      "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
      "amount": "10000",
      "payTo": "WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW",
      "maxTimeoutSeconds": 120,
      "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
      "extra": { "feePayer": "<the facilitator's fee payer>" }
    }
  ]
}
```

Note the price is the **mint fee**, not the bounty. `$0.01` buys the certificate; the `$25`
you declared is a pledge signed into it.

Just the rails:

```bash
curl -s -X POST localhost:4027/bounties -H 'content-type: application/json' \
  -d '{"issueUrl":"https://github.com/nodejs/node/issues/1","amount":25}' \
  | jq '.accepts[] | {network, asset, payTo, amount}'
```

## 2. Build the payment

`PAYMENT-SIGNATURE` is base64 of an x402 v2 `PaymentPayload` (it echoes the `accepts` entry
you picked in `accepted`) proving you authorised exactly
`amount` to `payTo` on the rail you chose.

**EVM rail** — an EIP-3009 `transferWithAuthorization` signature:

```jsonc
{
  "x402Version": 2,
  "resource": { "url": "…", … },
  "accepted": { "scheme": "exact", "network": "eip155:84532", "amount": "…", … },
  "payload": {
    "signature": "0x…",
    "authorization": {
      "from": "0xYourWallet",
      "to": "0x40252CFDF8B20Ed757D61ff157719F33Ec332402",
      "value": "10000",
      "validAfter": "0",
      "validBefore": "1791234567",
      "nonce": "0x…"
    }
  }
}
```

**Solana rail** — a signed SPL `transferChecked` transaction, base64, in the same envelope.
The fee payer is `extra.feePayer`. `ExactSvmScheme` from `@x402/svm/exact/client` builds
and signs it for you.

```bash
PAYMENT_SIGNATURE=$(printf '%s' "$PAYLOAD_JSON" | base64 -w0)
```

Worth doing by hand once. After that:

```bash
PRIVATE_KEY=0xyourTestnetKey npm run client
```

## 3. Retry with the header → 200 + the certificate

```bash
curl -i -s -X POST localhost:4027/bounties \
  -H 'content-type: application/json' \
  -H "PAYMENT-SIGNATURE: $PAYMENT_SIGNATURE" \
  -d '{"issueUrl":"https://github.com/nodejs/node/issues/1","amount":25,"funder":"0xYourWallet"}'
```

```http
HTTP/1.1 200 OK
PAYMENT-RESPONSE: eyJzdWNjZXNzIjp0cnVlLCJ0cmFuc2FjdGlvbiI6…
```

```json
{
  "certificate": {
    "type": "x402-bounty-certificate",
    "bountyId": "0f0c4b9e-…",
    "issueUrl": "https://github.com/nodejs/node/issues/1",
    "repo": "nodejs/node",
    "issueNumber": 1,
    "issueTitle": "…",
    "amount": "25.00",
    "currency": "USD",
    "terms": "Payable to the author of the first merged PR that closes the issue…",
    "funder": "0xYourWallet",
    "createdAt": "2026-08-07T12:00:00.000Z",
    "expiresAt": "2026-11-05T12:00:00.000Z"
  },
  "signature": "9f2c…",
  "algorithm": "HMAC-SHA256 over canonical JSON",
  "settleKey": "b71e…",
  "verifyUrl": "/verify/0f0c4b9e-…",
  "receipt": { "success": true, "rail": "evm", "network": "eip155:84532", "transaction": null, "payer": "0x…", "amount": "…" }
}
```

The server called GitHub before signing: if that issue did not exist, was a PR, or was
already closed, you would have got a 404 / 400 / 409 instead — and no certificate.

## 4. Buy a verification report — $0.002

```bash
curl -s localhost:4027/verify/$BOUNTY_ID -H "PAYMENT-SIGNATURE: $PAYMENT_SIGNATURE_2000" | jq .report
```

```json
{
  "type": "x402-bounty-verification",
  "bountyId": "0f0c4b9e-…",
  "bountyStatus": "open",
  "issue": { "state": "closed", "closedAt": "2026-09-01T…", "stateReason": "completed" },
  "mergedPrs": [
    { "number": 124, "title": "fix: …", "author": "octocat",
      "url": "https://github.com/nodejs/node/pull/124",
      "mergedAt": "2026-09-01T…", "mergeCommit": "abc123…" }
  ],
  "eligible": true,
  "eligibleReason": "issue closed with merged PR(s) referencing it",
  "source": "github-live",
  "checkedAt": "2026-09-02T…"
}
```

The price is separate ($0.002 → `amount: "2000"`), so it needs its own payment.

## 5. Settle — free

```bash
curl -s -X POST localhost:4027/settle/$BOUNTY_ID \
  -H 'content-type: application/json' \
  -d '{"settleKey":"b71e…","payoutAddress":"0xClaimantWallet","prNumber":124}' | jq
```

```json
{
  "receipt": {
    "type": "x402-bounty-payout-receipt",
    "bountyId": "0f0c4b9e-…",
    "amount": "25.00",
    "currency": "USD",
    "payoutAddress": "0xClaimantWallet",
    "payoutPr": 124,
    "settledAt": "2026-09-02T…",
    "note": "The funder is responsible for transferring the bounty amount to payoutAddress; this receipt is the signed settlement record."
  },
  "signature": "3ab8…"
}
```

## 6. Check any signature — free

```bash
curl -s -X POST localhost:4027/check-signature \
  -H 'content-type: application/json' \
  -d "{\"payload\": $CERTIFICATE_JSON, \"signature\": \"9f2c…\"}" | jq
# { "valid": true, "type": "x402-bounty-certificate", "checkedAt": "…" }
```

Change one byte of the payload and `valid` flips to `false`.

## Errors you may hit

| what you sent | you get |
|---|---|
| no header on a paid route | 402, `error: "PAYMENT-SIGNATURE header is required"` |
| garbage header | 402, `error: "invalid PAYMENT-SIGNATURE header: …"` |
| a rail we don't take | 402, `error: "unsupported rail: …"` |
| short-paid or expired authorisation | 402, `error:` the facilitator's `invalidReason` |
| valid payment, but settlement fails | 402, `error:` the facilitator's `errorReason`, no content |
| an issue URL that isn't one | 400, `INVALID_ISSUE_URL` |
| a PR URL instead of an issue | 400, `NOT_AN_ISSUE` |
| an issue that is already closed | 409, `ISSUE_CLOSED` |
| an issue that doesn't exist | 404, `ISSUE_NOT_FOUND` |
| the wrong `settleKey` | 403, `FORBIDDEN` |
| too many anonymous GitHub calls | 502, `GITHUB_RATE_LIMITED` — set `GITHUB_TOKEN` |
