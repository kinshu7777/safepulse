# 🛡️ SafePulse AI — Autonomous Multi-Chain Token & Smart-Contract Risk Scanner + MCP

**Live App:** [https://kinshu7777.github.io/safepulse/](https://kinshu7777.github.io/safepulse/)  
**Live 30m Autonomous JSON Feed:** [https://kinshu7777.github.io/safepulse/live_radar.json](https://kinshu7777.github.io/safepulse/live_radar.json)

SafePulse AI audits any **Solana**, **Base**, **Ethereum**, **BNB Chain**, or **Arbitrum** token in under 3 seconds using direct live JSON-RPC state queries, bytecode selector inspection, honeypot swap simulation, and DEX liquidity forensics.

## Key Capabilities
- **Solana SPL & Token-2022 Forensics:** Verifies active `mintAuthority`, `freezeAuthority`, dangerous `Token-2022` extensions (`permanentDelegate`, `transferHook`, `transferFeeConfig`), and exact top-10 whale concentration.
- **EVM Smart-Contract Forensics:** Reads EIP-1967 proxy implementation (`0x3608...`) & admin (`0xb531...`) storage slots, `owner()`, `paused()`, blacklist bytecode selectors, and live buy/sell tax honeypot simulation.
- **24/7 Autonomous Threat Radar:** GitHub Actions worker audits newly boosted DexScreener tokens every 30 minutes automatically.
- **Instant On-Chain Pro Unlock ($4.99 USDC):** Verifies Base or Solana mainnet transactions directly against chain RPCs—no middleman, no account registration.

## Connect to Claude / Cursor / Antigravity via MCP

```json
{
  "mcpServers": {
    "safepulse": {
      "command": "npx",
      "args": ["-y", "github:kinshu7777/safepulse"]
    }
  }
}
```
