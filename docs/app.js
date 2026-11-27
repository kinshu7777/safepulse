// SafePulse AI — Live Multi-Chain RPC Risk Engine + On-Chain USDC Pro Checkout Verifier
const TREASURY_BASE = '0x0A96Fe63357c83640445Fd1Ee9d210B334b94052';
const TREASURY_SOL = 'A7q9H6iSbLHQv9w6QVNsGfjAg5VaBTCgKKMPLojap5oG';
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const SOL_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const PRO_PRICE_USDC_MICRO = 4_990_000n; // $4.99 USDC (6 decimals)
const FREE_DAILY_LIMIT = 3;

const EVM_RPCS = {
  base: 'https://base-rpc.publicnode.com',
  ethereum: 'https://ethereum-rpc.publicnode.com',
  bsc: 'https://bsc-rpc.publicnode.com',
  arbitrum: 'https://arbitrum-one-rpc.publicnode.com',
};
const SOL_RPC = 'https://solana-rpc.publicnode.com';

const EIP1967_IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const EIP1967_ADMIN_SLOT = '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103';

let lastAuditResult = null;

function todayKey() {
  return 'safepulse_scans_' + new Date().toISOString().slice(0, 10);
}
function isProUnlocked() {
  return true; // 100% Free Unlimited Scans & Full Forensics for maximum viral retention
}
function getSwapUrl(chain, address) {
  if (chain === 'solana') {
    return `https://jup.ag/swap/USDC-${encodeURIComponent(address)}`;
  }
  const chainNums = { ethereum: 1, bsc: 56, base: 8453, arbitrum: 42161 };
  const cid = chainNums[chain] || 8453;
  return `https://app.odos.xyz/?chainId=${cid}&inputCurrency=USDC&outputCurrency=${encodeURIComponent(address)}`;
}
function getUsedScans() {
  return Number(localStorage.getItem(todayKey()) || '0');
}
function incrementScans() {
  localStorage.setItem(todayKey(), String(getUsedScans() + 1));
  updateQuotaUI();
}

function updateQuotaUI() {
  const badge = document.getElementById('scanQuotaBadge');
  if (badge) {
    badge.textContent = '⚡ 100% Free Unlimited Scans';
    badge.classList.add('is-pro');
  }
}

async function rpcCall(url, method, params = []) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || 'RPC error');
  return j.result;
}

function fmtUsd(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  const v = Number(n);
  if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
  return '$' + v.toFixed(2);
}

function shortAddr(a) {
  if (!a || a.length < 12) return a || '—';
  return a.slice(0, 6) + '...' + a.slice(-4);
}

