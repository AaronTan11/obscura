"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  NATIVE_MINT,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
  createSyncNativeInstruction,
  createCloseAccountInstruction,
  TOKEN_PROGRAM_ID,
  AccountLayout,
} from "@solana/spl-token";
import { LAMPORTS_PER_SOL, SystemProgram, Transaction } from "@solana/web3.js";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { H3 } from "@/components/ui/typography";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2Icon, Wallet, ArrowDownUp } from "lucide-react";
import { toast } from "sonner";
import { useSubscription } from "@/hooks/use-subscription";
import { WSOL_DECIMALS } from "@/lib/constants";

export default function Tokens(_props?: { deposit?: boolean }) {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();
  const [solBalance, setSolBalance] = useState(0);
  const [wsolBalance, setWsolBalance] = useState(0);
  const [amount, setAmount] = useState(0);
  const [isWrapping, setIsWrapping] = useState(false);
  const [isUnwrapping, setIsUnwrapping] = useState(false);

  const wsolAta = wallet
    ? getAssociatedTokenAddressSync(NATIVE_MINT, wallet.publicKey, true, TOKEN_PROGRAM_ID)
    : undefined;

  // Fetch SOL balance
  useEffect(() => {
    if (!wallet?.publicKey || !connection) return;
    const fetchBalance = async () => {
      const bal = await connection.getBalance(wallet.publicKey);
      setSolBalance(bal / LAMPORTS_PER_SOL);
    };
    fetchBalance();
    const sub = connection.onAccountChange(wallet.publicKey, (account) => {
      setSolBalance(account.lamports / LAMPORTS_PER_SOL);
    });
    return () => {
      connection.removeAccountChangeListener(sub);
    };
  }, [wallet?.publicKey, connection]);

  // Watch wSOL ATA balance
  const handleWsolChange = useCallback((account: any) => {
    try {
      const decoded = AccountLayout.decode(account.data);
      setWsolBalance(Number(decoded.amount) / Math.pow(10, WSOL_DECIMALS));
    } catch {
      setWsolBalance(0);
    }
  }, []);
  useSubscription(connection, wsolAta, handleWsolChange);

  // Fetch initial wSOL balance
  useEffect(() => {
    if (!wsolAta || !connection) return;
    connection.getAccountInfo(wsolAta).then((info) => {
      if (info) {
        const decoded = AccountLayout.decode(info.data);
        setWsolBalance(Number(decoded.amount) / Math.pow(10, WSOL_DECIMALS));
      }
    });
  }, [wsolAta, connection]);

  const handleWrap = useCallback(async () => {
    if (!wallet || !connection || amount <= 0) return;
    setIsWrapping(true);
    try {
      const ata = getAssociatedTokenAddressSync(
        NATIVE_MINT,
        wallet.publicKey,
        true,
        TOKEN_PROGRAM_ID,
      );
      const tx = new Transaction();
      tx.add(
        createAssociatedTokenAccountIdempotentInstruction(
          wallet.publicKey,
          ata,
          wallet.publicKey,
          NATIVE_MINT,
        ),
      );
      tx.add(
        SystemProgram.transfer({
          fromPubkey: wallet.publicKey,
          toPubkey: ata,
          lamports: Math.round(amount * LAMPORTS_PER_SOL),
        }),
      );
      tx.add(createSyncNativeInstruction(ata));

      tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
      tx.feePayer = wallet.publicKey;
      const signed = await wallet.signTransaction(tx);
      const sig = await connection.sendRawTransaction(signed.serialize());
      await connection.confirmTransaction(sig);
      toast.success(`Wrapped ${amount} SOL`);
    } catch (error) {
      toast.error(`Wrap failed: ${(error as Error).message}`);
    } finally {
      setIsWrapping(false);
    }
  }, [wallet, connection, amount]);

  const handleUnwrap = useCallback(async () => {
    if (!wallet || !connection || !wsolAta) return;
    setIsUnwrapping(true);
    try {
      const tx = new Transaction();
      tx.add(createCloseAccountInstruction(wsolAta, wallet.publicKey, wallet.publicKey));

      tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
      tx.feePayer = wallet.publicKey;
      const signed = await wallet.signTransaction(tx);
      const sig = await connection.sendRawTransaction(signed.serialize());
      await connection.confirmTransaction(sig);
      toast.success("Unwrapped wSOL back to SOL");
    } catch (error) {
      toast.error(`Unwrap failed: ${(error as Error).message}`);
    } finally {
      setIsUnwrapping(false);
    }
  }, [wallet, connection, wsolAta]);

  if (!wallet) return null;

  return (
    <Card className="overflow-hidden bg-white/80 dark:bg-card/80 backdrop-blur-sm border-border/50 shadow-xl">
      <CardHeader className="p-4 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/20 dark:to-orange-950/20 border-b border-border/50">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-amber-600/10 rounded-lg">
            <Wallet className="w-6 h-6 text-amber-600" />
          </div>
          <H3 className="!border-none !pb-0 text-foreground">SOL Balance</H3>
        </div>
      </CardHeader>
      <CardContent className="p-6 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div className="p-3 bg-muted/50 rounded-lg">
            <p className="text-xs text-muted-foreground">Native SOL</p>
            <p className="text-lg font-bold">{solBalance.toFixed(4)} SOL</p>
          </div>
          <div className="p-3 bg-muted/50 rounded-lg">
            <p className="text-xs text-muted-foreground">Wrapped SOL</p>
            <p className="text-lg font-bold">{wsolBalance.toFixed(4)} wSOL</p>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="wrapAmount" className="text-sm font-medium">
            Amount to Wrap
          </Label>
          <div className="flex gap-2">
            <Input
              id="wrapAmount"
              type="number"
              placeholder="0.1"
              value={amount || ""}
              onChange={(e) => setAmount(Number(e.target.value))}
              step="0.01"
              min="0"
              className="flex-1"
            />
            <Button
              onClick={handleWrap}
              disabled={isWrapping || amount <= 0 || amount > solBalance}
              className="bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white"
            >
              {isWrapping ? (
                <Loader2Icon className="animate-spin w-4 h-4" />
              ) : (
                <>
                  <ArrowDownUp className="w-4 h-4 mr-1" />
                  Wrap
                </>
              )}
            </Button>
          </div>
        </div>

        {wsolBalance > 0 && (
          <Button
            variant="outline"
            onClick={handleUnwrap}
            disabled={isUnwrapping}
            className="w-full"
          >
            {isUnwrapping ? (
              <Loader2Icon className="animate-spin w-4 h-4 mr-2" />
            ) : (
              <ArrowDownUp className="w-4 h-4 mr-2" />
            )}
            Unwrap All wSOL ({wsolBalance.toFixed(4)} SOL)
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
