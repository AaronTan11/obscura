import { PublicKey } from "@solana/web3.js";
export {
  DELEGATION_PROGRAM_ID,
  PERMISSION_PROGRAM_ID,
} from "@magicblock-labs/ephemeral-rollups-sdk";

export const PAYMENTS_PROGRAM = new PublicKey("EnhkomtzKms55jXi3ijn9XsMKYpMT4BJjmbuDQmPo3YS");

export const DEPOSIT_PDA_SEED = "deposit";
export const VAULT_PDA_SEED = "vault";

export const DEFAULT_VALIDATOR = new PublicKey("FnE6VJT5QNZdedZPnCoLsARgBwoE6DeJNjBs2H1gySXA");

export const DEFAULT_TEE_URL = "https://tee.magicblock.app";
export const DEFAULT_RPC_URL = "https://rpc.magicblock.app/devnet";

export const DEFAULT_DECIMALS = 6;
