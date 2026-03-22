import { useMemo } from "react";
import { NATIVE_MINT } from "@solana/spl-token";
import { TokenListEntry } from "@/lib/types";

export function useTokens() {
  const selectedToken: TokenListEntry = useMemo(
    () => ({ mint: NATIVE_MINT.toBase58(), creator: "" }),
    [],
  );

  return { tokenList: [selectedToken], selectedToken, setTokens: () => {}, setToken: () => {} };
}
