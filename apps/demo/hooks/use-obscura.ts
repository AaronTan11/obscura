import { useCallback, useEffect, useMemo, useState } from "react";
import { useAnchorWallet, useWallet } from "@solana/wallet-adapter-react";
import { Obscura } from "@obscura/pay";
import type { PaymentResult, TransferOptions } from "@obscura/pay";
import { PublicKey } from "@solana/web3.js";
import { toast } from "sonner";

export function useObscura() {
  const wallet = useAnchorWallet();
  const { signMessage } = useWallet();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  const client = useMemo(() => {
    if (!wallet || !signMessage) return null;
    return new Obscura({ wallet, signMessage });
  }, [wallet, signMessage]);

  // Reset auth state when wallet changes
  useEffect(() => {
    setIsAuthenticated(false);
  }, [wallet?.publicKey?.toBase58()]);

  const authenticate = useCallback(async () => {
    if (!client) return;
    setIsAuthenticating(true);
    try {
      await client.authenticate();
      setIsAuthenticated(true);
      toast.success("Authenticated with TEE");
    } catch (error) {
      console.error("Auth failed:", error);
      toast.error("Authentication failed");
    } finally {
      setIsAuthenticating(false);
    }
  }, [client]);

  const pay = useCallback(
    async (options: TransferOptions): Promise<PaymentResult | undefined> => {
      if (!client) return;
      try {
        const result = await client.pay(options);
        toast.success("Payment sent privately");
        return result;
      } catch (error) {
        console.error("Pay failed:", error);
        toast.error(`Payment failed: ${(error as Error).message}`);
        throw error;
      }
    },
    [client],
  );

  const deposit = useCallback(
    async (
      amount: number,
      mint: string | PublicKey,
      decimals?: number,
    ): Promise<PaymentResult | undefined> => {
      if (!client) return;
      try {
        const result = await client.deposit(amount, mint, decimals);
        toast.success("Deposited to vault");
        return result;
      } catch (error) {
        console.error("Deposit failed:", error);
        toast.error(`Deposit failed: ${(error as Error).message}`);
        throw error;
      }
    },
    [client],
  );

  const withdraw = useCallback(
    async (
      amount: number,
      mint: string | PublicKey,
      decimals?: number,
    ): Promise<PaymentResult | undefined> => {
      if (!client) return;
      try {
        const result = await client.withdraw(amount, mint, decimals);
        toast.success("Withdrawn from vault");
        return result;
      } catch (error) {
        console.error("Withdraw failed:", error);
        toast.error(`Withdraw failed: ${(error as Error).message}`);
        throw error;
      }
    },
    [client],
  );

  return {
    client,
    isAuthenticated,
    isAuthenticating,
    authenticate,
    pay,
    deposit,
    withdraw,
  };
}
