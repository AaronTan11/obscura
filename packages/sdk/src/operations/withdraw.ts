import { BN, Program } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  DELEGATION_PROGRAM_ID,
  GetCommitmentSignature,
} from "@magicblock-labs/ephemeral-rollups-sdk";
import { SessionTokenManager } from "@magicblock-labs/gum-sdk";
import type { PrivatePayments } from "../idl/private_payments";
import type { AnchorWallet, DepositAccount, PaymentResult } from "../types";
import { PAYMENTS_PROGRAM } from "../constants";
import { getDepositPda, getVaultPda } from "../program";

export async function withdrawTokens(
  program: Program<PrivatePayments>,
  ephemeralProgram: Program<PrivatePayments>,
  connection: Connection,
  ephemeralConnection: Connection,
  wallet: AnchorWallet,
  mint: PublicKey,
  amount: number,
  decimals: number,
): Promise<PaymentResult> {
  const signatures: string[] = [];
  const user = wallet.publicKey;
  const depositPda = getDepositPda(program.programId, user, mint);
  const vaultPda = getVaultPda(program.programId, mint);
  const tokenAmount = new BN(Math.round(amount * Math.pow(10, decimals)));

  // Check delegation status
  const depositAccount = await connection.getAccountInfo(depositPda);
  const isDelegated = depositAccount?.owner.equals(new PublicKey(DELEGATION_PROGRAM_ID));

  // Verify sufficient balance
  if (isDelegated) {
    const ephAccount = await ephemeralConnection.getAccountInfo(depositPda);
    if (ephAccount) {
      const decoded = program.coder.accounts.decode("deposit", ephAccount.data) as DepositAccount;
      if (new BN(decoded.amount.toString()).lt(tokenAmount)) {
        throw new Error("Insufficient balance to withdraw");
      }
    }
  } else if (depositAccount) {
    const decoded = program.coder.accounts.decode("deposit", depositAccount.data) as DepositAccount;
    if (new BN(decoded.amount.toString()).lt(tokenAmount)) {
      throw new Error("Insufficient balance to withdraw");
    }
  } else {
    throw new Error("No deposit account found");
  }

  // Build withdraw instruction
  const withdrawIx = await program.methods
    .modifyBalance({ amount: tokenAmount, increase: false })
    .accountsPartial({
      payer: user,
      user,
      vault: vaultPda,
      deposit: depositPda,
      userTokenAccount: getAssociatedTokenAddressSync(mint, user, true, TOKEN_PROGRAM_ID),
      vaultTokenAccount: getAssociatedTokenAddressSync(mint, vaultPda, true, TOKEN_PROGRAM_ID),
      tokenMint: mint,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
  const withdrawTx = new Transaction().add(withdrawIx);

  if (isDelegated) {
    // Path B: need to undelegate first (4 txs)
    const sessionKp = Keypair.generate();
    const sessionManager = new SessionTokenManager(wallet, connection);
    const sessionToken = PublicKey.findProgramAddressSync(
      [
        Buffer.from("session_token"),
        PAYMENTS_PROGRAM.toBuffer(),
        sessionKp.publicKey.toBuffer(),
        user.toBuffer(),
      ],
      sessionManager.program.programId,
    )[0];

    const createSessionTx = await sessionManager.program.methods
      .createSession(true, null, null)
      .accountsPartial({
        sessionToken,
        sessionSigner: sessionKp.publicKey,
        authority: user,
        targetProgram: PAYMENTS_PROGRAM,
      })
      .transaction();

    const revokeSessionTx = await sessionManager.program.methods
      .revokeSession()
      .accountsPartial({ sessionToken, authority: user })
      .transaction();

    const undelegateIx = await ephemeralProgram.methods
      .undelegate()
      .accountsPartial({
        sessionToken,
        payer: sessionKp.publicKey,
        user,
        deposit: depositPda,
      })
      .instruction();
    const undelegateTx = new Transaction().add(undelegateIx);

    // Set blockhashes and fee payers
    const blockhash = (await connection.getLatestBlockhash()).blockhash;
    const ephemeralBlockhash = (await ephemeralConnection.getLatestBlockhash()).blockhash;

    createSessionTx.recentBlockhash = blockhash;
    createSessionTx.feePayer = user;
    createSessionTx.partialSign(sessionKp);

    undelegateTx.recentBlockhash = ephemeralBlockhash;
    undelegateTx.feePayer = sessionKp.publicKey;
    undelegateTx.sign(sessionKp);

    withdrawTx.recentBlockhash = blockhash;
    withdrawTx.feePayer = user;

    revokeSessionTx.recentBlockhash = blockhash;
    revokeSessionTx.feePayer = user;

    // Wallet batch-signs all mainnet txs
    const [signedCreate, signedWithdraw, signedRevoke] = await wallet.signAllTransactions([
      createSessionTx,
      withdrawTx,
      revokeSessionTx,
    ]);

    // Send sequentially
    let sig = await connection.sendRawTransaction(signedCreate.serialize());
    await connection.confirmTransaction(sig);
    signatures.push(sig);

    sig = await ephemeralConnection.sendRawTransaction(undelegateTx.serialize());
    await ephemeralConnection.confirmTransaction(sig);
    // Wait for commitment — retry since ER may take time to make tx available
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        await GetCommitmentSignature(sig, ephemeralConnection);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
    signatures.push(sig);

    sig = await connection.sendRawTransaction(signedWithdraw.serialize(), {
      skipPreflight: true,
    });
    await connection.confirmTransaction(sig);
    signatures.push(sig);

    sig = await connection.sendRawTransaction(signedRevoke.serialize());
    await connection.confirmTransaction(sig);
    signatures.push(sig);
  } else {
    // Path A: simple withdraw (1 tx)
    const blockhash = (await connection.getLatestBlockhash()).blockhash;
    withdrawTx.recentBlockhash = blockhash;
    withdrawTx.feePayer = user;

    const [signedTx] = await wallet.signAllTransactions([withdrawTx]);
    const sig = await connection.sendRawTransaction(signedTx.serialize(), {
      skipPreflight: true,
    });
    await connection.confirmTransaction(sig);
    signatures.push(sig);
  }

  return { signatures, status: "settled" };
}
