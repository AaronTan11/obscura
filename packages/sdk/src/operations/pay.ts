import { BN, Program } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  DELEGATION_PROGRAM_ID,
  GetCommitmentSignature,
} from "@magicblock-labs/ephemeral-rollups-sdk";
import { PERMISSION_PROGRAM_ID } from "../constants";
import { permissionPdaFromAccount, groupPdaFromId } from "../program";
import { SessionTokenManager } from "@magicblock-labs/gum-sdk";
import type { PrivatePayments } from "../idl/private_payments";
import type { AnchorWallet, DepositAccount, PaymentResult } from "../types";
import { PAYMENTS_PROGRAM } from "../constants";
import { getDepositPda, getVaultPda } from "../program";

interface PayContext {
  program: Program<PrivatePayments>;
  ephemeralProgram: Program<PrivatePayments>;
  connection: Connection;
  ephemeralConnection: Connection;
  wallet: AnchorWallet;
  recipient: PublicKey;
  mint: PublicKey;
  amount: number;
  decimals: number;
  validatorPubkey: PublicKey;
}

interface ActionItem {
  name: string;
  tx: Transaction | undefined;
  blockhash: string;
  connection: Connection;
  isEphemeral: boolean;
  callback?: (signature: string) => Promise<void>;
}

export async function payPrivately(ctx: PayContext): Promise<PaymentResult> {
  const {
    program,
    ephemeralProgram,
    connection,
    ephemeralConnection,
    wallet,
    recipient,
    mint,
    amount,
    decimals,
    validatorPubkey,
  } = ctx;

  const programId = program.programId;
  const user = wallet.publicKey;
  const tokenAmount = new BN(Math.round(amount * Math.pow(10, decimals)));

  // Derive PDAs
  const senderDepositPda = getDepositPda(programId, user, mint);
  const recipientDepositPda = getDepositPda(programId, recipient, mint);
  const vaultPda = getVaultPda(programId, mint);

  // Query current state
  const senderAccount = await connection.getAccountInfo(senderDepositPda);
  const ephemeralSenderAccount = await ephemeralConnection.getAccountInfo(senderDepositPda);
  const recipientAccount = await connection.getAccountInfo(recipientDepositPda);

  const senderIsDelegated =
    senderAccount?.owner.equals(new PublicKey(DELEGATION_PROGRAM_ID)) ?? false;
  const recipientIsDelegated =
    recipientAccount?.owner.equals(new PublicKey(DELEGATION_PROGRAM_ID)) ?? false;

  // Decode existing balances
  let mainnetBalance = new BN(0);
  let ephemeralBalance = new BN(0);

  if (senderAccount) {
    const decoded = program.coder.accounts.decode("deposit", senderAccount.data) as DepositAccount;
    mainnetBalance = new BN(decoded.amount.toString());
  }
  if (ephemeralSenderAccount) {
    const decoded = program.coder.accounts.decode(
      "deposit",
      ephemeralSenderAccount.data,
    ) as DepositAccount;
    ephemeralBalance = new BN(decoded.amount.toString());
  }

  // Calculate how much more to deposit
  let amountToDeposit = senderIsDelegated
    ? tokenAmount.sub(ephemeralBalance)
    : tokenAmount.sub(mainnetBalance);

  // Create session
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

  // Build conditional transactions

  // 1. Recipient init (if no account exists)
  let recipientInitTx: Transaction | undefined;
  if (!recipientAccount) {
    recipientInitTx = new Transaction();
    const initIx = await program.methods
      .initializeDeposit()
      .accountsPartial({
        payer: user,
        user: recipient,
        deposit: recipientDepositPda,
        tokenMint: mint,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
    recipientInitTx.add(initIx);

    const id = Keypair.generate().publicKey;
    const permission = permissionPdaFromAccount(recipientDepositPda);
    const group = groupPdaFromId(id);

    const permIx = await program.methods
      .createPermission(id)
      .accounts({
        payer: user,
        user: recipient,
        deposit: recipientDepositPda,
        permission,
        group,
        permissionProgram: new PublicKey(PERMISSION_PROGRAM_ID),
        systemProgram: SystemProgram.programId,
      } as any)
      .instruction();
    recipientInitTx.add(permIx);
  }

  // 2. Preliminary undelegate (if sender delegated and needs more funds)
  let preliminaryTx: Transaction | undefined;
  if (senderIsDelegated && amountToDeposit.gt(new BN(0))) {
    const undelegateIx = await program.methods
      .undelegate()
      .accountsPartial({
        sessionToken,
        payer: sessionKp.publicKey,
        user,
        deposit: senderDepositPda,
      })
      .instruction();
    preliminaryTx = new Transaction().add(undelegateIx);
  }

  // 3. Mainnet tx (deposit + delegate)
  let mainnetTx: Transaction | undefined;

  if (!senderAccount) {
    // Sender has no deposit account — init it
    mainnetTx = new Transaction();
    const initIx = await program.methods
      .initializeDeposit()
      .accountsPartial({
        payer: user,
        user,
        deposit: senderDepositPda,
        tokenMint: mint,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
    mainnetTx.add(initIx);

    const id = Keypair.generate().publicKey;
    const permission = permissionPdaFromAccount(senderDepositPda);
    const group = groupPdaFromId(id);
    const permIx = await program.methods
      .createPermission(id)
      .accountsPartial({
        payer: user,
        user,
        deposit: senderDepositPda,
        permission,
        group,
        permissionProgram: new PublicKey(PERMISSION_PROGRAM_ID),
        systemProgram: SystemProgram.programId,
      } as any)
      .instruction();
    mainnetTx.add(permIx);
  }

  if (amountToDeposit.gt(new BN(0))) {
    const depositIx = await program.methods
      .modifyBalance({ amount: amountToDeposit, increase: true })
      .accountsPartial({
        payer: user,
        user,
        vault: vaultPda,
        deposit: senderDepositPda,
        userTokenAccount: getAssociatedTokenAddressSync(mint, user, true, TOKEN_PROGRAM_ID),
        vaultTokenAccount: getAssociatedTokenAddressSync(mint, vaultPda, true, TOKEN_PROGRAM_ID),
        tokenMint: mint,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
    mainnetTx = mainnetTx || new Transaction();
    mainnetTx.add(depositIx);
  }

  // Delegate sender if not delegated or just undelegated
  if (!senderIsDelegated || preliminaryTx) {
    const delegateIx = await program.methods
      .delegate(user, mint)
      .accountsPartial({
        payer: user,
        validator: validatorPubkey,
        deposit: senderDepositPda,
      })
      .instruction();
    mainnetTx = mainnetTx || new Transaction();
    mainnetTx.add(delegateIx);
  }

  // Delegate recipient if not delegated
  if (!recipientIsDelegated) {
    const delegateIx = await program.methods
      .delegate(recipient, mint)
      .accountsPartial({
        payer: user,
        validator: validatorPubkey,
        deposit: recipientDepositPda,
      })
      .instruction();
    mainnetTx = mainnetTx || new Transaction();
    mainnetTx.add(delegateIx);
  }

  // 4. Ephemeral transfer (always)
  const ephemeralTx = await ephemeralProgram.methods
    .transferDeposit(tokenAmount)
    .accountsPartial({
      sessionToken,
      payer: sessionKp.publicKey,
      user,
      sourceDeposit: senderDepositPda,
      destinationDeposit: recipientDepositPda,
      tokenMint: mint,
    })
    .signers([sessionKp])
    .transaction();

  // Get blockhashes
  const blockhash = (await connection.getLatestBlockhash()).blockhash;
  const ephemeralBlockhash = (await ephemeralConnection.getLatestBlockhash()).blockhash;

  // Build action pipeline
  const actions: ActionItem[] = [
    {
      name: "createSession",
      tx: createSessionTx,
      blockhash,
      connection,
      isEphemeral: false,
    },
    {
      name: "recipientInit",
      tx: recipientInitTx,
      blockhash,
      connection,
      isEphemeral: false,
      callback: async () => {
        await new Promise((r) => setTimeout(r, 3000));
      },
    },
    {
      name: "preliminary",
      tx: preliminaryTx,
      blockhash: ephemeralBlockhash,
      connection: ephemeralConnection,
      isEphemeral: true,
      callback: async (signature: string) => {
        for (let attempt = 0; attempt < 10; attempt++) {
          try {
            await GetCommitmentSignature(signature, ephemeralConnection);
            break;
          } catch {
            await new Promise((r) => setTimeout(r, 1000));
          }
        }
        await new Promise((r) => setTimeout(r, 1000));
      },
    },
    {
      name: "mainnet",
      tx: mainnetTx,
      blockhash,
      connection,
      isEphemeral: false,
    },
    {
      name: "ephemeralTransfer",
      tx: ephemeralTx,
      blockhash: ephemeralBlockhash,
      connection: ephemeralConnection,
      isEphemeral: true,
      callback: async (signature: string) => {
        await ephemeralConnection.confirmTransaction(signature);
      },
    },
    {
      name: "revokeSession",
      tx: revokeSessionTx,
      blockhash,
      connection,
      isEphemeral: false,
    },
  ].filter((a) => a.tx !== undefined);

  // Set blockhashes and fee payers
  for (const action of actions) {
    action.tx!.recentBlockhash = action.blockhash;
    action.tx!.feePayer = action.isEphemeral ? sessionKp.publicKey : user;
  }

  // Sign ephemeral txs + createSession with sessionKp
  for (const action of actions) {
    if (action.isEphemeral || action.name === "createSession") {
      action.tx!.partialSign(sessionKp);
    }
  }

  // Wallet batch-signs all non-ephemeral txs
  const mainnetActions = actions.filter((a) => !a.isEphemeral);
  const mainnetTxs = mainnetActions.map((a) => a.tx!);
  const signedMainnetTxs = await wallet.signAllTransactions(mainnetTxs);

  // Fully sign ephemeral-only txs with sessionKp
  for (const action of actions) {
    if (action.isEphemeral) {
      action.tx!.sign(sessionKp);
    } else {
      const idx = mainnetActions.findIndex((a) => a.name === action.name);
      action.tx = signedMainnetTxs[idx];
    }
  }

  // Send sequentially
  const signatures: string[] = [];
  for (const action of actions) {
    const sig = await action.connection.sendRawTransaction(action.tx!.serialize());
    await action.connection.confirmTransaction(sig);
    if (action.callback) {
      await action.callback(sig);
    }
    signatures.push(sig);
  }

  return { signatures, status: "settled" };
}