async function fetchDexPair(address) {
  try {
    const r = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(address)}`);
    const j = await r.json();
    const pairs = Array.isArray(j?.pairs) ? j.pairs : [];
    pairs.sort((a, b) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0));
    return pairs[0] || null;
  } catch {
    return null;
  }
}

async function auditSolanaToken(mint, pair) {
  const [accInfo, largest] = await Promise.all([
    rpcCall(SOL_RPC, 'getAccountInfo', [mint, { encoding: 'jsonParsed' }]),
    rpcCall(SOL_RPC, 'getTokenLargestAccounts', [mint]).catch(() => ({ value: [] })),
  ]);

  if (!accInfo?.value) throw new Error('Solana account not found on mainnet.');
  const ownerProg = accInfo.value.owner;
  const parsed = accInfo.value.data?.parsed?.info;
  if (!parsed || typeof parsed.decimals !== 'number') {
    throw new Error('Address is not an SPL / Token-2022 token mint.');
  }

  const isToken2022 = ownerProg === 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
  const decimals = parsed.decimals;
  const totalUi = Number(parsed.supply) / 10 ** decimals;
  const mintAuth = parsed.mintAuthority;
  const freezeAuth = parsed.freezeAuthority;
  const extensions = Array.isArray(parsed.extensions) ? parsed.extensions : [];

  const holders = (largest?.value || []).slice(0, 10).map(h => {
    const amt = Number(h.uiAmount ?? Number(h.amount) / 10 ** decimals);
    const pct = totalUi > 0 ? (amt / totalUi) * 100 : 0;
    return { address: h.address, amount: amt, pct };
  });
  const top1Pct = holders[0]?.pct || 0;
  const top10Pct = holders.reduce((s, h) => s + h.pct, 0);

  let risk = 10;
  const flags = [];

  if (mintAuth) {
    risk += 35;
    flags.push({ level: 'bad', icon: '🚨', text: `Mint Authority ACTIVE (${shortAddr(mintAuth)}) — creator can mint unlimited new supply.` });
  } else {
    flags.push({ level: 'good', icon: '✅', text: 'Mint Authority renounced (fixed max supply on-chain).' });
  }

  if (freezeAuth) {
    risk += 25;
    flags.push({ level: 'bad', icon: '🚨', text: `Freeze Authority ACTIVE (${shortAddr(freezeAuth)}) — creator can freeze holder wallets.` });
  } else {
    flags.push({ level: 'good', icon: '✅', text: 'Freeze Authority renounced (wallets cannot be frozen).' });
  }

  const dangerousExt = extensions.filter(e => ['permanentDelegate', 'transferFeeConfig', 'transferHook', 'defaultAccountState'].includes(e.extension));
  if (dangerousExt.length > 0) {
    risk += 25;
    flags.push({ level: 'bad', icon: '⚠️', text: `Token-2022 High-Risk Extensions present: ${dangerousExt.map(e => e.extension).join(', ')}.` });
  } else if (isToken2022) {
    flags.push({ level: 'warn', icon: 'ℹ️', text: 'Token-2022 program detected with no transfer-hook or permanent-delegate trap.' });
  }

  if (holders.length > 0) {
    if (top10Pct > 65) {
      risk += 20;
      flags.push({ level: 'bad', icon: '🐋', text: `Extreme whale/insider concentration: Top 10 token accounts hold ${top10Pct.toFixed(1)}% of total supply.` });
    } else if (top10Pct > 35) {
      risk += 10;
      flags.push({ level: 'warn', icon: '🐋', text: `Moderate holder concentration: Top 10 token accounts hold ${top10Pct.toFixed(1)}% of supply (Top #1: ${top1Pct.toFixed(1)}%).` });
    } else {
      flags.push({ level: 'good', icon: '✅', text: `Healthy distribution: Top 10 accounts hold ${top10Pct.toFixed(1)}% of supply.` });
    }
  }

  const liqUsd = Number(pair?.liquidity?.usd || 0);
  const fdvUsd = Number(pair?.fdv || 0);
  if (!pair || liqUsd < 5000) {
    risk += 20;
    flags.push({ level: 'bad', icon: '💧', text: `Critically thin DEX liquidity (${fmtUsd(liqUsd)}) — high slippage / rug risk.` });
  } else if (fdvUsd > 0 && liqUsd / fdvUsd < 0.015) {
    risk += 10;
    flags.push({ level: 'warn', icon: '💧', text: `Thin liquidity-to-FDV ratio (${((liqUsd / fdvUsd) * 100).toFixed(2)}% — ${fmtUsd(liqUsd)} LP vs ${fmtUsd(fdvUsd)} FDV).` });
  } else {
    flags.push({ level: 'good', icon: '💧', text: `Verified DEX pool liquidity: ${fmtUsd(liqUsd)} on ${pair.dexId}.` });
  }

  risk = Math.min(99, Math.max(4, risk));
  return {
    chain: 'solana',
    address: mint,
    name: pair?.baseToken?.name || 'Solana SPL Token',
    symbol: pair?.baseToken?.symbol || 'SPL',
    priceUsd: pair?.priceUsd ? '$' + Number(pair.priceUsd).toPrecision(4) : '—',
    liquidityUsd: liqUsd,
    fdvUsd,
    vol24h: Number(pair?.volume?.h24 || 0),
    dexUrl: pair?.url || `https://solscan.io/token/${mint}`,
    risk,
    flags,
    holders,
    forensicsMeta: {
      program: isToken2022 ? 'Token-2022' : 'SPL Token Program',
      mintAuthority: mintAuth || 'Renounced (null)',
      freezeAuthority: freezeAuth || 'Renounced (null)',
      top10Pct: top10Pct.toFixed(2) + '%',
    },
  };
}

