# 🛡️ SafePulse AI — Multi-Chain Token & Smart-Contract Security MCP Server

<a href="https://glama.ai/mcp/servers/kinshu7777/safepulse">
  <img width="380" height="200" src="https://glama.ai/mcp/servers/kinshu7777/safepulse/badges/card.svg" alt="SafePulse AI MCP server" />
</a>

**Live Web Scanner (100% Free Unlimited Scans):** [https://kinshu7777.github.io/safepulse/](https://kinshu7777.github.io/safepulse/)  
**Live 30m Autonomous JSON Threat Feed:** [https://kinshu7777.github.io/safepulse/live_radar.json](https://kinshu7777.github.io/safepulse/live_radar.json)  
**Glama MCP Listing:** [https://glama.ai/mcp/servers/kinshu7777/safepulse](https://glama.ai/mcp/servers/kinshu7777/safepulse)

SafePulse AI is a zero-dependency Model Context Protocol (MCP) server and autonomous security engine that audits **Solana**, **Base**, **Ethereum**, **BNB Chain**, and **Arbitrum** tokens in under 3 seconds using live RPC state queries, bytecode selector inspection, swap-tax simulation, and DEX liquidity forensics.

## Tools Provided
- `scan_token_risk`: Audit any Solana SPL/Token-2022 mint or EVM (`0x...`) contract for active mint/freeze authorities, honeypots, EIP-1967 proxy upgradeability, swap taxes, top-10 whale concentration, and DEX liquidity depth.
- `get_live_rug_radar`: Query SafePulse's autonomous 30-minute threat radar scanning newly boosted DexScreener tokens for drained pools and wash-volume traps.

## Quick Setup (Claude Desktop / Cursor / Antigravity / Windsurf)

Requires Node.js >= 18. Zero API keys or external npm packages required:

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

## License
MIT
