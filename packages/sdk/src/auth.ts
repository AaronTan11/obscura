import { PublicKey } from "@solana/web3.js";
import { getAuthToken, SESSION_DURATION } from "@magicblock-labs/ephemeral-rollups-sdk";

interface CachedToken {
  token: string;
  expiresAt: number;
}

type SignMessageFn = (message: Uint8Array) => Promise<Uint8Array>;

export class AuthManager {
  private cache = new Map<string, CachedToken>();
  private teeUrl: string;

  constructor(teeUrl: string) {
    this.teeUrl = teeUrl;
  }

  async authenticate(publicKey: PublicKey, signMessage: SignMessageFn): Promise<string> {
    const cached = this.getValidToken(publicKey);
    if (cached) return cached;

    const result = await getAuthToken(this.teeUrl, publicKey, signMessage);
    const token = result.token;
    const expiresAt = result.expiresAt ?? Date.now() + SESSION_DURATION;

    this.cache.set(publicKey.toBase58(), { token, expiresAt });
    return token;
  }

  getValidToken(publicKey: PublicKey): string | null {
    const entry = this.cache.get(publicKey.toBase58());
    if (entry && entry.expiresAt > Date.now()) {
      return entry.token;
    }
    return null;
  }

  isAuthenticated(publicKey: PublicKey): boolean {
    return this.getValidToken(publicKey) !== null;
  }

  clearToken(publicKey: PublicKey): void {
    this.cache.delete(publicKey.toBase58());
  }
}