async function auditEvmContract(address, chain, pair) {
  const rpc = EVM_RPCS[chain] || EVM_RPCS.base;
  const [code, implSlot, adminSlot, ownerHex, pausedHex, honeypotData] = await Promise.all([
    rpcCall(rpc, 'eth_getCode', [address, 'latest']),
    rpcCall(rpc, 'eth_getStorageAt', [address, EIP1967_IMPL_SLOT, 'latest']).catch(() => '0x0'),
    rpcCall(rpc, 'eth_getStorageAt', [address, EIP1967_ADMIN_SLOT, 'latest']).catch(() => '0x0'),
    rpcCall(rpc, 'eth_call', [{ to: address, data: '0x8da5cb5b' }, 'latest']).catch(() => null),
    rpcCall(rpc, 'eth_call', [{ to: address, data: '0x5c975abb' }, 'latest']).catch(() => null),
    fetch(`https://api.honeypot.is/v2/IsHoneypot?address=${address}`).then(r => (r.ok ? r.json() : null)).catch(() => null),
  ]);

  if (!code || code === '0x') throw new Error(`No smart contract bytecode found at ${address} on ${chain.toUpperCase()}.`);

  const byteSize = (code.length - 2) / 2;
  const implAddr = implSlot && implSlot.length === 66 && !/^0x0+$/.test(implSlot) ? '0x' + implSlot.slice(26) : null;
  const adminAddr = adminSlot && adminSlot.length === 66 && !/^0x0+$/.test(adminSlot) ? '0x' + adminSlot.slice(26) : null;
  const ownerAddr = ownerHex && ownerHex.length === 66 && !/^0x0+$/.test(ownerHex) ? '0x' + ownerHex.slice(26) : null;
  const isPaused = pausedHex && pausedHex.length === 66 && BigInt(pausedHex) === 1n;

  const lcCode = code.toLowerCase();
  const hasBlacklistSel = lcCode.includes('f9f92be4') || lcCode.includes('44337ea1') || lcCode.includes('fe575a87'); // blacklist / isBlacklisted selectors
  const hasMintSel = lcCode.includes('40c10f19'); // mint(address,uint256)

  let risk = 10;
  const flags = [];

  if (honeypotData?.honeypotResult?.isHoneypot) {
    risk += 60;
    flags.push({ level: 'bad', icon: '🚨', text: `HONEYPOT CONFIRMED: Sell simulation failed (${honeypotData.honeypotResult.honeypotReason || 'transfer blocked'}).` });
  } else if (honeypotData?.simulationSuccess) {
    const buyTax = Number(honeypotData?.simulationResult?.buyTax || 0);
    const sellTax = Number(honeypotData?.simulationResult?.sellTax || 0);
    if (sellTax > 10 || buyTax > 10) {
      risk += 35;
      flags.push({ level: 'bad', icon: '🚨', text: `Predatory swap tax detected: Buy ${buyTax.toFixed(1)}% / Sell ${sellTax.toFixed(1)}%.` });
    } else {
      flags.push({ level: 'good', icon: '✅', text: `Live swap simulation passed (Buy tax: ${buyTax.toFixed(1)}%, Sell tax: ${sellTax.toFixed(1)}%).` });
    }
  }

  if (implAddr) {
    risk += 18;
    flags.push({ level: 'warn', icon: '⚙️', text: `EIP-1967 Upgradeable Proxy -> implementation ${shortAddr(implAddr)} (logic can be upgraded by admin ${shortAddr(adminAddr || ownerAddr)}).` });
  } else {
    flags.push({ level: 'good', icon: '✅', text: `Immutable non-EIP1967 contract (${byteSize.toLocaleString()} bytes deployed).` });
  }

  if (ownerAddr) {
    risk += 12;
    flags.push({ level: 'warn', icon: '🔑', text: `Contract ownership NOT renounced — owner() is ${shortAddr(ownerAddr)}.` });
  } else {
    flags.push({ level: 'good', icon: '✅', text: 'No active owner() or ownership renounced to 0x0.' });
  }

  if (isPaused) {
    risk += 35;
    flags.push({ level: 'bad', icon: '🛑', text: 'Contract paused() == true right now — transfers halted.' });
  }

  if (hasBlacklistSel) {
    risk += 12;
    flags.push({ level: 'warn', icon: '⚠️', text: 'Bytecode contains blacklist / address-restriction function selectors.' });
  }
  if (hasMintSel && (ownerAddr || implAddr)) {
    risk += 12;
    flags.push({ level: 'warn', icon: '⚠️', text: 'Bytecode exposes mint(address,uint256) alongside active admin/owner.' });
  }

  const liqUsd = Number(pair?.liquidity?.usd || honeypotData?.pair?.liquidity || 0);
  const fdvUsd = Number(pair?.fdv || 0);
  if (liqUsd > 0) {
    flags.push({ level: liqUsd < 10000 ? 'warn' : 'good', icon: '💧', text: `Active DEX Liquidity: ${fmtUsd(liqUsd)} (${pair?.dexId || chain.toUpperCase()}).` });
  }

  risk = Math.min(99, Math.max(5, risk));
  return {
    chain,
    address,
    name: pair?.baseToken?.name || honeypotData?.token?.name || 'EVM Smart Contract',
    symbol: pair?.baseToken?.symbol || honeypotData?.token?.symbol || 'ERC20',
    priceUsd: pair?.priceUsd ? '$' + Number(pair.priceUsd).toPrecision(4) : '—',
    liquidityUsd: liqUsd,
    fdvUsd,
    vol24h: Number(pair?.volume?.h24 || 0),
    dexUrl: pair?.url || `https://dexscreener.com/${chain}/${address}`,
    risk,
    flags,
    holders: [],
    forensicsMeta: {
      bytecodeBytes: `${byteSize.toLocaleString()} bytes`,
      eip1967Implementation: implAddr || 'None (Immutable)',
      eip1967Admin: adminAddr || 'None',
      owner: ownerAddr || 'Renounced / None',
      blacklistSelectors: hasBlacklistSel ? 'Detected in bytecode' : 'None found',
    },
  };
}

