import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  clean: true,
  external: [
    "@solana/web3.js",
    "@coral-xyz/anchor",
    "@solana/spl-token",
    "@magicblock-labs/ephemeral-rollups-sdk",
    "@magicblock-labs/gum-sdk",
  ],
});
