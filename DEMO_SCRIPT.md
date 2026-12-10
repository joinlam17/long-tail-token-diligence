# Demo video script — Long Tail Token Diligence (≤ 3 minutes)

Record a screen capture with voiceover. Keep it under 3:00. Suggested
shots (times are targets, not hard cuts):

## 0:00–0:20 — The problem (show the landing page)
- "New Solana tokens launch every minute. Before you touch one, you want
  five answers: what is it worth, how liquid is it, who holds it, can the
  creator mint or freeze it, and how does it compare?"
- Type `BONK` in the search box and hit Check token.

## 0:20–1:00 — The memo: price, market, liquidity
- Point at the price line: live price, 24h / 7d / 30d changes.
- Scroll to Market: market cap, FDV, 24h volume, rank.
- Scroll to Liquidity & pools: total liquidity across the top pools, then
  the pool table (DEX, liquidity, 24h volume, buy/sell transactions).
- Say: "Every number is live CoinGecko data — click any figure's source
  link and it opens the CoinGecko or GeckoTerminal page it came from."

## 1:00–1:45 — Holders and security (the part that matters)
- Holders: total count, the top-10 distribution bar, the top-10 table with
  Solscan links. Mention the 7-day holder trend line in words.
- Security: mint authority "No — renounced", freeze authority "No",
  honeypot "Unknown", GT Score. Point at the "On-chain cross-check" line:
  "The mint authority is also verified by reading the mint account
  straight off the Solana chain."
- Show the Verdict box: the flags it raised for BONK and why.

## 1:45–2:30 — A second token, and a riskier one
- Search `JUP` — show the same memo in seconds, point out the higher
  GT Score and different holder split.
- (If time) paste a thin-liquidity mint and show the flags it raises:
  thin liquidity, concentrated top 10, low holder count.

## 2:30–2:55 — Comparables and wrap-up
- Scroll to Same-category comparables: BONK next to the other Solana
  meme coins by market cap, 7d and 30d changes side by side.
- "Paste any Solana mint address, get a sourced memo in seconds. Data by
  CoinGecko API."
- End on the landing page. No face cam needed; voiceover + screen is fine.

## Recording notes
- Record at 1440×900 or 1920×1080, browser zoom 100%.
- Make sure the server is running (`node server.mjs`) and the page is
  loaded before you start.
- Do not show the `.env` file or the API key on screen at any point.
