"use strict";
/* LongTail Lens — Solana long-tail daily brief.
   Data: CoinGecko API (categories / markets / onchain pools / global) + Solana JSON-RPC.
   Live-first with a labelled snapshot fallback (data/snapshot.json, real API responses). */
const CG = "https://api.coingecko.com/api/v3";
const RPC = "https://api.mainnet-beta.solana.com";
const NARRATIVES = ["solana-ecosystem","solana-meme-coins","artificial-intelligence","ai-meme-coins",
  "depin","real-world-assets-rwa","gaming","liquid-staking","meme-token","desci-meme"];
const EXCLUDE = new Set(["usdt","usdc","usds","usde","usdg","usyc","pyusd","usdy","wbtc","cbbtc","weth","steth","sol"]);
const $ = id => document.getElementById(id);
const fmt$ = (v,d=2)=> v==null||isNaN(v)?"—":"$"+Number(v).toLocaleString("en-US",{maximumFractionDigits:d,minimumFractionDigits:d});
const fmtBig = v=>{ if(v==null||isNaN(v))return"—"; const a=Math.abs(v);
  if(a>=1e12)return"$"+(v/1e12).toFixed(2)+"T"; if(a>=1e9)return"$"+(v/1e9).toFixed(2)+"B";
  if(a>=1e6)return"$"+(v/1e6).toFixed(1)+"M"; if(a>=1e3)return"$"+(v/1e3).toFixed(1)+"K"; return fmt$(v); };
const pct = (v,d=1)=> v==null||isNaN(v)?"—":(v>0?"+":"")+Number(v).toFixed(d)+"%";
const cls = v=> v==null?"":(v>=0?"up":"down");
const esc = s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

/* ---------- survival score (pure, unit-tested) ---------- */
function survivalScore(p, now=Date.now()){
  const a=p.attributes||p;
  const reserve=parseFloat(a.reserve_in_usd)||0, fdv=parseFloat(a.fdv_usd)||0;
  const vol=parseFloat(a.volume_usd?.h24)||0;
  const tx=a.transactions?.h24||{}; const buys=tx.buys||0, sells=tx.sells||0, traders=tx.unique_traders||0;
  const ageH=Math.max(0,(now-new Date(a.pool_created_at).getTime())/36e5);
  const log01=(v,lo,hi)=>Math.min(1,Math.max(0,(Math.log10(v+1)-lo)/(hi-lo)));
  let s=0; const flags=[];
  s+=30*log01(reserve,3,6);                                   // $1k→0 … $1M→full
  s+=20*log01(traders,0,3.3);                                 // ~2000 traders → full
  s+=15*Math.min(1,ageH/(24*14));                             // survived 14d → full
  const bal=(buys+sells)>0?1-Math.abs(buys-sells)/(buys+sells):0;
  s+=15*bal;
  const churn=reserve>0?vol/reserve:0;
  s+=10*(churn<=0?0:churn<0.05?churn/0.05*0.5:churn<=3?1:Math.max(0,1-(churn-3)/17));
  const fdvRatio=reserve>0&&fdv>0?fdv/reserve:Infinity;
  s+=10*(fdvRatio<=10?1:fdvRatio>=200?0:1-(Math.log10(fdvRatio)-1)/(Math.log10(200)-1));
  if(reserve<5000)flags.push("thin reserve");
  if(fdvRatio>50)flags.push("FDV ≫ liquidity");
  if(ageH<24)flags.push("under 24h old");
  if((buys+sells)>20&&bal<0.35)flags.push("one-sided flow");
  if(churn>5)flags.push("wash-like churn");
  if(traders<25)flags.push("few traders");
  return {score:Math.round(Math.min(100,Math.max(0,s))),flags,ageH,reserve,fdv,vol,buys,sells,traders,bal,churn,fdvRatio};
}
if(typeof module!=="undefined")module.exports={survivalScore,fmtBig,pct};

