/**
 * Integration test for @obscura/pay SDK
 *
 * Tests the full flow: deposit → pay → balance → withdraw
 * Requires: devnet SOL (auto-airdrops), TEE endpoint access
 *
 * Run: bun test tests/integration.test.ts
 */
import { describe, it, expect, beforeAll } from "bun:test";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  Keypair,
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  SystemProgram,
} from "@solana/web3.js";
import {
  createMint,
  createAssociatedTokenAccountIdempotent,
  mintToChecked,
  TOKEN_PROGRAM_ID,
  getAccount,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import nacl from "tweetnacl";
import { Obscura } from "../src/client";
import type { AnchorWallet } from "../src/types";

// Keypair-based wallet adapter for testing
class TestWallet implements AnchorWallet {
  constructor(private keypair: Keypair) {}

  get publicKey() {
    return this.keypair.publicKey;
  }

  async signTransaction<T extends Transaction>(tx: T): Promise<T> {
    tx.partialSign(this.keypair);
    return tx;
  }

  async signAllTransactions<T extends Transaction>(txs: T[]): Promise<T[]> {
    for (const tx of txs) {
      tx.partialSign(this.keypair);
    }
    return txs;
  }
}

function makeSignMessage(keypair: Keypair) {
  return async (message: Uint8Array): Promise<Uint8Array> => {
    return nacl.sign.detached(message, keypair.secretKey);
  };
}

function loadLocalKeypair(): Keypair {
  const keyPath = path.join(os.homedir(), ".config", "solana", "id.json");
  const keyData = JSON.parse(fs.readFileSync(keyPath, "utf-8"));
  return Keypair.fromSecretKey(Uint8Array.from(keyData));
}

// Wait for account to exist
async function waitForAccount(
  connection: Connection,
  pubkey: PublicKey,
  maxRetries = 30,
): Promise<void> {
  for (let i = 0; i < maxRetries; i++) {
    const info = await connection.getAccountInfo(pubkey);
    if (info) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Account ${pubkey.toBase58()} not found after ${maxRetries}s`);
}

// Persistent test keypair — reuse across runs to avoid re-paying rent
const TEST_KEYPAIR_PATH = path.join(os.tmpdir(), "obscura-test-keypair.json");
const TEST_RECIPIENT_PATH = path.join(os.tmpdir(), "obscura-test-recipient.json");

function loadOrCreateKeypair(filePath: string): Keypair {
  try {
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    return Keypair.fromSecretKey(Uint8Array.from(data));
  } catch {
    const kp = Keypair.generate();
    fs.writeFileSync(filePath, JSON.stringify(Array.from(kp.secretKey)));
    return kp;
  }
}

describe("Obscura SDK Integration", () => {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  const faucet = loadLocalKeypair();
  const userKp = loadOrCreateKeypair(TEST_KEYPAIR_PATH);
  const recipientKp = loadOrCreateKeypair(TEST_RECIPIENT_PATH);
  const wallet = new TestWallet(userKp);
  const signMessage = makeSignMessage(userKp);

  let tokenMint: PublicKey;
  let obscura: Obscura;

  const MINT_AMOUNT = 1000;
  const DEPOSIT_AMOUNT = 100;
  const PAY_AMOUNT = 10;

  beforeAll(async () => {
    console.log("Faucet:", faucet.publicKey.toBase58());
    console.log("User:", userKp.publicKey.toBase58());
    console.log("Recipient:", recipientKp.publicKey.toBase58());

    // Only fund if balance is low
    const currentBalance = await connection.getBalance(userKp.publicKey);
    console.log("Current balance:", currentBalance / LAMPORTS_PER_SOL, "SOL");

    if (currentBalance < 0.04 * LAMPORTS_PER_SOL) {
      console.log("Funding test user (0.05 SOL)...");
      const fundTx = new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: faucet.publicKey,
          toPubkey: userKp.publicKey,
          lamports: 0.05 * LAMPORTS_PER_SOL,
        }),
      );
      fundTx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
      fundTx.feePayer = faucet.publicKey;
      fundTx.sign(faucet);
      const fundSig = await connection.sendRawTransaction(fundTx.serialize());
      await connection.confirmTransaction(fundSig);
    } else {
      console.log("Already funded, skipping");
    }

    const balance = await connection.getBalance(userKp.publicKey);
    console.log("Balance:", balance / LAMPORTS_PER_SOL, "SOL");

    // Create test token mint
    console.log("Creating test token mint...");
    tokenMint = await createMint(
      connection,
      userKp,
      userKp.publicKey,
      null,
      6,
      undefined,
      undefined,
      TOKEN_PROGRAM_ID,
    );
    await waitForAccount(connection, tokenMint);
    console.log("Token mint:", tokenMint.toBase58());

    // Create ATA and mint tokens
    console.log("Creating ATA and minting tokens...");
    const userAta = await createAssociatedTokenAccountIdempotent(
      connection,
      userKp,
      tokenMint,
      userKp.publicKey,
      undefined,
      TOKEN_PROGRAM_ID,
    );
    await waitForAccount(connection, userAta);

    await mintToChecked(
      connection,
      userKp,
      tokenMint,
      userAta,
      userKp.publicKey,
      MINT_AMOUNT * 1_000_000, // 6 decimals
      6,
      undefined,
      undefined,
      TOKEN_PROGRAM_ID,
    );

    const ataInfo = await getAccount(connection, userAta);
    console.log("Token balance:", Number(ataInfo.amount) / 1_000_000);

    // Initialize Obscura
    obscura = new Obscura({
      rpcUrl: "https://api.devnet.solana.com",
      teeUrl: "https://tee.magicblock.app",
      wallet,
      signMessage,
    });
  }, 60_000); // 60s timeout for setup

  it("derives PDAs correctly", () => {
    const depositPda = obscura.getDepositPda(userKp.publicKey, tokenMint);
    expect(depositPda).toBeInstanceOf(PublicKey);

    const vaultPda = obscura.getVaultPda(tokenMint);
    expect(vaultPda).toBeInstanceOf(PublicKey);

    // Different user = different PDA
    const otherPda = obscura.getDepositPda(recipientKp.publicKey, tokenMint);
    expect(otherPda.toBase58()).not.toBe(depositPda.toBase58());
  });

  it("starts unauthenticated", () => {
    expect(obscura.isAuthenticated()).toBe(false);
  });

  it("authenticates with TEE", async () => {
    await obscura.authenticate();
    expect(obscura.isAuthenticated()).toBe(true);
  }, 30_000);

  it("shows zero balance before deposit", async () => {
    const bal = await obscura.balance(tokenMint);
    expect(bal.mainnet).toBe(0);
    expect(bal.ephemeral).toBe(0);
    expect(bal.isDelegated).toBe(false);
  }, 15_000);

  it("deposits tokens into vault", async () => {
    const result = await obscura.deposit(DEPOSIT_AMOUNT, tokenMint);
    expect(result.status).toBe("settled");
    expect(result.signatures.length).toBeGreaterThan(0);
    console.log("Deposit tx:", result.signatures[0]);

    // Verify balance updated
    const bal = await obscura.balance(tokenMint);
    expect(bal.mainnet).toBe(DEPOSIT_AMOUNT);
    console.log("Deposit balance:", bal.mainnet);
  }, 30_000);

  it("pays recipient privately", async () => {
    const result = await obscura.pay({
      recipient: recipientKp.publicKey,
      amount: PAY_AMOUNT,
      mint: tokenMint,
    });
    expect(result.status).toBe("settled");
    expect(result.signatures.length).toBeGreaterThan(0);
    console.log("Pay txs:", result.signatures);
  }, 60_000); // Private transfer can take time due to delegation/undelegation

  it("shows updated balances after payment", async () => {
    const senderBal = await obscura.balance(tokenMint);
    console.log("Sender balance after pay:", senderBal);

    const recipientBal = await obscura.balance(tokenMint, recipientKp.publicKey);
    console.log("Recipient balance after pay:", recipientBal);
  }, 15_000);

  it("withdraws tokens from vault", async () => {
    // Need to withdraw from delegated state
    const bal = await obscura.balance(tokenMint);
    const withdrawAmount = bal.isDelegated ? bal.ephemeral : bal.mainnet;

    if (withdrawAmount > 0) {
      const result = await obscura.withdraw(withdrawAmount, tokenMint);
      expect(result.status).toBe("settled");
      console.log("Withdraw tx:", result.signatures);
    } else {
      console.log("No balance to withdraw (may be delegated)");
    }
  }, 60_000);
});
