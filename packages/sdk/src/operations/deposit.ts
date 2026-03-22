import { BN, Program } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PERMISSION_PROGRAM_ID } from "../constants";
import { permissionPdaFromAccount, groupPdaFromId } from "../program";
import type { PrivatePayments } from "../idl/private_payments";
import type { AnchorWallet, PaymentResult } from "../types";
import { getDepositPda, getVaultPda } from "../program";

export async function depositTokens(
  program: Program<PrivatePayments>,
  connection: Connection,
  wallet: AnchorWallet,
  mint: PublicKey,
  amount: number,
  decimals: number,
): Promise<PaymentResult> {
  const signatures: string[] = [];
  const programId = program.programId;
  const user = wallet.publicKey;
  const depositPda = getDepositPda(programId, user, mint);
  const vaultPda = getVaultPda(programId, mint);
  const tokenAmount = new BN(Math.round(amount * Math.pow(10, decimals)));

  const tx = new Transaction();

  // Check if deposit account exists
  const depositAccount = await connection.getAccountInfo(depositPda);

  if (!depositAccount) {
    // Initialize deposit + create permission
    const initIx = await program.methods
      .initializeDeposit()
      .accountsPartial({
        payer: user,
        user,
        deposit: depositPda,
        tokenMint: mint,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
    tx.add(initIx);

    const id = Keypair.generate().publicKey;
    const permission = permissionPdaFromAccount(depositPda);
    const group = groupPdaFromId(id);

    const permissionIx = await program.methods
      .createPermission(id)
      .accounts({
        payer: user,
        user,
        deposit: depositPda,
        permission,
        group,
        permissionProgram: new PublicKey(PERMISSION_PROGRAM_ID),
        systemProgram: SystemProgram.programId,
      } as any)
      .instruction();
    tx.add(permissionIx);
  }

  // Deposit tokens
  const depositIx = await program.methods
    .modifyBalance({ amount: tokenAmount, increase: true })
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
  tx.add(depositIx);

  // Sign and send
  const blockhash = (await connection.getLatestBlockhash()).blockhash;
  tx.recentBlockhash = blockhash;
  tx.feePayer = user;

  const [signedTx] = await wallet.signAllTransactions([tx]);
  const sig = await connection.sendRawTransaction(signedTx.serialize());
  await connection.confirmTransaction(sig);
  signatures.push(sig);

  return { signatures, status: "settled" };
}
