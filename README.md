# Long Tail Token Diligence

A Solana token due-diligence agent: paste a Solana mint address (or a ticker)
and get a short memo where **every figure is live data and links to its
source** — price and 7d/30d changes, market cap / FDV, liquidity and 24h
volume across DEX pools, top-holder concentration, security flags (mint
authority, freeze authority, honeypot, developer holding), a 7-day price
chart, same-category comparables, and a risk summary computed from the data.

Built for the **Long Tail: AI Agents with CoinGecko Data** hackathon on
Superteam Earn (1–15 Dec 2026). This is a research memo, not financial advice.

## How to run

```bash
cp .env.example .env        # then put your CoinGecko API key in .env
node server.mjs             # → http://localhost:8080
```

Requirements: Node.js 22+ (tested on Node 24). No npm dependencies, no build
step, no database. The server proxies all CoinGecko calls, so the API key
never reaches the browser.

## How CoinGecko API is used

Every number on the page comes from the CoinGecko Pro API (Analyst plan).
The server calls, per token:

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}` | Price, market cap, FDV, 24h volume, total supply |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Top DEX pools: liquidity, 24h volume, 24h change, buy/sell txns |
| `GET /onchain/networks/solana/tokens/{address}/info` | GT Score, holder count + top-10/11–20/21–40 distribution, mint/freeze authority, honeypot flag, developer holding |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Top 10 holders with share and USD value |
| `GET /onchain/networks/solana/tokens/{address}/holders_chart?days=7` | 7-day holder-count trend |
| `GET /coins/{id}` | 7d/30d price changes, market-cap rank, categories, ATH |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=7` | 7-day price chart (listed coins) |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/day` | 7-day price chart fallback for unlisted tokens |
| `GET /search?query=` | Ticker / name lookup → Solana mint address |
| `GET /coins/markets?category=…` | Same-category comparables (top 5 by market cap) |
| `GET /coins/categories/list` | Maps a coin's category name to a markets category id |

Responses are cached in memory for 60 seconds per token. Nothing is
hardcoded per token: risk flags are rules applied to the live values (live
mint authority, top-10 share ≥ 50%, thin liquidity, low holder count, low
GT Score, and so on). When a feed is missing, the page says so instead of
inventing a number.

## How Solana is used

- The subject of every memo is a **Solana token mint address**. The app
  validates it as a base58 Solana address and reads the token's on-chain
  data through CoinGecko's Solana on-chain endpoints (GeckoTerminal data).
- As a cross-check, the server also reads the mint account directly from
  the Solana chain (public RPC `getAccountInfo`) and parses the SPL Token
  mint layout, confirming whether mint and freeze authority are set — shown
  in the Security section as "On-chain cross-check". If the RPC is
  unreachable, the page says so and shows the CoinGecko data only.
- Holder links go to Solscan, and every pool links to its GeckoTerminal
  Solana pool page.

## Screenshots

![BONK memo — price, verdict, market, liquidity](screenshots/1-board.png)
![BONK memo — holders and security](screenshots/2-detail.png)
![Thin-liquidity token — the high thin-liquidity flag](screenshots/3-thin.png)

## Worked example

BONK (`DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`, checked 2026-12-10):
price ≈ $0.00000190, market cap ≈ $167M, 24h on-chain volume ≈ $488K,
1,015,419 holders, top 10 own 40.96%, GT Score 58.9, mint and freeze
authority both renounced ("no"), honeypot status unknown. Flags raised:
top-10 concentration 41.0% (medium) and honeypot status unknown (low).

## Limits

- Holder and security fields depend on CoinGecko's on-chain coverage; very
  new or obscure tokens may return partial data — the page marks those
  sections unavailable instead of guessing.
- The public Solana RPC is rate-limited; the mint cross-check may report
  "unavailable" under load.
- 7d/30d changes and comparables only exist for tokens listed on CoinGecko;
  unlisted tokens show the pool OHLCV chart and no comparables.

## Attribution

Data by [CoinGecko API](https://www.coingecko.com/en/api). Prices from
GeckoTerminal on-chain data.
