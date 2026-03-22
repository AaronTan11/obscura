import { Connection } from "@solana/web3.js";

export function createSolanaConnection(rpcUrl: string): Connection {
  return new Connection(rpcUrl, "confirmed");
}

export function createEphemeralConnection(teeUrl: string, authToken: string): Connection {
  return new Connection(`${teeUrl}?token=${authToken}`, "confirmed");
}
