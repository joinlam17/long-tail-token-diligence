// Long Tail Token Diligence — frontend (no dependencies, no API key here).
// All data comes from our own server, which proxies CoinGecko + Solana RPC.
const $ = (s) => document.querySelector(s);
const form = $('#search-form');
const input = $('#q');
const statusEl = $('#status');
const resolveEl = $('#resolve');
const memoEl = $('#memo');

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function fmtUsd(v, digits = 2) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (abs >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
  if (abs >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
  if (abs >= 1) return '$' + v.toFixed(digits);
  return '$' + v.toPrecision(3);
}
function fmtPrice(v) {
  if (v === null || v === undefined) return '—';
  if (v >= 1) return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 4 });
  if (v >= 0.01) return '$' + v.toFixed(4);
  // Tiny prices: full decimals, never exponent notation.
  return '$' + v.toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
}
function fmtSupply(v) {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  if (Number.isNaN(n)) return '—';
  if (n >= 1e15) return (n / 1e15).toFixed(2) + 'Q';
  if (n >= 1e12) return (n / 1e12).toFixed(2) + 'T';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  return n.toLocaleString('en-US');
}
function fmtPct(v, digits = 2) {
  if (v === null || v === undefined) return '—';
  const s = (v >= 0 ? '+' : '') + v.toFixed(digits) + '%';
  return s;
}
function pctClass(v) { return v === null || v === undefined ? '' : (v >= 0 ? 'up' : 'down'); }
function shortAddr(a) { return a ? a.slice(0, 4) + '…' + a.slice(-4) : '—'; }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function setStatus(msg, kind = '') {
  statusEl.textContent = msg;
  statusEl.className = 'status ' + kind;
}

async function loadMemo(address) {
  setStatus('Fetching live data from CoinGecko…');
  memoEl.hidden = true;
  const r = await fetch('/api/diligence?address=' + encodeURIComponent(address));
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || ('Request failed: ' + r.status));
  render(data);
  setStatus('');
}

function drawChart(points) {
  const canvas = $('#chart');
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = 180;
  canvas.width = w * dpr; canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  if (!points || points.length < 2) {
    ctx.fillStyle = '#8b93a7'; ctx.font = '14px system-ui';
    ctx.fillText('No chart data available for this token.', 12, 30);
    return;
  }
  const vals = points.map((p) => p.v);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const x = (i) => (i / (points.length - 1)) * (w - 8) + 4;
  const y = (v) => h - 12 - ((v - min) / span) * (h - 32);
  const up = vals[vals.length - 1] >= vals[0];
  ctx.strokeStyle = up ? '#22c55e' : '#ef4444';
  ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(x(i), y(p.v)) : ctx.lineTo(x(i), y(p.v))));
  ctx.stroke();
  ctx.fillStyle = '#8b93a7'; ctx.font = '12px system-ui';
  ctx.fillText(fmtPrice(max), 8, 16);
  ctx.fillText(fmtPrice(min), 8, h - 4);
}

function riskBadge(level) {
  return `<span class="badge ${level}">${level.toUpperCase()}</span>`;
}

