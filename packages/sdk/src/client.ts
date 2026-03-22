import { Program } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import type { PrivatePayments } from "./idl/private_payments";
import {
  DEFAULT_DECIMALS,
  DEFAULT_RPC_URL,
  DEFAULT_TEE_URL,
  DEFAULT_VALIDATOR,
  PAYMENTS_PROGRAM,
} from "./constants";
import type {
  AnchorWallet,
  BalanceInfo,
  ObscuraConfig,
  PaymentResult,
  TransferOptions,
} from "./types";
import { AuthManager } from "./auth";
import { createSolanaConnection, createEphemeralConnection } from "./connection";
import {
  createProgram,
  getDepositPda as derivePda,
  getVaultPda as deriveVaultPda,
} from "./program";
import { getBalance } from "./operations/balance";
import { depositTokens } from "./operations/deposit";
import { withdrawTokens } from "./operations/withdraw";
import { payPrivately } from "./operations/pay";

export class Obscura {
  private wallet: AnchorWallet;
  private signMessageFn: (msg: Uint8Array) => Promise<Uint8Array>;
  private authManager: AuthManager;
  private connection: Connection;
  private ephemeralConnection: Connection | null = null;
  private program: Program<PrivatePayments>;
  private ephemeralProgram: Program<PrivatePayments> | null = null;
  private programId: PublicKey;
  private validatorPubkey: PublicKey;
  private teeUrl: string;

  constructor(config: ObscuraConfig) {
    const rpcUrl = config.rpcUrl ?? DEFAULT_RPC_URL;
    this.teeUrl = config.teeUrl ?? DEFAULT_TEE_URL;
    this.programId = config.programId ?? PAYMENTS_PROGRAM;
    this.validatorPubkey = config.validatorPubkey ?? DEFAULT_VALIDATOR;
    this.wallet = config.wallet;
    this.signMessageFn = config.signMessage;

    this.authManager = new AuthManager(this.teeUrl);
    this.connection = createSolanaConnection(rpcUrl);
    this.program = createProgram(this.connection, this.wallet);
  }

  /**
   * Authenticate with the TEE. Required before pay() or balance() on delegated accounts.
   */
  async authenticate(): Promise<void> {
    const token = await this.authManager.authenticate(this.wallet.publicKey, this.signMessageFn);
    this.ephemeralConnection = createEphemeralConnection(this.teeUrl, token);
    this.ephemeralProgram = createProgram(this.ephemeralConnection, this.wallet);
  }

  /**
   * Check if authenticated with the TEE.
   */
  isAuthenticated(): boolean {
    return this.authManager.isAuthenticated(this.wallet.publicKey);
  }

  private async ensureEphemeral(): Promise<{
    connection: Connection;
    program: Program<PrivatePayments>;
  }> {
    if (!this.ephemeralConnection || !this.ephemeralProgram) {
      await this.authenticate();
    }
    return {
      connection: this.ephemeralConnection!,
      program: this.ephemeralProgram!,
    };
  }

  /**
   * Deposit tokens into the private vault.
   */
  async deposit(
    amount: number,
    mint: string | PublicKey,
    decimals = DEFAULT_DECIMALS,
  ): Promise<PaymentResult> {
    const mintPk = typeof mint === "string" ? new PublicKey(mint) : mint;
    return depositTokens(this.program, this.connection, this.wallet, mintPk, amount, decimals);
  }

  /**
   * Send a private payment.
   */
  async pay(options: TransferOptions): Promise<PaymentResult> {
    const ephemeral = await this.ensureEphemeral();
    const recipientPk =
      typeof options.recipient === "string" ? new PublicKey(options.recipient) : options.recipient;
    const mintPk = typeof options.mint === "string" ? new PublicKey(options.mint) : options.mint;

    return payPrivately({
      program: this.program,
      ephemeralProgram: ephemeral.program,
      connection: this.connection,
      ephemeralConnection: ephemeral.connection,
      wallet: this.wallet,
      recipient: recipientPk,
      mint: mintPk,
      amount: options.amount,
      decimals: options.decimals ?? DEFAULT_DECIMALS,
      validatorPubkey: this.validatorPubkey,
    });
  }

  /**
   * Withdraw tokens from the private vault back to your wallet.
   */
  async withdraw(
    amount: number,
    mint: string | PublicKey,
    decimals = DEFAULT_DECIMALS,
  ): Promise<PaymentResult> {
    const ephemeral = await this.ensureEphemeral();
    const mintPk = typeof mint === "string" ? new PublicKey(mint) : mint;

    return withdrawTokens(
      this.program,
      ephemeral.program,
      this.connection,
      ephemeral.connection,
      this.wallet,
      mintPk,
      amount,
      decimals,
    );
  }

  /**
   * Get balance info for a deposit (mainnet + ephemeral).
   */
  async balance(
    mint: string | PublicKey,
    user?: string | PublicKey,
    decimals = DEFAULT_DECIMALS,
  ): Promise<BalanceInfo> {
    const mintPk = typeof mint === "string" ? new PublicKey(mint) : mint;
    const userPk = user
      ? typeof user === "string"
        ? new PublicKey(user)
        : user
      : this.wallet.publicKey;

    const depositPda = derivePda(this.programId, userPk, mintPk);

    return getBalance(
      this.connection,
      this.ephemeralConnection,
      this.program,
      depositPda,
      decimals,
    );
  }

  /**
   * Get the deposit PDA for a user + mint.
   */
  getDepositPda(user: string | PublicKey, mint: string | PublicKey): PublicKey {
    const userPk = typeof user === "string" ? new PublicKey(user) : user;
    const mintPk = typeof mint === "string" ? new PublicKey(mint) : mint;
    return derivePda(this.programId, userPk, mintPk);
  }

  /**
   * Get the vault PDA for a mint.
   */
  getVaultPda(mint: string | PublicKey): PublicKey {
    const mintPk = typeof mint === "string" ? new PublicKey(mint) : mint;
    return deriveVaultPda(this.programId, mintPk);
  }
}
