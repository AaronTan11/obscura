# Obscura

Private payments SDK for Solana, powered by MagicBlock Private Ephemeral Rollups.

Every Solana payment is public. Obscura makes them private. One SDK, one function call.

## What it does

Obscura wraps MagicBlock's TEE-secured Private Ephemeral Rollups into a simple TypeScript SDK. Developers get four methods instead of managing 6 sequential transactions, session keys, delegation, and dual RPC connections themselves.

```typescript
import { Obscura } from "@obscura/pay";

const obscura = new Obscura({ wallet, signMessage });

await obscura.deposit(1, mint); // deposit to vault
await obscura.pay({ recipient, amount: 0.5, mint }); // private transfer (runs inside TEE)
await obscura.withdraw(0.5, mint); // withdraw to wallet
const balance = await obscura.balance(mint); // check balances
```

The actual payment between sender and recipient happens inside an Intel TDX Trusted Execution Environment. It never touches the Solana blockchain. On-chain, you only see a deposit into a vault and a delegation — not who got paid or how much.

## How it works

1. **Deposit** — tokens move from your wallet into a vault PDA on Solana
2. **Delegate** — your deposit account is delegated to a Private Ephemeral Rollup (TEE)
3. **Transfer** — balance changes happen privately inside the TEE, invisible to observers
4. **Settle** — state commits back to Solana
5. **Withdraw** — recipient withdraws tokens from the vault to their wallet

Under the hood, the SDK orchestrates session key creation, TEE authentication, account initialization, permission setup, delegation, the private transfer, and session revocation — all in a single `pay()` call.

## Project structure

```
obscura/
├── packages/sdk/          # @obscura/pay — the TypeScript SDK
│   ├── src/
│   │   ├── client.ts      # Obscura class (main entry point)
│   │   ├── auth.ts        # TEE authentication management
│   │   ├── operations/    # deposit, pay, withdraw, balance
│   │   ├── program.ts     # PDA derivation, Anchor program setup
│   │   └── constants.ts   # program IDs, endpoints
│   └── tests/             # unit + integration tests (8/8 passing on devnet)
├── apps/demo/             # Next.js demo app with wallet connect + wSOL
└── turbo.json
```

## Quick start

```bash
bun install
bun run --filter @obscura/pay build
cd apps/demo && bun run dev
```

Open `http://localhost:3333`, connect Phantom (devnet), wrap some SOL, authenticate with the TEE, and send a private payment.

## SDK API

### `new Obscura(config)`

- `wallet` — Solana wallet adapter (`{ publicKey, signTransaction, signAllTransactions }`)
- `signMessage` — wallet message signing function
- `rpcUrl` — Solana RPC (default: `rpc.magicblock.app/devnet`)
- `teeUrl` — TEE endpoint (default: `tee.magicblock.app`)

### `obscura.deposit(amount, mint, decimals?)`

Deposit tokens into the private vault. Initializes deposit account + permissions if first time.

### `obscura.pay({ recipient, amount, mint, decimals? })`

Send a private payment. Auto-authenticates with TEE if needed. Handles the full 6-transaction orchestration.

### `obscura.withdraw(amount, mint, decimals?)`

Withdraw tokens from vault back to your wallet. Handles undelegation if deposit is on the ER.

### `obscura.balance(mint, user?, decimals?)`

Query mainnet and ephemeral balances. Returns `{ mainnet, ephemeral, isDelegated }`.

### `obscura.authenticate()`

Manually authenticate with the TEE. Called automatically by `pay()` and `withdraw()` if needed.

## Tests

```bash
cd packages/sdk
bun test                           # unit tests (11 tests)
bun run test:integration           # devnet + TEE integration tests (8 tests)
```

## Built with

- [MagicBlock Private Ephemeral Rollups](https://docs.magicblock.gg) — TEE-secured execution
- [Solana](https://solana.com) — settlement layer
- [@solana/web3.js](https://github.com/solana-labs/solana-web3.js) + [Anchor](https://github.com/coral-xyz/anchor) — on-chain interaction
- [Next.js](https://nextjs.org) — demo app
- [Turborepo](https://turbo.build) + [Bun](https://bun.sh) — monorepo tooling
