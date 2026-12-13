# LongTail Lens 🔎

**Thousands of Solana tokens launch. Almost none survive. We measure the ones that might.**

LongTail Lens is a daily data brief for Solana's long tail, built for the
[Long Tail hackathon — Analytics, Data & Media track](https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data/)
(CoinGecko × Superteam). It turns CoinGecko market + onchain pool data and live Solana
network stats into something people actually read and share:

- **📰 Auto-written daily brief** — the day's story in five sentences, generated from live
  data, with one-click **X thread export** and a downloadable **share-card PNG**.
- **🧭 Narrative rotation** — Solana ecosystem, Solana memes, AI, DePIN, RWA, gaming and
  more, ranked by 24h market-cap change with share-of-tracked bars.
- **🚀 Ecosystem movers & breadth** — top-100 Solana-ecosystem tokens (stablecoins/wrapped
  majors removed), gainers/losers over 24h/7d/30d, turnover, and market breadth.
- **🧪 New-pool survival lab** — every trending + newly created Solana DEX pool scored
  **0–100 for signs of life**: reserve depth, unique traders, age survived, buy/sell
  balance, volume sanity, FDV-vs-liquidity sanity. Red flags (thin reserve, FDV ≫
  liquidity, one-sided flow, wash-like churn) are surfaced, not hidden. Median-reserve-by-age
  chart shows survival accumulating liquidity in real time.

![Hero and daily brief](assets/shot-hero.png)
![Narrative rotation and movers](assets/shot-rotation-movers.png)
![Pool survival lab](assets/shot-survival.png)

## Run it

No build step, no backend. Any static server works:

```bash
git clone <this-repo> && cd longtail-lens
python3 -m http.server 8000
# open http://localhost:8000
```

Or deploy the folder as-is to GitHub Pages / Vercel / Netlify (static, zero config).

## How CoinGecko API is used

CoinGecko data is the core of the product — every number on the page comes from it:

| Endpoint | Powers |
|---|---|
| `GET /coins/categories` | Narrative rotation (market cap, 24h change) |
| `GET /coins/markets?category=solana-ecosystem` | Ecosystem movers, breadth, turnover, ecosystem size |
| `GET /coins/markets?ids=solana` | SOL price header |
| `GET /onchain/networks/solana/trending_pools` | Survival lab (reserve, FDV, trades, unique traders) |
| `GET /onchain/networks/solana/new_pools` | Brand-new pools, scored minutes after creation |
| `GET /global` | Total market context |

The app runs **keyless** on CoinGecko's public rate limits. For higher limits, paste a free
[Demo API key](https://www.coingecko.com/en/api/pricing) into the Method section (stored only
in your browser's localStorage; see `.env.example`). If the API is unreachable or
rate-limited, the app falls back to `data/snapshot.json` — a **labelled snapshot of real API
responses** (refresh it with `python3 scripts/fetch_snapshot.py`) — and says so on the page.
No numbers are ever fabricated. Data is attributed to CoinGecko in the UI and footer.

## How Solana is used

- All pool data is **Solana onchain DEX data** (CoinGecko network id `solana`): pool
  reserve, FDV, buy/sell counts, unique traders, creation time.
- **Live network pulse** via Solana JSON-RPC (`getRecentPerformanceSamples`, `getSlot`
  against `api.mainnet-beta.solana.com`): real TPS and slot height in the header strip.
- Every pool links to its **Solscan** account page so any claim can be verified onchain.

## Survival score (0–100)

Reserve depth 30 · unique traders 20 · age survived 15 · buy/sell balance 15 ·
healthy volume/reserve 10 · FDV/reserve sanity 10. A triage heuristic, not a safety
guarantee — the methodology and its limits are documented in the app's Method section.

## Built during the hackathon

Built from scratch starting 13 Dec 2026 for this track (new project, no prior codebase).
Stack: vanilla HTML/CSS/JS, zero dependencies, ~700 lines. Unit checks for the scoring
function: a deep-liquidity balanced pool scores 98, a thin one-sided churn pool scores 9.

## Disclaimer

Data by [CoinGecko API](https://www.coingecko.com/en/api). Not financial advice.
New pools are extremely risky; most go to zero — which is rather the point of this tool.