function renderAudit(res) {
  lastAuditResult = res;
  const sec = document.getElementById('resultSection');
  sec.classList.remove('hidden');

  document.getElementById('resChainBadge').textContent = res.chain.toUpperCase();
  document.getElementById('resTokenTitle').textContent = `${res.name} (${res.symbol})`;
  document.getElementById('resAddressLine').textContent = res.address;

  const vBadge = document.getElementById('resVerdictBadge');
  const circle = document.getElementById('resScoreCircle');
  document.getElementById('resScoreNum').textContent = String(res.risk);

  vBadge.className = 'verdict-badge';
  if (res.risk >= 55) {
    vBadge.textContent = '🚨 HIGH RISK / TRAP';
    vBadge.classList.add('verdict-high');
    circle.style.borderColor = '#ef4444';
  } else if (res.risk >= 28) {
    vBadge.textContent = '⚠️ MODERATE CAUTION';
    vBadge.classList.add('verdict-med');
    circle.style.borderColor = '#f59e0b';
  } else {
    vBadge.textContent = '✅ CLEAN / LOW RISK';
    vBadge.classList.add('verdict-low');
    circle.style.borderColor = '#10b981';
  }

  document.getElementById('resMetricsGrid').innerHTML = [
    ['Spot Price', res.priceUsd],
    ['DEX Liquidity', fmtUsd(res.liquidityUsd)],
    ['FDV', fmtUsd(res.fdvUsd)],
    ['24h Volume', fmtUsd(res.vol24h)],
  ].map(([k, v]) => `<div class="metric-box"><label>${k}</label><strong>${v}</strong></div>`).join('');

  document.getElementById('resFlagsList').innerHTML = res.flags
    .map(f => `<li class="flag-item"><span>${f.icon}</span><span>${f.text}</span></li>`)
    .join('');

  const fBox = document.getElementById('forensicsContent');
  if (!isProUnlocked()) {
    fBox.innerHTML = `
      <div class="locked-blur-box">
        <p>🔒 <strong>Pro Forensics Locked:</strong> Unlock exact Top-10 whale wallet addresses, EIP-1967 implementation/admin slots, unlimited daily scans, and downloadable Markdown audit dossiers.</p>
        <button class="btn btn-pro" onclick="openProModal()">⚡ Unlock Lifetime Pro ($4.99 USDC)</button>
      </div>
    `;
  } else {
    const metaRows = Object.entries(res.forensicsMeta || {})
      .map(([k, v]) => `<div class="holder-row"><span>${k}</span><span class="mono">${v}</span></div>`)
      .join('');
    const holderRows = (res.holders || []).slice(0, 6)
      .map((h, idx) => `<div class="holder-row"><span class="mono">#${idx + 1} ${shortAddr(h.address)}</span><strong>${h.pct.toFixed(2)}%</strong></div>`)
      .join('');
    fBox.innerHTML = metaRows + (holderRows ? `<h4 style="margin:12px 0 6px;font-size:0.82rem;color:#94a3b8;">Top Token Accounts</h4>${holderRows}` : '');
  }

  document.getElementById('dexLinkBtn').href = res.dexUrl;
  const swapBtn = document.getElementById('swapSafeBtn');
  if (swapBtn) {
    swapBtn.href = getSwapUrl(res.chain, res.address);
    swapBtn.textContent = res.chain === 'solana'
      ? `⚡ Swap $${res.symbol} via Jupiter ↗`
      : `⚡ Swap $${res.symbol} via Odos Router ↗`;
  }
  sec.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function runScan(rawAddr, selectedChain) {
  const errBox = document.getElementById('scanError');
  errBox.classList.add('hidden');
  const addr = (rawAddr || '').trim();
  if (!addr) return;

  if (!isProUnlocked() && getUsedScans() >= FREE_DAILY_LIMIT) {
    openProModal();
    return;
  }

  const btn = document.getElementById('scanBtn');
  btn.disabled = true;
  btn.textContent = 'Auditing RPC...';

  try {
    const pair = await fetchDexPair(addr);
    let chain = selectedChain;
    if (chain === 'auto') {
      if (!addr.startsWith('0x')) {
        chain = 'solana';
      } else if (pair?.chainId && EVM_RPCS[pair.chainId]) {
        chain = pair.chainId;
      } else {
        chain = 'base';
      }
    }

    const res = chain === 'solana'
      ? await auditSolanaToken(addr, pair)
      : await auditEvmContract(addr, chain, pair);

    if (!isProUnlocked()) incrementScans();
    renderAudit(res);
  } catch (err) {
    errBox.textContent = 'Audit failed: ' + (err.message || String(err));
    errBox.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Run Live Audit →';
  }
}

// ---------- ON-CHAIN USDC PAYMENT VERIFIER (BASE + SOLANA) ----------
async function verifyBaseUsdcTx(txHash) {
  const receipt = await rpcCall(EVM_RPCS.base, 'eth_getTransactionReceipt', [txHash]);
  if (!receipt || receipt.status !== '0x1') throw new Error('Transaction not confirmed on Base Mainnet yet.');
  const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const expectedTo = '0x' + TREASURY_BASE.slice(2).toLowerCase().padStart(64, '0');
  for (const log of receipt.logs || []) {
    if (
      log.address?.toLowerCase() === BASE_USDC.toLowerCase() &&
      log.topics?.[0]?.toLowerCase() === transferTopic &&
      log.topics?.[2]?.toLowerCase() === expectedTo
    ) {
      const val = BigInt(log.data);
      if (val >= PRO_PRICE_USDC_MICRO) return true;
    }
  }
  throw new Error('No >= 4.99 USDC transfer to SafePulse Base treasury found in that transaction.');
}

async function verifySolanaTx(sig) {
  const tx = await rpcCall(SOL_RPC, 'getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
  if (!tx || tx.meta?.err) throw new Error('Solana transaction not found or failed.');
  const postBals = tx.meta?.postTokenBalances || [];
  const preBals = tx.meta?.preTokenBalances || [];
  for (const post of postBals) {
    if (post.owner === TREASURY_SOL && post.mint === SOL_USDC_MINT) {
      const pre = preBals.find(p => p.accountIndex === post.accountIndex);
      const delta = BigInt(post.uiTokenAmount?.amount || '0') - BigInt(pre?.uiTokenAmount?.amount || '0');
      if (delta >= PRO_PRICE_USDC_MICRO) return true;
    }
  }
  const keys = (tx.transaction?.message?.accountKeys || []).map(k => (typeof k === 'string' ? k : k.pubkey));
  const idx = keys.indexOf(TREASURY_SOL);
  if (idx >= 0) {
    const lamports = BigInt(tx.meta.postBalances[idx] || 0) - BigInt(tx.meta.preBalances[idx] || 0);
    if (lamports >= 35_000_000n) return true; // >= 0.035 SOL
  }
  throw new Error('No >= 4.99 USDC (or >= 0.035 SOL) transfer to SafePulse Solana treasury found.');
}

function activatePro(txRef) {
  localStorage.setItem('safepulse_pro_tx', txRef);
  updateQuotaUI();
  if (lastAuditResult) renderAudit(lastAuditResult);
  document.getElementById('proModal').classList.add('hidden');
}

function openProModal() {
  document.getElementById('proModal').classList.remove('hidden');
}
window.openProModal = openProModal;

async function loadLiveRadar() {
  const grid = document.getElementById('radarGrid');
  try {
    const r = await fetch('./live_radar.json?t=' + Date.now());
    const data = await r.json();
    const items = data.items || [];
    document.getElementById('radarUpdatedAt').textContent = `Updated: ${new Date(data.updatedAt).toLocaleString()}`;
    const highCount = items.filter(i => i.risk >= 50).length;
    document.getElementById('radarTrapsCount').textContent = `${highCount}/${items.length} High-Risk Flagged`;

    grid.innerHTML = items.map(item => {
      const badgeCls = item.risk >= 55 ? 'verdict-high' : item.risk >= 28 ? 'verdict-med' : 'verdict-low';
      const label = item.risk >= 55 ? `🚨 ${item.risk}/100 TRAP` : item.risk >= 28 ? `⚠️ ${item.risk}/100 WARN` : `✅ ${item.risk}/100 CLEAN`;
      const tags = (item.tags || []).slice(0, 3)
        .map(t => `<span class="mini-flag ${t.bad ? 'bad' : 'good'}">${t.label}</span>`)
        .join('');
      return `
        <div class="radar-item">
          <div>
            <div class="radar-item-top">
              <div>
                <span class="chain-tag">${item.chain}</span>
                <div class="radar-sym" style="margin-top:6px;">${item.name} (${item.symbol})</div>
              </div>
              <span class="verdict-badge ${badgeCls}">${label}</span>
            </div>
            <div class="radar-flags" style="margin-top:10px;">${tags}</div>
          </div>
          <div class="radar-item-foot">
            <span>LP: ${fmtUsd(item.liquidityUsd)} · Vol: ${fmtUsd(item.vol24h)}</span>
            <div style="display:flex;gap:6px;">
              <button class="sample-chip" onclick="triggerQuickScan('${item.address}','${item.chain}')">Audit →</button>
              ${item.risk < 50 ? `<a class="sample-chip" href="${getSwapUrl(item.chain, item.address)}" target="_blank" rel="noopener" style="text-decoration:none;color:#38bdf8;">Swap ↗</a>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');
  } catch {
    grid.innerHTML = '<div class="skeleton-card">Live radar syncing first snapshot...</div>';
  }
}

window.triggerQuickScan = (addr, chain) => {
  document.getElementById('addressInput').value = addr;
  document.getElementById('chainSelect').value = EVM_RPCS[chain] || chain === 'solana' ? chain : 'auto';
  runScan(addr, document.getElementById('chainSelect').value);
};

// ---------- WIRE UI EVENTS ----------
document.addEventListener('DOMContentLoaded', () => {
  updateQuotaUI();
  loadLiveRadar();

  document.getElementById('scanBtn').addEventListener('click', () => {
    runScan(document.getElementById('addressInput').value, document.getElementById('chainSelect').value);
  });
  document.getElementById('addressInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') runScan(e.target.value, document.getElementById('chainSelect').value);
  });

  document.querySelectorAll('.sample-chip[data-addr]').forEach(btn => {
    btn.addEventListener('click', () => {
      const a = btn.getAttribute('data-addr');
      const c = btn.getAttribute('data-chain') || 'auto';
      document.getElementById('addressInput').value = a;
      document.getElementById('chainSelect').value = c;
      runScan(a, c);
    });
  });

  const openProEl = document.getElementById('openProBtn');
  if (openProEl) openProEl.addEventListener('click', openProModal);
  const closeProEl = document.getElementById('closeProBtn');
  if (closeProEl) closeProEl.addEventListener('click', () => {
    document.getElementById('proModal').classList.add('hidden');
  });

  document.querySelectorAll('.pay-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.pay-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const rail = tab.getAttribute('data-rail');
      document.getElementById('payBasePane').classList.toggle('hidden', rail !== 'base');
      document.getElementById('paySolanaPane').classList.toggle('hidden', rail !== 'solana');
    });
  });

  document.querySelectorAll('.btn-copy').forEach(b => {
    b.addEventListener('click', () => {
      navigator.clipboard.writeText(b.getAttribute('data-copy'));
      b.textContent = 'Copied!';
      setTimeout(() => { b.textContent = 'Copy'; }, 1400);
    });
  });

  document.getElementById('oneClickBasePayBtn').addEventListener('click', async () => {
    const msg = document.getElementById('verifyStatusMsg');
    if (!window.ethereum) {
      msg.style.color = '#fca5a5';
      msg.textContent = 'No browser wallet detected — copy the Base address below and paste your TxHash.';
      return;
    }
    try {
      msg.style.color = '#38bdf8';
      msg.textContent = 'Switching to Base Mainnet & preparing 4.99 USDC transfer...';
      const [from] = await window.ethereum.request({ method: 'eth_requestAccounts' });
      try {
        await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x2105' }] });
      } catch {}
      const data = '0xa9059cbb' +
        TREASURY_BASE.slice(2).toLowerCase().padStart(64, '0') +
        PRO_PRICE_USDC_MICRO.toString(16).padStart(64, '0');
      const txHash = await window.ethereum.request({
        method: 'eth_sendTransaction',
        params: [{ from, to: BASE_USDC, data }],
      });
      document.getElementById('txHashInput').value = txHash;
      msg.textContent = 'Broadcasted! Waiting 4s for Base block confirmation...';
      await new Promise(r => setTimeout(r, 4500));
      await verifyBaseUsdcTx(txHash);
      activatePro(txHash);
    } catch (e) {
      msg.style.color = '#fca5a5';
      msg.textContent = e.message || String(e);
    }
  });

  document.getElementById('verifyTxBtn').addEventListener('click', async () => {
    const msg = document.getElementById('verifyStatusMsg');
    const tx = document.getElementById('txHashInput').value.trim();
    if (!tx) return;
    msg.style.color = '#38bdf8';
    msg.textContent = 'Verifying transaction on-chain...';
    try {
      if (tx.startsWith('0x')) {
        await verifyBaseUsdcTx(tx);
      } else {
        await verifySolanaTx(tx);
      }
      msg.style.color = '#34d399';
      msg.textContent = '✅ Verified on-chain! Pro unlocked.';
      activatePro(tx);
    } catch (e) {
      msg.style.color = '#fca5a5';
      msg.textContent = e.message || String(e);
    }
  });

  document.getElementById('shareXBtn').addEventListener('click', () => {
    if (!lastAuditResult) return;
    const r = lastAuditResult;
    const topFlag = r.flags[0]?.text || '';
    const shareUrl = `https://kinshu7777.github.io/safepulse/?scan=${encodeURIComponent(r.address)}&chain=${r.chain}`;
    const text = `🛡️ SafePulse AI Live Audit: $${r.symbol} (${r.chain.toUpperCase()})\nRisk Score: ${r.risk}/100\n• ${topFlag}\n• DEX Liquidity: ${fmtUsd(r.liquidityUsd)}\n\nAudit any token in 3s 👇\n${shareUrl}`;
    window.open(`https://x.com/intent/tweet?text=${encodeURIComponent(text)}`, '_blank');
  });

  document.getElementById('downloadReportBtn').addEventListener('click', () => {
    if (!isProUnlocked()) {
      openProModal();
      return;
    }
    if (!lastAuditResult) return;
    const r = lastAuditResult;
    const md = [
      `# SafePulse AI Security Audit Dossier — ${r.name} (${r.symbol})`,
      `- **Chain:** ${r.chain.toUpperCase()}`,
      `- **Contract / Mint:** \`${r.address}\``,
      `- **Composite Risk Score:** **${r.risk}/100**`,
      `- **Price / Liquidity / FDV:** ${r.priceUsd} | ${fmtUsd(r.liquidityUsd)} | ${fmtUsd(r.fdvUsd)}`,
      `- **Generated At:** ${new Date().toISOString()}`,
      '',
      '## Security Checks',
      ...r.flags.map(f => `- ${f.icon} ${f.text}`),
      '',
      '## On-Chain Forensics',
      ...Object.entries(r.forensicsMeta || {}).map(([k, v]) => `- **${k}:** \`${v}\``),
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `safepulse-${r.symbol.toLowerCase()}-audit.md`;
    a.click();
  });

  // Auto-run scan if URL has ?scan=
  const params = new URLSearchParams(window.location.search);
  if (params.get('scan')) {
    const a = params.get('scan');
    const c = params.get('chain') || 'auto';
    document.getElementById('addressInput').value = a;
    document.getElementById('chainSelect').value = c;
    runScan(a, c);
  }
});