/* ---------- data loading ---------- */
let STATE={data:null,live:false,fetchedAt:null,rpc:null};
async function cg(path){
  const key=localStorage.getItem("cg_demo_key")||"";
  const r=await fetch(CG+path,{headers:key?{"x-cg-demo-api-key":key}:{}});
  if(!r.ok)throw new Error("CoinGecko "+r.status);
  return r.json();
}
const ENDPOINTS={
  categories:"/coins/categories?order=market_cap_desc",
  ecosystem:"/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100&page=1&price_change_percentage=24h,7d,30d",
  sol:"/coins/markets?vs_currency=usd&ids=solana&price_change_percentage=24h,7d,30d",
  global:"/global",
  trending_pools:"/onchain/networks/solana/trending_pools",
  new_pools:"/onchain/networks/solana/new_pools?page=1",
  new_pools_2:"/onchain/networks/solana/new_pools?page=2"};
async function loadData(){
  let snap=null;
  try{ snap=await (await fetch("data/snapshot.json")).json(); }catch(e){}
  const data=snap?JSON.parse(JSON.stringify(snap.data)):{};
  let liveCount=0;
  for(const [k,path] of Object.entries(ENDPOINTS)){
    try{ data[k]=await cg(path); liveCount++; }
    catch(e){ /* keep snapshot copy, labelled below */ }
    await new Promise(r=>setTimeout(r,350)); // be polite to public rate limits
  }
  STATE={data,live:liveCount>=3,partial:liveCount>0&&liveCount<6,
    fetchedAt:liveCount?new Date().toISOString():(snap&&snap.fetched_at),snapAt:snap&&snap.fetched_at};
  loadRpc();
  render();
}
async function loadRpc(){
  try{
    const call=async(method,params=[])=>{const r=await fetch(RPC,{method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});return (await r.json()).result;};
    const [perf,slot]=await Promise.all([call("getRecentPerformanceSamples",[1]),call("getSlot")]);
    const s=perf&&perf[0];
    STATE.rpc={tps:s?Math.round(s.numTransactions/s.samplePeriodSecs):null,slot};
  }catch(e){ STATE.rpc=null; }
  renderStats();
}

/* ---------- derived views ---------- */
function ecosystemMcap(){return (STATE.data.ecosystem||[]).reduce((s,c)=>s+(c.market_cap||0),0);}
function narratives(){
  const cats=STATE.data.categories||[];
  return NARRATIVES.map(id=>{const c=cats.find(x=>x.id===id);
      if(c&&id==="solana-ecosystem"&&!c.market_cap)
        return {...c,market_cap:ecosystemMcap(),name:"Solana Ecosystem (top-100 sum)"};
      return c;}).filter(Boolean)
    .sort((a,b)=>(b.market_cap_change_24h||0)-(a.market_cap_change_24h||0));
}
function movers(win="24h"){
  const key=`price_change_percentage_${win}_in_currency`;
  const coins=(STATE.data.ecosystem||[]).filter(c=>!EXCLUDE.has(c.symbol)&&c[key]!=null&&c.market_cap>1e6);
  const sorted=[...coins].sort((a,b)=>b[key]-a[key]);
  return {coins,key,gainers:sorted.slice(0,8),losers:sorted.slice(-8).reverse()};
}
function pools(){
  const seen=new Map();
  for(const src of ["trending_pools","new_pools","new_pools_2"]){
    for(const p of (STATE.data[src]?.data||[])){
      if(!seen.has(p.attributes.address))seen.set(p.attributes.address,{...p,_src:src});
    }
  }
  return [...seen.values()].map(p=>({p,...survivalScore(p)}))
    .sort((a,b)=>b.score-a.score);
}
const median=a=>{if(!a.length)return null;const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)];};

