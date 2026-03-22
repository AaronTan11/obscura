export { Obscura } from "./client";

export type {
  ObscuraConfig,
  PaymentResult,
  BalanceInfo,
  TransferOptions,
  DepositOptions,
  WithdrawOptions,
  AnchorWallet,
  DepositAccount,
} from "./types";

export {
  PAYMENTS_PROGRAM,
  DEPOSIT_PDA_SEED,
  VAULT_PDA_SEED,
  DEFAULT_VALIDATOR,
  DEFAULT_TEE_URL,
  DEFAULT_RPC_URL,
  DEFAULT_DECIMALS,
  DELEGATION_PROGRAM_ID,
  PERMISSION_PROGRAM_ID,
} from "./constants";

export { getDepositPda, getVaultPda } from "./program";
