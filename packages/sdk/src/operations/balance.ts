import { BN, Program } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import { DELEGATION_PROGRAM_ID } from "../constants";
import type { PrivatePayments } from "../idl/private_payments";
import type { BalanceInfo, DepositAccount } from "../types";

export async function getBalance(
  connection: Connection,
  ephemeralConnection: Connection | null,
  program: Program<PrivatePayments>,
  depositPda: PublicKey,
  decimals: number,
): Promise<BalanceInfo> {
  const mainnetAccount = await connection.getAccountInfo(depositPda);

  let mainnetAmount = new BN(0);
  let ephemeralAmount = new BN(0);
  let isDelegated = false;

  if (mainnetAccount) {
    const decoded = program.coder.accounts.decode("deposit", mainnetAccount.data) as DepositAccount;
    mainnetAmount = new BN(decoded.amount.toString());

    isDelegated = mainnetAccount.owner.equals(new PublicKey(DELEGATION_PROGRAM_ID));

    if (isDelegated && ephemeralConnection) {
      try {
        const ephemeralAccount = await ephemeralConnection.getAccountInfo(depositPda);
        if (ephemeralAccount) {
          const ephDecoded = program.coder.accounts.decode(
            "deposit",
            ephemeralAccount.data,
          ) as DepositAccount;
          ephemeralAmount = new BN(ephDecoded.amount.toString());
        }
      } catch {
        // Ephemeral connection may fail if not authenticated
      }
    }
  }

  const divisor = Math.pow(10, decimals);

  return {
    mainnet: mainnetAmount.toNumber() / divisor,
    ephemeral: ephemeralAmount.toNumber() / divisor,
    isDelegated,
    depositPda,
    raw: { mainnet: mainnetAmount, ephemeral: ephemeralAmount },
  };
}