/* ---------- render ---------- */
function renderStats(){
  const d=STATE.data; if(!d)return;
  const sol=(d.sol||[])[0]||(d.ecosystem||[]).find(c=>c.id==="solana");
  const g=d.global?.data||{};
  const ps=pools();
  const stats=[
    ["SOL price",sol?fmt$(sol.current_price):"—",sol?pct(sol.price_change_percentage_24h_in_currency)+" 24h":""],
    ["Crypto market cap",fmtBig(g.total_market_cap?.usd),pct(g.market_cap_change_percentage_24h_usd)+" 24h"],
    ["Solana TPS (live RPC)",STATE.rpc?.tps?STATE.rpc.tps.toLocaleString():"—",
      STATE.rpc?.slot?"slot "+STATE.rpc.slot.toLocaleString():"RPC unreachable"],
    ["Pools scored",ps.length||"—","median survival "+(median(ps.map(x=>x.score))??"—")+"/100"],
    ["Pools with red flags",ps.filter(x=>x.flags.length>=2).length||"0","of "+ps.length+" tracked"],
  ];
  $("statStrip").innerHTML=stats.map(([l,v,s])=>
    `<div class="stat"><div class="l">${l}</div><div class="v">${v}</div><div class="note">${s}</div></div>`).join("");
}
function renderFreshness(){
  const t=STATE.fetchedAt?new Date(STATE.fetchedAt).toLocaleString():"unknown";
  $("freshness").textContent=STATE.live
    ?`● Live CoinGecko data fetched ${t}${STATE.partial?" (some endpoints rate-limited; snapshot fills the gaps, snapshot "+new Date(STATE.snapAt).toLocaleString()+")":""}`
    :`◐ Showing labelled snapshot of real CoinGecko responses from ${t} (live API unreachable or rate-limited). Add a free Demo key below for higher limits.`;
}
function briefLines(){
  const d=STATE.data, nar=narratives(), mv=movers("24h"), ps=pools();
  const sol=(d.sol||[])[0];
  const eco={market_cap:ecosystemMcap()};
  const up=mv.coins.filter(c=>c[mv.key]>0).length, down=mv.coins.filter(c=>c[mv.key]<0).length;
  const best=ps[0], risky=ps.filter(x=>x.flags.length>=2).length;
  const young=ps.filter(x=>x.ageH<24).length;
  const lines=[];
  lines.push(`SOL trades at <b>${sol?fmt$(sol.current_price):"—"}</b> (${pct(sol?.price_change_percentage_24h_in_currency)} 24h) while the top-100 Solana ecosystem tokens sum to <b>${fmtBig(eco.market_cap)}</b> market cap. Breadth is ${up>down?"constructive":"defensive"}: <b>${up} gainers vs ${down} losers</b> across ${mv.coins.length} tracked ecosystem tokens.`);
  const big=nar.filter(c=>c.market_cap>5e8&&c.market_cap_change_24h!=null);
  if(big.length)lines.push(`Narrative rotation: <b>${esc(big[0].name)}</b> leads (${pct(big[0].market_cap_change_24h)} 24h, ${fmtBig(big[0].market_cap)}), while <b>${esc(big[big.length-1].name)}</b> lags (${pct(big[big.length-1].market_cap_change_24h)}). Money is rotating ${big[0].market_cap_change_24h>0?"toward":"away from"} risk at the long tail.`);
  if(mv.gainers[0])lines.push(`Top mover: <b>${esc(mv.gainers[0].name)} (${esc(mv.gainers[0].symbol.toUpperCase())})</b> ${pct(mv.gainers[0][mv.key])} on ${fmtBig(mv.gainers[0].total_volume)} volume. Deepest cut: <b>${esc(mv.losers[0].name)}</b> ${pct(mv.losers[0][mv.key])}.`);
  if(ps.length)lines.push(`Long-tail check: <b>${ps.length} trending/new Solana pools</b> scored, median survival <b>${median(ps.map(x=>x.score))}/100</b>. ${young} are under 24h old and ${risky} carry two or more red flags (thin reserve, FDV ≫ liquidity, one-sided flow). Healthiest right now: <b>${esc(best.p.attributes.name)}</b> at ${best.score}/100 with ${fmtBig(best.reserve)} reserve and ${best.traders.toLocaleString()} unique traders in 24h.`);
  lines.push(`Takeaway: the long tail is a lottery with a measurable house edge. Liquidity depth and trader count separate "still alive next week" from "gone by Friday" better than price action does.`);
  return lines;
}
function threadText(){
  const plain=briefLines().map(l=>l.replace(/<[^>]+>/g,""));
  const date=new Date().toISOString().slice(0,10);
  const tweets=[`🧵 Solana long-tail brief — ${date}\n\n${plain[0]}`,
    `🧭 Rotation\n${plain[1]||""}`,`🚀 Movers\n${plain[2]||""}`,
    `🧪 Pool survival\n${plain[3]||""}`,
    `${plain[4]||""}\n\nData: @coingecko_api · Built with LongTail Lens. Not financial advice.`];
  return tweets.map((t,i)=>`${i+1}/${tweets.length} ${t}`).join("\n\n");
}
function renderBrief(){
  $("briefBody").innerHTML=briefLines().map(l=>`<p>${l}</p>`).join("");
  $("threadPreview").textContent=threadText();
}
function renderRotation(){
  const nar=narratives(); const total=nar.reduce((s,c)=>s+(c.market_cap||0),0)||1;
  $("rotationTable").innerHTML=`<tr><th>Narrative</th><th>Market cap</th><th>24h</th><th>Share of tracked</th><th></th></tr>`+
    nar.map(c=>`<tr><td>${esc(c.name)}</td><td>${fmtBig(c.market_cap)}</td>
      <td class="${cls(c.market_cap_change_24h)}">${pct(c.market_cap_change_24h)}</td>
      <td>${(100*c.market_cap/total).toFixed(1)}%</td>
      <td><div class="bar"><i style="width:${Math.max(2,100*c.market_cap/total)}%"></i></div></td></tr>`).join("");
}
function moverRows(list,key){
  return `<tr><th>Token</th><th>Price</th><th>Change</th><th>Mkt cap</th><th>Turnover</th></tr>`+
   list.map(c=>`<tr><td><span class="coin"><img src="${esc(c.image)}" alt="" loading="lazy">${esc(c.name)} <span class="note">${esc(c.symbol.toUpperCase())}</span></span></td>
    <td>${fmt$(c.current_price,c.current_price<0.01?6:2)}</td>
    <td class="${cls(c[key])}">${pct(c[key])}</td><td>${fmtBig(c.market_cap)}</td>
    <td>${c.market_cap?(100*c.total_volume/c.market_cap).toFixed(1)+"%":"—"}</td>
</tr>`).join("");
}
function renderMovers(){
  const win=$("moverWindow").value, mv=movers(win);
  $("gainersTable").innerHTML=moverRows(mv.gainers,mv.key);
  $("losersTable").innerHTML=moverRows(mv.losers,mv.key);
  const up=mv.coins.filter(c=>c[mv.key]>1).length, down=mv.coins.filter(c=>c[mv.key]<-1).length,
        flat=mv.coins.length-up-down, n=mv.coins.length||1;
  $("breadth").innerHTML=`<p class="note">Breadth (${win}): ${up} up &gt;1% · ${flat} flat · ${down} down &gt;1%</p>
    <div class="breadthbar"><div class="g" style="width:${100*up/n}%"></div><div class="f" style="width:${100*flat/n}%"></div><div class="r" style="width:${100*down/n}%"></div></div>`;
}
function renderPools(){
  const ps=pools();
  if(!ps.length){$("poolTable").innerHTML="<tr><td>No pool data available.</td></tr>";return;}
  const buckets=[["<1h",0,1],["1–6h",1,6],["6–24h",6,24],["1–7d",24,168],["7d+",168,1e9]];
  $("ageChart").innerHTML=`<p class="note">Median reserve by pool age — survival is visible: pools that live, accumulate liquidity.</p>`+
    buckets.map(([label,lo,hi])=>{const inB=ps.filter(x=>x.ageH>=lo&&x.ageH<hi);
      const med=median(inB.map(x=>x.reserve));
      return `<div style="display:grid;grid-template-columns:52px 1fr 130px;gap:.7rem;align-items:center;margin:.3rem 0">
        <span class="note">${label}</span><div class="bar"><i style="width:${med?Math.min(100,Math.log10(med+1)/6*100):0}%"></i></div>
        <span>${inB.length} pools · ${fmtBig(med)}</span></div>`;}).join("");
  $("survivalSummary").innerHTML=`<p class="note">${ps.length} pools · median survival <b>${median(ps.map(x=>x.score))}/100</b> · `+
    `${ps.filter(x=>x.score>=60).length} look alive (≥60) · ${ps.filter(x=>x.score<30).length} look fragile (&lt;30)</p>`;
  $("poolTable").innerHTML=`<tr><th>Pool</th><th>Survival</th><th>Age</th><th>Reserve</th><th>FDV</th><th>24h vol</th><th>Traders</th><th>Buys/Sells</th><th>Flags</th></tr>`+
    ps.map(x=>{const a=x.p.attributes;
      const age=x.ageH<1?Math.round(x.ageH*60)+"m":x.ageH<48?x.ageH.toFixed(1)+"h":(x.ageH/24).toFixed(1)+"d";
      return `<tr><td><a href="https://solscan.io/account/${esc(a.address)}" target="_blank" rel="noopener">${esc(a.name)}</a>
        <span class="note">${x.p._src==="trending_pools"?"trending":"new"}</span></td>
        <td><span class="score ${x.score>=60?"hi":x.score>=35?"mid":"lo"}">${x.score}</span></td>
        <td>${age}</td><td>${fmtBig(x.reserve)}</td><td>${fmtBig(x.fdv)}</td><td>${fmtBig(x.vol)}</td>
        <td>${x.traders.toLocaleString()}</td><td>${x.buys}/${x.sells}</td>
        <td style="text-align:left">${x.flags.map(f=>`<span class="flag">${esc(f)}</span>`).join("")||'<span class="up">none</span>'}</td></tr>`;}).join("");
}
function render(){ renderStats(); renderFreshness(); renderBrief(); renderRotation(); renderMovers(); renderPools(); }

