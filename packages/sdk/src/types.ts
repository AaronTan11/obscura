import type { PublicKey, Transaction } from "@solana/web3.js";
import type { BN } from "@coral-xyz/anchor";
import type { IdlAccounts } from "@coral-xyz/anchor";
import type { PrivatePayments } from "./idl/private_payments";

export type DepositAccount = IdlAccounts<PrivatePayments>["deposit"];

export interface AnchorWallet {
  publicKey: PublicKey;
  signTransaction<T extends Transaction>(tx: T): Promise<T>;
  signAllTransactions<T extends Transaction>(txs: T[]): Promise<T[]>;
}

export interface ObscuraConfig {
  rpcUrl?: string;
  teeUrl?: string;
  programId?: PublicKey;
  validatorPubkey?: PublicKey;
  wallet: AnchorWallet;
  signMessage: (message: Uint8Array) => Promise<Uint8Array>;
}

export interface PaymentResult {
  signatures: string[];
  status: "settled" | "failed";
}

export interface BalanceInfo {
  mainnet: number;
  ephemeral: number;
  isDelegated: boolean;
  depositPda: PublicKey;
  raw: { mainnet: BN; ephemeral: BN };
}

export interface TransferOptions {
  recipient: string | PublicKey;
  amount: number;
  mint: string | PublicKey;
  decimals?: number;
}

export interface DepositOptions {
  amount: number;
  mint: string | PublicKey;
  decimals?: number;
}

export interface WithdrawOptions {
  amount: number;
  mint: string | PublicKey;
  decimals?: number;
}
