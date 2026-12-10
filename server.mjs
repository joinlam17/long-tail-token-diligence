// Long Tail Token Diligence — server
// Plain Node.js (zero npm dependencies). Proxies all CoinGecko calls so the
// API key never reaches the browser. Key comes from COINGECKO_API_KEY env
// (or a local .env file, gitignored). Data: CoinGecko Pro API (Analyst plan)
// + one Solana RPC call to cross-check mint/freeze authority on-chain.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 8080);

// --- tiny .env loader (no dependency) ---
try {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
} catch { /* .env is optional */ }

const KEY = process.env.COINGECKO_API_KEY || '';
const CG = 'https://pro-api.coingecko.com/api/v3';
const RPC_URL = 'https://api.mainnet-beta.solana.com';
const CACHE_TTL_MS = 60_000;

if (!KEY) console.warn('[warn] COINGECKO_API_KEY is not set — /api/* will fail. Copy .env.example to .env and add your key.');

// --- in-memory cache (per key, 60s) ---
const cache = new Map();
function cached(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return Promise.resolve(hit.value);
  return fn().then((value) => { cache.set(key, { at: Date.now(), value }); return value; });
}

// --- CoinGecko fetch helper ---
async function cg(path, timeoutMs = 20_000) {
  const r = await fetch(CG + path, {
    headers: { 'x-cg-pro-api-key': KEY, accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) {
    const body = await r.text().catch(() => '');
    const err = new Error(`CoinGecko ${r.status} on ${path}: ${body.slice(0, 200)}`);
    err.status = r.status;
    throw err;
  }
  return r.json();
}

// --- Solana RPC: read the mint account, parse the SPL Token mint layout ---
// Layout: mintAuthorityOption u32, mintAuthority [u8;32], supply u64,
// decimals u8, isInitialized u8, freezeAuthorityOption u32, freezeAuthority [u8;32]
async function rpcMintCheck(address) {
  try {
    const r = await fetch(RPC_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [address, { encoding: 'base64' }] }),
      signal: AbortSignal.timeout(10_000),
    });
    const j = await r.json();
    const value = j?.result?.value;
    if (!value || !value.data || value.data[1] !== 'base64') return { verified: false, reason: 'mint account not found' };
    const buf = Buffer.from(value.data[0], 'base64');
    if (buf.length < 82) return { verified: false, reason: 'unexpected mint layout' };
    return {
      verified: true,
      mintAuthorityLive: buf.readUInt32LE(0) === 1,
      freezeAuthorityLive: buf.readUInt32LE(46) === 1,
      supply: buf.readBigUInt64LE(36).toString(),
      decimals: buf.readUInt8(44),
      owner: value.owner,
    };
  } catch (e) {
    return { verified: false, reason: 'Solana RPC unreachable: ' + String(e.message).slice(0, 80) };
  }
}

