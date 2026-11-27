// 24/7 Autonomous Cloud Worker: Scans top boosted DexScreener tokens with GoPlus + DEX Liquidity Forensics
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = join(__dirname, '..', 'docs', 'live_radar.json');

const EVM_CHAIN_IDS = { ethereum: '1', bsc: '56', base: '8453', arbitrum: '42161' };

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'SafePulse-Radar/1.0' } });
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.json();
}

async function auditBoostedItem(item) {
  const { chainId, tokenAddress } = item;
  const pairData = await getJson(`https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`).catch(() => ({ pairs: [] }));
  const pairs = (pairData.pairs || []).sort((a, b) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0));
  const pair = pairs[0];
  if (!pair) return null;

  let risk = 10;
  const tags = [];
  const liqUsd = Number(pair.liquidity?.usd || 0);
  const fdvUsd = Number(pair.fdv || 0);
  const vol24h = Number(pair.volume?.h24 || 0);

  if (chainId === 'solana') {
    const gp = await getJson(`https://api.gopluslabs.io/api/v1/solana/token_security?contract_addresses=${tokenAddress}`).catch(() => null);
    const sec = gp?.result?.[tokenAddress];
    if (sec) {
      if (sec.mintable?.status === '1') { risk += 35; tags.push({ label: 'Mintable Active', bad: true }); }
      else { tags.push({ label: 'Mint Renounced', bad: false }); }

      if (sec.freezable?.status === '1') { risk += 25; tags.push({ label: 'Freeze Active', bad: true }); }
      else { tags.push({ label: 'No Freeze', bad: false }); }

      if (sec.metadata_mutable?.status === '1') { risk += 12; tags.push({ label: 'Mutable Meta', bad: true }); }

      const top10Pct = (sec.holders || []).slice(0, 10).reduce((s, h) => s + Number(h.percent || 0) * 100, 0);
      if (top10Pct > 50) { risk += 20; tags.push({ label: `Top10: ${top10Pct.toFixed(0)}%`, bad: true }); }
      else if (top10Pct > 0) { tags.push({ label: `Top10: ${top10Pct.toFixed(0)}%`, bad: false }); }
    }
    // Live RPC top-holder concentration check when GoPlus holder index lags on fresh launches
    if (!tags.some(t => t.label.startsWith('Top10:'))) {
      try {
        const [supRes, lgRes] = await Promise.all([
          fetch('https://solana-rpc.publicnode.com', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTokenSupply', params: [tokenAddress] }) }).then(r => r.json()),
          fetch('https://solana-rpc.publicnode.com', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'getTokenLargestAccounts', params: [tokenAddress] }) }).then(r => r.json()),
        ]);
        const tot = Number(supRes?.result?.value?.uiAmount || 0);
        const t10 = (lgRes?.result?.value || []).slice(0, 10).reduce((s, x) => s + Number(x.uiAmount || 0), 0);
        if (tot > 0) {
          const pct = (t10 / tot) * 100;
          if (pct > 55) { risk += 22; tags.push({ label: `Top10: ${pct.toFixed(0)}%`, bad: true }); }
          else { tags.push({ label: `Top10: ${pct.toFixed(0)}%`, bad: false }); }
        }
      } catch {}
    }
  } else if (EVM_CHAIN_IDS[chainId]) {
    const gp = await getJson(`https://api.gopluslabs.io/api/v1/token_security/${EVM_CHAIN_IDS[chainId]}?contract_addresses=${tokenAddress}`).catch(() => null);
    const sec = gp?.result?.[tokenAddress.toLowerCase()];
    if (sec) {
      if (sec.is_honeypot === '1') { risk += 60; tags.push({ label: 'HONEYPOT', bad: true }); }
      const sellTax = Number(sec.sell_tax || 0) * 100;
      if (sellTax > 5) { risk += 25; tags.push({ label: `Sell Tax ${sellTax.toFixed(1)}%`, bad: true }); }
      else { tags.push({ label: '0-Low Tax', bad: false }); }

      if (sec.is_proxy === '1') { risk += 18; tags.push({ label: 'Upgradeable Proxy', bad: true }); }
      if (sec.owner_address && sec.owner_address !== '0x0000000000000000000000000000000000000000') {
        risk += 12;
        tags.push({ label: 'Unrenounced Owner', bad: true });
      } else {
        tags.push({ label: 'Renounced', bad: false });
      }
    }
  } else {
    return null;
  }

  if (liqUsd < 5000) {
    risk += 32;
    tags.push({ label: `Drained LP ($${Math.round(liqUsd)})`, bad: true });
  } else if (liqUsd < 15000) {
    risk += 18;
    tags.push({ label: 'Thin LP <$15K', bad: true });
  } else if (fdvUsd > 0 && liqUsd / fdvUsd < 0.02) {
    risk += 12;
    tags.push({ label: 'Low LP/FDV', bad: true });
  }

  if (liqUsd > 0 && vol24h / liqUsd > 40) {
    risk += 20;
    tags.push({ label: `Wash/Dump Vol (${Math.round(vol24h / liqUsd)}x LP)`, bad: true });
  }

  risk = Math.min(99, Math.max(6, risk));
  return {
    chain: chainId,
    address: tokenAddress,
    name: pair.baseToken?.name || 'Unknown',
    symbol: pair.baseToken?.symbol || 'TOKEN',
    priceUsd: pair.priceUsd || null,
    liquidityUsd: Math.round(liqUsd),
    fdvUsd: Math.round(fdvUsd),
    vol24h: Math.round(vol24h),
    risk,
    tags,
    dexUrl: pair.url,
  };
}

async function main() {
  const boosts = await getJson('https://api.dexscreener.com/token-boosts/top/v1');
  const seen = new Set();
  const unique = [];
  for (const b of boosts || []) {
    const key = `${b.chainId}:${b.tokenAddress}`;
    if (!seen.has(key) && (b.chainId === 'solana' || EVM_CHAIN_IDS[b.chainId])) {
      seen.add(key);
      unique.push(b);
    }
    if (unique.length >= 18) break;
  }

  const results = [];
  for (const item of unique) {
    try {
      const r = await auditBoostedItem(item);
      if (r) results.push(r);
    } catch {}
  }

  results.sort((a, b) => b.risk - a.risk);
  const payload = {
    updatedAt: new Date().toISOString(),
    scannedCount: results.length,
    highRiskCount: results.filter(x => x.risk >= 50).length,
    items: results,
  };
  writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2));
  console.log(`Wrote ${results.length} live audited tokens (${payload.highRiskCount} high-risk) to ${OUT_PATH}`);
}

main();
