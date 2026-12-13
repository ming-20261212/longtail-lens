#!/usr/bin/env python3
"""Fetch a real CoinGecko snapshot for offline/demo fallback. No API key required
(public rate limits apply); set COINGECKO_DEMO_KEY to use a free Demo key."""
import json, os, time, urllib.request, datetime, pathlib
BASE="https://api.coingecko.com/api/v3"
KEY=os.environ.get("COINGECKO_DEMO_KEY","")
def get(path):
    h={"User-Agent":"longtail-lens/1.0","Accept":"application/json"}
    if KEY: h["x-cg-demo-api-key"]=KEY
    req=urllib.request.Request(BASE+path, headers=h)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())
jobs={
 "categories":"/coins/categories?order=market_cap_desc",
 "ecosystem":"/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100&page=1&price_change_percentage=24h,7d,30d",
 "sol":"/coins/markets?vs_currency=usd&ids=solana&price_change_percentage=24h,7d,30d",
 "global":"/global",
 "trending_pools":"/onchain/networks/solana/trending_pools",
 "new_pools":"/onchain/networks/solana/new_pools&page=1",
 "new_pools_2":"/onchain/networks/solana/new_pools&page=2",
}
out={"fetched_at":datetime.datetime.now(datetime.timezone.utc).isoformat(),"source":"CoinGecko API (public endpoints)","data":{}}
for k,p in jobs.items():
    for attempt in range(3):
        try:
            out["data"][k]=get(p); print(k,"ok"); break
        except Exception as e:
            print(k,"retry",attempt,e); time.sleep(8)
    else:
        out["data"][k]=None
    time.sleep(4)
path=pathlib.Path(__file__).resolve().parent.parent/"data"/"snapshot.json"
path.write_text(json.dumps(out))
print("wrote",path,path.stat().st_size)