// --- category name -> markets category id (cached) ---
let categoryMap = null;
async function getCategoryMap() {
  if (categoryMap) return categoryMap;
  const list = await cg('/coins/categories/list');
  categoryMap = new Map(list.map((c) => [c.name.toLowerCase(), c.category_id]));
  return categoryMap;
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// --- build the diligence memo for one Solana mint address ---
async function buildMemo(address) {
  const fetchedAt = new Date().toISOString();
  const warnings = [];

  const [tokenRes, poolsRes, infoRes, topHoldersRes, holdersChartRes] = await Promise.allSettled([
    cg(`/onchain/networks/solana/tokens/${address}`),
    cg(`/onchain/networks/solana/tokens/${address}/pools`),
    cg(`/onchain/networks/solana/tokens/${address}/info`),
    cg(`/onchain/networks/solana/tokens/${address}/top_holders`),
    cg(`/onchain/networks/solana/tokens/${address}/holders_chart?days=7`),
  ]);
  const get = (res, label) => {
    if (res.status === 'fulfilled') return res.value;
    warnings.push(`${label} unavailable (${res.reason?.message?.slice(0, 100) || 'fetch failed'})`);
    return null;
  };
  const token = get(tokenRes, 'Token data');
  if (!token) throw Object.assign(new Error('Token not found on CoinGecko for this address'), { status: 404 });
  const pools = get(poolsRes, 'Pool data');
  const info = get(infoRes, 'Token info');
  const topHolders = get(topHoldersRes, 'Top holders');
  const holdersChart = get(holdersChartRes, 'Holder history');

  const t = token.data.attributes;
  const coinId = t.coingecko_coin_id || info?.data?.attributes?.coingecko_coin_id || null;
  const poolList = (pools?.data || []).map((p) => {
    const a = p.attributes;
    return {
      address: a.address,
      name: a.name,
      dex: p.relationships?.dex?.data?.id || null,
      priceUsd: num(a.base_token_price_usd),
      fdvUsd: num(a.fdv_usd),
      marketCapUsd: num(a.market_cap_usd),
      reserveUsd: num(a.reserve_in_usd),
      volume24hUsd: num(a.volume_usd?.h24),
      change24hPct: num(a.price_change_percentage?.h24),
      change1hPct: num(a.price_change_percentage?.h1),
      txns24h: a.transactions?.h24 || null,
      createdAt: a.pool_created_at || null,
      url: `https://www.geckoterminal.com/solana/pools/${a.address}`,
    };
  });
  const topPool = poolList[0] || null;
  const totalLiquidityUsd = poolList.reduce((s, p) => s + (p.reserveUsd || 0), 0);
  const totalPoolVolume24hUsd = poolList.reduce((s, p) => s + (p.volume24hUsd || 0), 0);

  // --- listed-coin data (7d/30d changes, categories, rank, chart, comparables) ---
  let coin = null;
  let chart = null;
  let comparables = null;
  if (coinId) {
    const [coinRes, chartRes] = await Promise.allSettled([
      cg(`/coins/${coinId}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`),
      cg(`/coins/${coinId}/market_chart?vs_currency=usd&days=7`),
    ]);
    if (coinRes.status === 'fulfilled') coin = coinRes.value;
    else warnings.push('Coin market data unavailable');
    if (chartRes.status === 'fulfilled' && Array.isArray(chartRes.value.prices)) {
      chart = {
        source: 'coingecko',
        points: chartRes.value.prices.map(([ts, price]) => ({ t: ts, v: price })),
      };
    }
    if (coin && Array.isArray(coin.categories) && coin.categories.length) {
      try {
        const map = await getCategoryMap();
        // Prefer the token's most specific category: "Solana Meme" beats the
        // broad "Solana Ecosystem", which beats a generic "X Ecosystem".
        const score = (name) => {
          const n = name.toLowerCase();
          if (n.includes('solana') && n.includes('meme')) return 0;
          if (n.includes('meme')) return 1;
          if (n.includes('solana') && !n.includes('ecosystem')) return 2;
          if (n.includes('ecosystem')) return 3;
          return 4;
        };
        const catName = coin.categories
          .filter((c) => map.has(c.toLowerCase()))
          .sort((a, b) => score(a) - score(b))[0];
        if (catName) {
          const catId = map.get(catName.toLowerCase());
          const rows = await cg(`/coins/markets?vs_currency=usd&category=${encodeURIComponent(catId)}&order=market_cap_desc&per_page=6&page=1&price_change_percentage=7d,30d`);
          comparables = {
            categoryName: catName,
            rows: rows.filter((r) => r.id !== coinId).slice(0, 5).map((r) => ({
              id: r.id, name: r.name, symbol: r.symbol,
              priceUsd: r.current_price, marketCapUsd: r.market_cap,
              change24hPct: r.price_change_percentage_24h,
              change7dPct: r.price_change_percentage_7d_in_currency,
              change30dPct: r.price_change_percentage_30d_in_currency,
              url: `https://www.coingecko.com/en/coins/${r.id}`,
            })),
          };
        }
      } catch (e) {
        warnings.push('Comparables unavailable');
      }
    }
  }
  // Unlisted token: fall back to the top pool's daily OHLCV for the chart.
  if (!chart && topPool) {
    try {
      const ohlcv = await cg(`/onchain/networks/solana/pools/${topPool.address}/ohlcv/day?aggregate=1&limit=7`);
      const list = ohlcv?.data?.attributes?.ohlcv_list || [];
      if (list.length) {
        chart = { source: 'pool-ohlcv', points: list.map(([ts, , , , close]) => ({ t: ts * 1000, v: close })) };
      }
    } catch { warnings.push('Price chart unavailable'); }
  }

  // --- holders ---
  const holdersInfo = info?.data?.attributes?.holders || null;
  const holders = {
    count: holdersInfo ? num(holdersInfo.count) : null,
    distribution: holdersInfo?.distribution_percentage
      ? {
          top10: num(holdersInfo.distribution_percentage.top_10),
          next10: num(holdersInfo.distribution_percentage['11_20']),
          next20: num(holdersInfo.distribution_percentage['21_40']),
          rest: num(holdersInfo.distribution_percentage.rest),
        }
      : null,
    top10: (topHolders?.data?.attributes?.holders || []).map((h) => ({
      rank: h.rank, address: h.address, label: h.label || null,
      percentage: num(h.percentage), valueUsd: num(h.value),
      url: `https://solscan.io/account/${h.address}`,
    })),
    trend: null,
  };
  const hcList = holdersChart?.data?.attributes?.token_holders_list || [];
  if (hcList.length >= 2) {
    const first = hcList[0][1];
    const last = hcList[hcList.length - 1][1];
    holders.trend = {
      from: first, to: last,
      changePct: first ? ((last - first) / first) * 100 : null,
      points: hcList.filter((_, i) => i % Math.max(1, Math.floor(hcList.length / 40)) === 0).map(([ts, c]) => ({ t: new Date(ts).getTime(), v: c })),
    };
  }

  // --- security ---
  const infoAttrs = info?.data?.attributes || {};
  const rpc = await rpcMintCheck(address);
  const security = {
    mintAuthority: infoAttrs.mint_authority ?? null, // "yes" | "no" | "unknown"
    freezeAuthority: infoAttrs.freeze_authority ?? null,
    isHoneypot: infoAttrs.is_honeypot ?? null,
    developerHoldingPct: num(infoAttrs.developer_holding_percentage),
    gtScore: num(infoAttrs.gt_score),
    gtScoreDetails: infoAttrs.gt_score_details || null,
    gtVerified: infoAttrs.gt_verified ?? null,
    rpcCrossCheck: rpc,
  };

  // --- risk flags: every flag is computed from the live data above ---
  const risks = [];
  const flag = (level, title, detail) => risks.push({ level, title, detail });
  const top10Pct = holders.distribution?.top10;
  if (security.mintAuthority === 'yes') flag('high', 'Mint authority is live', 'The token creator can mint new supply at any time.');
  if (security.freezeAuthority === 'yes') flag('high', 'Freeze authority is live', 'Token accounts can be frozen by the authority holder.');
  if (security.isHoneypot === 'yes') flag('high', 'Honeypot reported', 'CoinGecko flags this token as a honeypot.');
  if (security.isHoneypot === 'unknown') flag('low', 'Honeypot status unknown', 'CoinGecko has no honeypot verdict for this token — trade with care.');
  if (top10Pct !== null && top10Pct >= 50) flag('high', `Top 10 holders own ${top10Pct.toFixed(1)}%`, 'Supply is highly concentrated — a few wallets can move the price.');
  else if (top10Pct !== null && top10Pct >= 30) flag('medium', `Top 10 holders own ${top10Pct.toFixed(1)}%`, 'Supply is fairly concentrated.');
  if (totalLiquidityUsd < 50_000) flag('high', `Thin liquidity: $${fmtUsd(totalLiquidityUsd)} across top pools`, 'Low liquidity means large price impact and harder exits.');
  else if (totalLiquidityUsd < 250_000) flag('medium', `Low liquidity: $${fmtUsd(totalLiquidityUsd)} across top pools`, 'Liquidity is thin for the size of the position you may want.');
  if (holders.count !== null && holders.count < 500) flag('medium', `Only ${holders.count.toLocaleString('en-US')} holders`, 'Very few holders — weak distribution.');
  const vol24 = num(t.volume_usd?.h24);
  const mcap = num(t.market_cap_usd);
  if (vol24 !== null && mcap && vol24 / mcap < 0.001) flag('medium', 'Very low 24h volume vs market cap', `24h volume is only ${((vol24 / mcap) * 100).toFixed(2)}% of market cap — weak trading activity.`);
  if (security.gtScore !== null && security.gtScore < 40) flag('medium', `Low GT Score: ${security.gtScore.toFixed(0)} / 100`, 'CoinGecko trust score is low.');
  if (security.developerHoldingPct !== null && security.developerHoldingPct > 10) flag('medium', `Developer holds ${security.developerHoldingPct}%`, 'The deployer wallet still holds a large share.');
  if (!risks.length) flag('low', 'No major red flags in the data', 'Nothing in the live data trips the high/medium checks — this is not a guarantee of safety.');
  const verdict = {
    high: risks.filter((r) => r.level === 'high').length,
    medium: risks.filter((r) => r.level === 'medium').length,
    low: risks.filter((r) => r.level === 'low').length,
  };

  const md = coin?.market_data || null;
  return {
    address,
    name: t.name,
    symbol: t.symbol,
    image: t.image_url || null,
    decimals: t.decimals,
    description: infoAttrs.description ? infoAttrs.description.slice(0, 600) : null,
    websites: infoAttrs.websites || [],
    twitterHandle: infoAttrs.twitter_handle || null,
    fetchedAt,
    warnings,
    price: {
      usd: num(t.price_usd),
      change24hPct: topPool?.change24hPct ?? null,
      change7dPct: md ? num(md.price_change_percentage_7d_in_currency?.usd) : null,
      change30dPct: md ? num(md.price_change_percentage_30d_in_currency?.usd) : null,
    },
    market: {
      marketCapUsd: mcap,
      fdvUsd: num(t.fdv_usd),
      volume24hUsd: vol24,
      totalSupply: t.total_supply,
      marketCapRank: coin?.market_cap_rank ?? null,
      athUsd: md ? num(md.ath?.usd) : null,
      athChangePct: md ? num(md.ath_change_percentage?.usd) : null,
    },
    liquidity: {
      totalLiquidityUsd,
      totalPoolVolume24hUsd,
      poolCount: poolList.length,
      pools: poolList.slice(0, 5),
    },
    holders,
    security,
    chart,
    comparables,
    risks,
    verdict,
    sources: {
      token: `https://www.geckoterminal.com/solana/tokens/${address}`,
      coin: coinId ? `https://www.coingecko.com/en/coins/${coinId}` : null,
      solscan: `https://solscan.io/token/${address}`,
      apiDocs: 'https://docs.coingecko.com/reference/endpoint-overview',
    },
  };
}

function fmtUsd(v) {
  if (v === null || v === undefined) return '—';
  if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
  return v.toFixed(2);
}

// --- ticker / name search -> Solana addresses ---
async function resolveQuery(q) {
  let coins = [];
  try {
    // /search is the slowest CoinGecko endpoint — give it 30s.
    const res = await cg(`/search?query=${encodeURIComponent(q)}`, 30_000);
    coins = (res.coins || []).slice(0, 5);
  } catch (err) {
    // Fallback: /search down or too slow — try a direct coin lookup.
    // Works when the CoinGecko id is the lowercase slug (e.g. bonk, solana).
    console.warn('[warn] /search failed, trying direct lookup:', err.message);
    try {
      const full = await cg(`/coins/${encodeURIComponent(q.toLowerCase())}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`, 20_000);
      if (full?.platforms?.solana) {
        return [{ id: full.id, name: full.name, symbol: full.symbol, marketCapRank: full.market_cap_rank ?? null, solanaAddress: full.platforms.solana }];
      }
    } catch { /* fall through to the error below */ }
    throw new Error(`CoinGecko search failed: ${err.message}`);
  }
  // Detail fetches are independent — run them in parallel instead of one by one.
  const out = await Promise.all(coins.map(async (c) => {
    try {
      const full = await cg(`/coins/${c.id}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`);
      return {
        id: c.id, name: c.name, symbol: c.symbol, marketCapRank: c.market_cap_rank ?? null,
        solanaAddress: full?.platforms?.solana || null,
      };
    } catch { return { id: c.id, name: c.name, symbol: c.symbol, marketCapRank: c.market_cap_rank ?? null, solanaAddress: null }; }
  }));
  return out;
}

// --- HTTP server ---
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    if (url.pathname === '/api/diligence') {
      const address = (url.searchParams.get('address') || '').trim();
      const coin = (url.searchParams.get('coin') || '').trim();
      let addr = address;
      if (!addr && coin) {
        const full = await cg(`/coins/${encodeURIComponent(coin)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`);
        addr = full?.platforms?.solana || '';
        if (!addr) return sendJson(res, 404, { error: `Coin ${coin} has no Solana contract address on CoinGecko` });
      }
      if (!addr || !BASE58.test(addr)) return sendJson(res, 400, { error: 'Provide a valid Solana token mint address (base58, 32-44 chars)' });
      const memo = await cached('memo:' + addr, () => buildMemo(addr));
      return sendJson(res, 200, memo);
    }
    if (url.pathname === '/api/resolve') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return sendJson(res, 400, { error: 'Missing q' });
      const results = await cached('resolve:' + q.toLowerCase(), () => resolveQuery(q));
      return sendJson(res, 200, { results });
    }
    if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true, keyConfigured: Boolean(KEY) });
    // static files
    let filePath = path.join(PUBLIC_DIR, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
    if (!filePath.startsWith(PUBLIC_DIR)) return sendText(res, 403, 'Forbidden');
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) return sendText(res, 404, 'Not found');
    const ext = path.extname(filePath);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } catch (e) {
    console.error('[error]', e.message);
    sendJson(res, e.status || 500, { error: e.message || 'Internal error' });
  }
});

function sendJson(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function sendText(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(text);
}

server.listen(PORT, () => {
  console.log(`Long Tail Token Diligence running at http://localhost:${PORT}`);
  console.log(`CoinGecko key configured: ${Boolean(KEY)}`);
});