function render(d) {
  memoEl.hidden = false;
  const srcLink = (url, label) => url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${label}</a>` : '—';

  // Overview
  $('#overview').innerHTML = `
    <div class="ov">
      ${d.image ? `<img class="coin-img" src="${esc(d.image)}" alt="" onerror="this.style.display='none'">` : ''}
      <div>
        <h2>${esc(d.name)} <span class="muted">${esc(d.symbol.toUpperCase())}</span></h2>
        <div class="price-line">
          <span class="price">${fmtPrice(d.price.usd)}</span>
          <span class="${pctClass(d.price.change24hPct)}">${fmtPct(d.price.change24hPct)} 24h</span>
          <span class="${pctClass(d.price.change7dPct)}">${fmtPct(d.price.change7dPct)} 7d</span>
          <span class="${pctClass(d.price.change30dPct)}">${fmtPct(d.price.change30dPct)} 30d</span>
        </div>
        <p class="muted small">Mint <code>${esc(d.address)}</code>
          · <a href="${esc(d.sources.solscan)}" target="_blank" rel="noopener">Solscan</a>
          · <a href="${esc(d.sources.token)}" target="_blank" rel="noopener">GeckoTerminal</a>
          ${d.sources.coin ? `· <a href="${esc(d.sources.coin)}" target="_blank" rel="noopener">CoinGecko</a>` : ''}
        </p>
        ${d.description ? `<p class="desc">${esc(d.description)}</p>` : ''}
      </div>
    </div>`;

  // Verdict
  const v = d.verdict;
  $('#verdict').innerHTML = `
    <h2>Verdict <span class="src">computed from the live data below — not an opinion</span></h2>
    <p class="verdict-line"><strong>${v.high} high</strong> · ${v.medium} medium · ${v.low} low flags</p>
    <ul class="risks">${d.risks.map((r) => `<li>${riskBadge(r.level)} <strong>${esc(r.title)}</strong> — ${esc(r.detail)}</li>`).join('')}</ul>`;

  // Chart
  $('#chart-src').href = d.sources.coin || d.sources.token;
  window.__lastChart = d.chart?.points || null;
  $('#chart-note').textContent = d.chart
    ? (d.chart.source === 'coingecko' ? '7-day price from CoinGecko market chart.' : '7-day price from the top pool daily OHLCV (token is not listed on CoinGecko).')
    : 'No price history available.';
  drawChart(d.chart?.points);

  // Market
  const m = d.market;
  $('#market').innerHTML = `
    <h2>Market <span class="src">${srcLink(d.sources.coin || d.sources.token, 'CoinGecko')}</span></h2>
    <div class="grid">
      <div><label>Market cap</label><b>${fmtUsd(m.marketCapUsd)}</b></div>
      <div><label>Fully diluted valuation</label><b>${fmtUsd(m.fdvUsd)}</b></div>
      <div><label>24h volume (on-chain)</label><b>${fmtUsd(m.volume24hUsd)}</b></div>
      <div><label>Market cap rank</label><b>${m.marketCapRank ? '#' + m.marketCapRank : 'Unlisted'}</b></div>
      <div><label>Total supply</label><b>${fmtSupply(m.totalSupply)}</b></div>
      <div><label>All-time high</label><b>${m.athUsd ? fmtPrice(m.athUsd) + ' (' + fmtPct(m.athChangePct) + ')' : '—'}</b></div>
    </div>`;

  // Liquidity
  const l = d.liquidity;
  $('#liquidity').innerHTML = `
    <h2>Liquidity &amp; pools <span class="src">${srcLink(d.sources.token, 'GeckoTerminal')}</span></h2>
    <div class="grid">
      <div><label>Total liquidity (top ${l.poolCount} pools)</label><b>${fmtUsd(l.totalLiquidityUsd)}</b></div>
      <div><label>24h volume (top pools)</label><b>${fmtUsd(l.totalPoolVolume24hUsd)}</b></div>
    </div>
    <table>
      <thead><tr><th>Pool</th><th>DEX</th><th>Liquidity</th><th>24h volume</th><th>24h chg</th><th>24h txns</th><th>Created</th></tr></thead>
      <tbody>${l.pools.map((p) => `<tr>
        <td><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a></td>
        <td>${esc(p.dex || '—')}</td>
        <td>${fmtUsd(p.reserveUsd)}</td>
        <td>${fmtUsd(p.volume24hUsd)}</td>
        <td class="${pctClass(p.change24hPct)}">${fmtPct(p.change24hPct)}</td>
        <td>${p.txns24h ? (p.txns24h.buys + p.txns24h.sells).toLocaleString('en-US') : '—'}</td>
        <td>${p.createdAt ? new Date(p.createdAt).toLocaleDateString('en-US') : '—'}</td>
      </tr>`).join('')}</tbody>
    </table>`;

  // Holders
  const h = d.holders;
  const dist = h.distribution;
  const trendTxt = h.trend
    ? `Holder count ${h.trend.from.toLocaleString('en-US')} → ${h.trend.to.toLocaleString('en-US')} over 7 days (${fmtPct(h.trend.changePct)}).`
    : 'No 7-day holder history available.';
  $('#holders').innerHTML = `
    <h2>Holders <span class="src">${srcLink(d.sources.token, 'CoinGecko')}</span></h2>
    <div class="grid">
      <div><label>Total holders</label><b>${h.count ? h.count.toLocaleString('en-US') : '—'}</b></div>
      <div><label>Top 10 share</label><b>${dist ? dist.top10.toFixed(1) + '%' : '—'}</b></div>
    </div>
    ${dist ? `<div class="distbar" title="Top 10 / 11–20 / 21–40 / rest">
      <span style="width:${dist.top10}%" class="seg a"></span><span style="width:${dist.next10}%" class="seg b"></span><span style="width:${dist.next20}%" class="seg c"></span><span style="width:${dist.rest}%" class="seg d"></span>
    </div>
    <p class="muted small">Top 10: ${dist.top10.toFixed(1)}% · 11–20: ${dist.next10.toFixed(1)}% · 21–40: ${dist.next20.toFixed(1)}% · rest: ${dist.rest.toFixed(1)}%</p>` : ''}
    <p class="muted small">${esc(trendTxt)}</p>
    <table>
      <thead><tr><th>#</th><th>Holder</th><th>Share</th><th>Value</th></tr></thead>
      <tbody>${h.top10.map((x) => `<tr>
        <td>${x.rank}</td>
        <td><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(shortAddr(x.address))}</a>${x.label ? ` <span class="muted">${esc(x.label)}</span>` : ''}</td>
        <td>${x.percentage.toFixed(2)}%</td>
        <td>${fmtUsd(x.valueUsd)}</td>
      </tr>`).join('') || '<tr><td colspan="4">No top-holder data.</td></tr>'}</tbody>
    </table>`;

  // Security
  const s = d.security;
  const rpc = s.rpcCrossCheck || {};
  const authRow = (label, val) => {
    if (val === 'yes') return `<span class="bad">YES — live</span>`;
    if (val === 'no') return `<span class="good">No — renounced / disabled</span>`;
    return `<span class="warn">Unknown</span>`;
  };
  $('#security').innerHTML = `
    <h2>Security <span class="src">${srcLink(d.sources.token, 'CoinGecko')}</span></h2>
    <div class="grid">
      <div><label>Mint authority</label><b>${authRow('mint', s.mintAuthority)}</b></div>
      <div><label>Freeze authority</label><b>${authRow('freeze', s.freezeAuthority)}</b></div>
      <div><label>Honeypot</label><b>${s.isHoneypot === 'yes' ? '<span class="bad">YES</span>' : s.isHoneypot === 'no' ? '<span class="good">No</span>' : '<span class="warn">Unknown</span>'}</b></div>
      <div><label>Developer holding</label><b>${s.developerHoldingPct === null ? '—' : s.developerHoldingPct + '%'}</b></div>
      <div><label>CoinGecko GT Score</label><b>${s.gtScore === null ? '—' : s.gtScore.toFixed(1) + ' / 100'}</b></div>
      <div><label>GT verified</label><b>${s.gtVerified === null ? '—' : s.gtVerified ? 'Yes' : 'No'}</b></div>
    </div>
    <p class="muted small">On-chain cross-check (Solana RPC, mint account): ${
      rpc.verified
        ? `mint authority ${rpc.mintAuthorityLive ? '<span class="bad">live</span>' : '<span class="good">not set</span>'}, freeze authority ${rpc.freezeAuthorityLive ? '<span class="bad">live</span>' : '<span class="good">not set</span>'} — matches the CoinGecko data.`
        : 'unavailable (' + esc(rpc.reason || 'no data') + ') — showing CoinGecko data only.'
    }</p>`;

  // Comparables
  const c = d.comparables;
  $('#comparables').innerHTML = `
    <h2>Same-category comparables <span class="src">${srcLink(d.sources.coin, 'CoinGecko')}</span></h2>
    ${c ? `<p class="muted small">Category: ${esc(c.categoryName)} — top coins by market cap.</p>
    <table>
      <thead><tr><th>Token</th><th>Price</th><th>Market cap</th><th>24h</th><th>7d</th><th>30d</th></tr></thead>
      <tbody>${c.rows.map((r) => `<tr>
        <td><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)} (${esc(r.symbol.toUpperCase())})</a></td>
        <td>${fmtPrice(r.priceUsd)}</td>
        <td>${fmtUsd(r.marketCapUsd)}</td>
        <td class="${pctClass(r.change24hPct)}">${fmtPct(r.change24hPct)}</td>
        <td class="${pctClass(r.change7dPct)}">${fmtPct(r.change7dPct)}</td>
        <td class="${pctClass(r.change30dPct)}">${fmtPct(r.change30dPct)}</td>
      </tr>`).join('')}</tbody>
    </table>` : '<p class="muted">No category data for this token, so no comparables can be shown.</p>'}`;

  $('#meta').textContent = 'Fetched ' + new Date(d.fetchedAt).toLocaleString('en-US') +
    (d.warnings.length ? ' · Notes: ' + d.warnings.join('; ') : '');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = input.value.trim();
  if (!q) return;
  resolveEl.innerHTML = '';
  try {
    if (BASE58.test(q)) {
      await loadMemo(q);
    } else {
      setStatus('Looking up “' + q + '”…');
      const r = await fetch('/api/resolve?q=' + encodeURIComponent(q));
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Lookup failed');
      const withAddr = data.results.filter((x) => x.solanaAddress);
      if (!withAddr.length) {
        setStatus('No Solana token found for “' + q + '”. Try a mint address.', 'err');
        return;
      }
      if (withAddr.length === 1) {
        await loadMemo(withAddr[0].solanaAddress);
      } else {
        setStatus('');
        resolveEl.innerHTML = '<p>Multiple matches — pick one:</p>' + withAddr.map((x) =>
          `<button class="cand" data-addr="${esc(x.solanaAddress)}">${esc(x.name)} (${esc(x.symbol)})${x.marketCapRank ? ' · rank #' + x.marketCapRank : ''}</button>`).join('');
        resolveEl.querySelectorAll('.cand').forEach((b) => b.addEventListener('click', async () => {
          resolveEl.innerHTML = '';
          await loadMemo(b.dataset.addr).catch((err) => setStatus(err.message, 'err'));
        }));
      }
    }
  } catch (err) {
    setStatus(err.message, 'err');
  }
});

document.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', async () => {
  input.value = b.dataset.addr;
  resolveEl.innerHTML = '';
  try { await loadMemo(b.dataset.addr); } catch (err) { setStatus(err.message, 'err'); }
}));

// Deep link: /?address=<mint> or /?q=<ticker> loads the memo on arrival.
window.addEventListener('DOMContentLoaded', async () => {
  const params = new URLSearchParams(location.search);
  const addr = (params.get('address') || '').trim();
  const q = (params.get('q') || '').trim();
  if (addr && BASE58.test(addr)) {
    input.value = addr;
    try { await loadMemo(addr); } catch (err) { setStatus(err.message, 'err'); }
  } else if (q) {
    input.value = q;
    form.dispatchEvent(new Event('submit'));
  }
});

window.addEventListener('resize', () => {
  const canvas = $('#chart');
  if (!memoEl.hidden && canvas) drawChart(window.__lastChart);
});
