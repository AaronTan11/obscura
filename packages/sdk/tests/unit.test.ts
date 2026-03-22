import { describe, it, expect } from "bun:test";
import { Keypair, PublicKey } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import { getDepositPda, getVaultPda } from "../src/program";
import { AuthManager } from "../src/auth";
import {
  PAYMENTS_PROGRAM,
  DEPOSIT_PDA_SEED,
  VAULT_PDA_SEED,
  DEFAULT_DECIMALS,
} from "../src/constants";

describe("PDA Derivation", () => {
  const programId = PAYMENTS_PROGRAM;
  const user = Keypair.generate().publicKey;
  const mint = Keypair.generate().publicKey;

  it("derives deposit PDA deterministically", () => {
    const pda1 = getDepositPda(programId, user, mint);
    const pda2 = getDepositPda(programId, user, mint);
    expect(pda1.toBase58()).toBe(pda2.toBase58());
  });

  it("derives deposit PDA matching manual derivation", () => {
    const pda = getDepositPda(programId, user, mint);
    const [expected] = PublicKey.findProgramAddressSync(
      [Buffer.from(DEPOSIT_PDA_SEED), user.toBuffer(), mint.toBuffer()],
      programId,
    );
    expect(pda.toBase58()).toBe(expected.toBase58());
  });

  it("derives vault PDA matching manual derivation", () => {
    const pda = getVaultPda(programId, mint);
    const [expected] = PublicKey.findProgramAddressSync(
      [Buffer.from(VAULT_PDA_SEED), mint.toBuffer()],
      programId,
    );
    expect(pda.toBase58()).toBe(expected.toBase58());
  });

  it("different users produce different deposit PDAs", () => {
    const user2 = Keypair.generate().publicKey;
    const pda1 = getDepositPda(programId, user, mint);
    const pda2 = getDepositPda(programId, user2, mint);
    expect(pda1.toBase58()).not.toBe(pda2.toBase58());
  });

  it("different mints produce different deposit PDAs", () => {
    const mint2 = Keypair.generate().publicKey;
    const pda1 = getDepositPda(programId, user, mint);
    const pda2 = getDepositPda(programId, user, mint2);
    expect(pda1.toBase58()).not.toBe(pda2.toBase58());
  });

  it("different mints produce different vault PDAs", () => {
    const mint2 = Keypair.generate().publicKey;
    const pda1 = getVaultPda(programId, mint);
    const pda2 = getVaultPda(programId, mint2);
    expect(pda1.toBase58()).not.toBe(pda2.toBase58());
  });
});

describe("AuthManager", () => {
  const teeUrl = "https://tee.magicblock.app";
  const pubkey = Keypair.generate().publicKey;

  it("starts unauthenticated", () => {
    const auth = new AuthManager(teeUrl);
    expect(auth.isAuthenticated(pubkey)).toBe(false);
    expect(auth.getValidToken(pubkey)).toBeNull();
  });

  it("clears tokens", () => {
    const auth = new AuthManager(teeUrl);
    auth.clearToken(pubkey);
    expect(auth.isAuthenticated(pubkey)).toBe(false);
  });
});

describe("Amount Conversion", () => {
  it("converts human units to base units correctly", () => {
    const amount = 100;
    const decimals = DEFAULT_DECIMALS; // 6
    const baseUnits = new BN(Math.round(amount * Math.pow(10, decimals)));
    expect(baseUnits.toNumber()).toBe(100_000_000);
  });

  it("handles fractional amounts", () => {
    const amount = 0.5;
    const decimals = DEFAULT_DECIMALS;
    const baseUnits = new BN(Math.round(amount * Math.pow(10, decimals)));
    expect(baseUnits.toNumber()).toBe(500_000);
  });

  it("handles small amounts without floating point errors", () => {
    const amount = 0.000001;
    const decimals = DEFAULT_DECIMALS;
    const baseUnits = new BN(Math.round(amount * Math.pow(10, decimals)));
    expect(baseUnits.toNumber()).toBe(1);
  });
});
