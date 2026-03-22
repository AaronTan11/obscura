import { AnchorProvider, Program } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import type { PrivatePayments } from "./idl/private_payments";
import PrivatePaymentsIdl from "./idl/private_payments.json";
import { DEPOSIT_PDA_SEED, VAULT_PDA_SEED, PERMISSION_PROGRAM_ID } from "./constants";
import { permissionPdaFromAccount } from "@magicblock-labs/ephemeral-rollups-sdk";
import type { AnchorWallet } from "./types";

const GROUP_SEED = Buffer.from("group:");

export function groupPdaFromId(id: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [GROUP_SEED, id.toBuffer()],
    new PublicKey(PERMISSION_PROGRAM_ID),
  )[0];
}

export { permissionPdaFromAccount };

export function createProgram(
  connection: Connection,
  wallet: AnchorWallet,
): Program<PrivatePayments> {
  const provider = new AnchorProvider(connection, wallet as any, {
    commitment: "confirmed",
  });
  return new Program<PrivatePayments>(PrivatePaymentsIdl as any, provider);
}

export function getDepositPda(programId: PublicKey, user: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(DEPOSIT_PDA_SEED), user.toBuffer(), mint.toBuffer()],
    programId,
  )[0];
}

export function getVaultPda(programId: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(VAULT_PDA_SEED), mint.toBuffer()],
    programId,
  )[0];
}
