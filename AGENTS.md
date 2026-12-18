# AGENTS.md

Operating notes for AI coding agents (Claude Code, Codex, Cursor, Copilot and others) working in this repository. Everything here is derived from the files actually in the tree, so trust it over guesses, and update it when the facts change.

## What this repository is

A self-hosted Express service that mints HMAC-signed GitHub issue bounty certificates ($0.01) and merged-PR verification reports ($0.002), paid in USDC on Solana or Base through x402. It is non-custodial: it records pledges and payouts but never holds funds.

- Homepage: https://nirholas.github.io/x402-github-bounty/
- Source: https://github.com/nirholas/x402-github-bounty
- Primary language: TypeScript (ESM, Node `^22.20.0 || >=24.5.0`)
- License: Apache License 2.0 (see the LICENSE file)

## Repository layout

- `src/server.ts`: routes, prices (`PAID_ROUTES`), certificate, report and receipt construction.
- `src/payments.ts`: dual-rail x402 v2 paywall (`paywall`, `activeRails`, `onPaymentNotSettled`): verify, run the route, settle only on success.
- `src/x402.ts`: x402 v2 protocol layer shared across the suite (headers, CAIP-2 networks, env defaults, one facilitator for both rails, Solana fee payer from the facilitator).
- `src/github.ts`: live GitHub REST client (issue lookup, merged PRs from the issue timeline).
- `src/sign.ts`: HMAC-SHA256 over canonical JSON. `src/store.ts`: JSON file ledger in `DATA_DIR` (default `data/`).
- `src/schemas.ts`: route schemas published in the 402 challenge.
- `public/`: served by the app (`openapi.json`, `.well-known/x402`, `index.html`). `docs/`: the GitHub Pages site (legacy build from `main:/docs`, `.nojekyll`), a different set of files.
- `skill.md`, `openapi.json`, `llms.txt`, `llms-full.txt`: agent-facing files at the repo root. `examples/`, `plugins/`: client examples and a Claude Code plugin.

## Rules specific to this repo

- The paywall verifies the payment, runs the route handler, and settles only if it answered below 400 (x402 v2 flow), so 400, 404, 409 and 502 responses are not charged. A handler that writes state before answering must register an undo with `onPaymentNotSettled(res, …)` (as `POST /bounties` does with `deleteBounty`), because settlement can still fail after the handler ran. No route moves money onward, so none needs to settle first.
- Both rails default to test networks (Base Sepolia, Solana Devnet; Solana follows `NETWORK`), and one facilitator settles both. The x402 v2 protocol layer is `src/x402.ts`, shared verbatim across the suite: do not edit it per repo. Keep docs consistent with it and `src/payments.ts`.
- The service must stay non-custodial: never add code that holds or moves bounty funds.
- Keep `openapi.json` and `public/openapi.json` identical, and keep prices in step across `src/server.ts`, `public/.well-known/x402`, `skill.md` and the docs.
- Never commit `data/bounties.json` or a real `SIGNING_SECRET`.

## Commands

| Task | Command |
|---|---|
| dev | `npm run dev` |
| start | `npm start` |
| build | `npm run build` |

Run the build command above (it typechecks) before you consider a change finished. If a command fails on code you did not touch, say so in your report instead of silently skipping it.

## Conventions

- TypeScript runs in strict mode; do not loosen `tsconfig.json` to make an error go away.
- `.env` files are gitignored; never commit credentials, and read configuration from environment variables.
- Commit messages follow Conventional Commits (`type(scope): summary`), matching the existing history.
- Read the surrounding code before adding to it, and match its naming, file organisation and error-handling style.
- Keep `README.md` accurate: if a change alters behaviour, commands or configuration, update the docs in the same commit.
- Do not leave TODO comments, stub functions, placeholder data or commented-out code behind. Finish what you start or leave it out.
- Small, focused commits with a subject line that describes the change, not the act of committing.

## Where to raise things

- Bugs and feature requests: https://github.com/nirholas/x402-github-bounty/issues
- Questions and ideas: https://github.com/nirholas/x402-github-bounty/discussions
- Security issues: report privately at https://github.com/nirholas/x402-github-bounty/security/advisories/new, never in a public issue.
