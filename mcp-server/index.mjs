#!/usr/bin/env node
// Zero-dependency MCP Server (stdio JSON-RPC 2.0) for SafePulse AI
import readline from 'node:readline';

const EVM_CHAIN_IDS = { ethereum: '1', bsc: '56', base: '8453', arbitrum: '42161' };

const TOOLS = [
  {
    name: 'scan_token_risk',
    description: 'Audit any Solana SPL mint or EVM (Base, Ethereum, BSC, Arbitrum) token contract for mint/freeze authorities, honeypots, proxy upgradeability, swap taxes, top-10 whale concentration, and DEX liquidity.',
    inputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'Solana mint or 0x contract address' },
        chain: { type: 'string', enum: ['auto', 'solana', 'base', 'ethereum', 'bsc', 'arbitrum'], default: 'auto' },
      },
      required: ['address'],
    },
  },
  {
    name: 'get_live_rug_radar',
    description: 'Fetch the latest autonomous 30-minute SafePulse threat radar of newly boosted DexScreener tokens with risk scores and flags.',
    inputSchema: {
      type: 'object',
      properties: {
        min_risk: { type: 'number', description: 'Optional minimum risk score filter (0-100)', default: 0 },
      },
    },
  },
];

async function scanToken({ address, chain = 'auto' }) {
  const addr = String(address || '').trim();
  const dexRes = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(addr)}`).then(r => r.json()).catch(() => ({ pairs: [] }));
  const pairs = (dexRes.pairs || []).sort((a, b) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0));
  const pair = pairs[0];

  const resolvedChain = chain !== 'auto'
    ? chain
    : (!addr.startsWith('0x') ? 'solana' : (pair?.chainId || 'base'));

  let risk = 10;
  const findings = [];
  if (resolvedChain === 'solana') {
    const gp = await fetch(`https://api.gopluslabs.io/api/v1/solana/token_security?contract_addresses=${addr}`).then(r => r.json()).catch(() => null);
    const sec = gp?.result?.[addr];
    if (sec) {
      if (sec.mintable?.status === '1') { risk += 35; findings.push('CRITICAL: Mint authority is ACTIVE'); }
      else findings.push('OK: Mint authority renounced');
      if (sec.freezable?.status === '1') { risk += 25; findings.push('CRITICAL: Freeze authority is ACTIVE'); }
      else findings.push('OK: Freeze authority renounced');
      const top10 = (sec.holders || []).slice(0, 10).reduce((s, h) => s + Number(h.percent || 0) * 100, 0);
      findings.push(`Top-10 holder concentration: ${top10.toFixed(2)}%`);
      if (top10 > 55) risk += 20;
    }
  } else if (EVM_CHAIN_IDS[resolvedChain]) {
    const gp = await fetch(`https://api.gopluslabs.io/api/v1/token_security/${EVM_CHAIN_IDS[resolvedChain]}?contract_addresses=${addr}`).then(r => r.json()).catch(() => null);
    const sec = gp?.result?.[addr.toLowerCase()];
    if (sec) {
      if (sec.is_honeypot === '1') { risk += 60; findings.push('CRITICAL: Honeypot detected'); }
      const sellTax = Number(sec.sell_tax || 0) * 100;
      findings.push(`Swap Taxes — Buy: ${(Number(sec.buy_tax || 0) * 100).toFixed(1)}%, Sell: ${sellTax.toFixed(1)}%`);
      if (sellTax > 5) risk += 25;
      if (sec.is_proxy === '1') { risk += 18; findings.push('WARN: Upgradeable proxy contract'); }
    }
  }

  const liqUsd = Number(pair?.liquidity?.usd || 0);
  if (liqUsd < 10000) { risk += 20; findings.push(`WARN: Low DEX liquidity ($${liqUsd.toFixed(0)})`); }
  else findings.push(`DEX Liquidity: $${Math.round(liqUsd).toLocaleString()} (${pair?.dexId})`);

  risk = Math.min(99, Math.max(5, risk));
  return {
    name: pair?.baseToken?.name || 'Unknown',
    symbol: pair?.baseToken?.symbol || 'TOKEN',
    chain: resolvedChain,
    address: addr,
    riskScore: risk,
    verdict: risk >= 55 ? 'HIGH_RISK_TRAP' : risk >= 28 ? 'MODERATE_CAUTION' : 'LOW_RISK',
    priceUsd: pair?.priceUsd || null,
    liquidityUsd: Math.round(liqUsd),
    findings,
    webReportUrl: `https://kinshu7777.github.io/safepulse/?scan=${encodeURIComponent(addr)}&chain=${resolvedChain}`,
  };
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', async line => {
  if (!line.trim()) return;
  let req;
  try { req = JSON.parse(line); } catch { return; }
  if (req.id === undefined) return; // notification

  try {
    if (req.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: req.id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'safepulse-mcp', version: '1.0.0' },
        },
      });
    } else if (req.method === 'tools/list') {
      send({ jsonrpc: '2.0', id: req.id, result: { tools: TOOLS } });
    } else if (req.method === 'tools/call') {
      const { name, arguments: args = {} } = req.params || {};
      if (name === 'scan_token_risk') {
        const res = await scanToken(args);
        send({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] } });
      } else if (name === 'get_live_rug_radar') {
        const minRisk = Number(args.min_risk || 0);
        const radar = await fetch('https://kinshu7777.github.io/safepulse/live_radar.json').then(r => r.json());
        const filtered = (radar.items || []).filter(i => i.risk >= minRisk);
        send({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: JSON.stringify({ updatedAt: radar.updatedAt, count: filtered.length, items: filtered }, null, 2) }] } });
      } else {
        send({ jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'Unknown tool: ' + name } });
      }
    } else {
      send({ jsonrpc: '2.0', id: req.id, result: {} });
    }
  } catch (err) {
    send({ jsonrpc: '2.0', id: req.id, error: { code: -32000, message: err.message || String(err) } });
  }
});