/* ---------- share card ---------- */
function drawShareCard(){
  const c=$("shareCanvas"),x=c.getContext("2d");
  const grad=x.createLinearGradient(0,0,1200,675);grad.addColorStop(0,"#0b0e14");grad.addColorStop(1,"#1d0f3d");
  x.fillStyle=grad;x.fillRect(0,0,1200,675);
  x.strokeStyle="#14f195";x.lineWidth=10;x.beginPath();x.arc(90,90,42,0,7);x.stroke();
  x.strokeStyle="#9945ff";x.lineWidth=14;x.beginPath();x.moveTo(122,122);x.lineTo(165,165);x.stroke();
  x.fillStyle="#e8ecf4";x.font="800 54px sans-serif";x.fillText("LongTail Lens",200,108);
  x.font="400 30px sans-serif";x.fillStyle="#93a0b8";
  x.fillText("Solana long-tail brief · "+new Date().toISOString().slice(0,10),200,150);
  const lines=briefLines().map(l=>l.replace(/<[^>]+>/g,""));
  x.fillStyle="#e8ecf4";x.font="400 31px sans-serif";
  let y=240;
  for(const line of [lines[0],lines[3]||""]){
    const words=line.split(" ");let row="";
    for(const w of words){ if(x.measureText(row+w).width>1020){x.fillText(row,80,y);y+=44;row="";} row+=w+" "; }
    x.fillText(row,80,y);y+=70;
  }
  x.fillStyle="#14f195";x.font="700 28px sans-serif";
  x.fillText("Data by CoinGecko API · Solana onchain pools · Not financial advice",80,625);
  const a=document.createElement("a");a.download="longtail-lens-brief.png";a.href=c.toDataURL("image/png");a.click();
}

/* ---------- wire up ---------- */
if(typeof document!=="undefined"){
  document.addEventListener("DOMContentLoaded",()=>{
    $("apiKeyInput").value=localStorage.getItem("cg_demo_key")||"";
    $("saveKeyBtn").onclick=()=>{localStorage.setItem("cg_demo_key",$("apiKeyInput").value.trim());loadData();};
    $("refreshBtn").onclick=loadData;
    $("moverWindow").onchange=renderMovers;
    $("copyThreadBtn").onclick=async e=>{await navigator.clipboard.writeText(threadText());
      e.target.textContent="Copied ✓";setTimeout(()=>e.target.textContent="Copy X thread",1600);};
    $("downloadCardBtn").onclick=drawShareCard;
    loadData();
  });
}
