import type { Env } from "./app";
import type { License } from "./license";
import { ADD_ONS, formatUsd, PLANS, type Plan } from "./plans";
import { buildSlackManifest } from "./slack";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** preview=true renders a static click-through (no backend): CTAs open onboard.html. */
export interface RenderOpts {
  preview?: boolean;
  /** Stripe configured: paid plans go to checkout. Otherwise they link to contact. */
  checkoutLive?: boolean;
}

const STYLE = `
/* VOICE product launch for engineering leaders, quiet and exact, in the family of centaur.run
   IDEA a fenced paddock: the agent works inside your fence, and the only way out is one gate
   PICTURE a large drawn paddock (your cloud) with sandbox pens, a gate (egress proxy) and a Slack thread riding in
   COLOUR near-black #050506 ground in both themes, white ink, grey #9b9ba1, one green #28c26a for gate, prices and actions
   TYPE Instrument Serif for display (stand-in for centaur.run's serif), Inter for text
   LAYOUT laptop: title strip, full-width paddock strip, how-it-works strip on one axis; phone: title, picture, steps */
:root{color-scheme:dark;--bg:#050506;--deep:#0b0b0d;--panel:#111114;--line:#26262b;--ink:#ffffff;--soft:#9b9ba1;--sky:#55d487;--pink:#28c26a;--grass:#0d1a12}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:72px;scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 "Inter",system-ui,-apple-system,Segoe UI,sans-serif;overflow-x:clip}
a{color:var(--sky)}
.wrap{max-width:1240px;margin:0 auto}
.band{padding:clamp(28px,4vw,64px) max(5vw,16px)}
nav{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
nav .wrap{display:flex;align-items:center;gap:24px;flex-wrap:wrap;padding:14px max(5vw,16px)}
.logo{display:flex;align-items:center;gap:10px;font-weight:600;font-size:19px;color:var(--ink);text-decoration:none}
nav .links{display:flex;gap:20px;margin-left:auto;flex-wrap:wrap}
nav .links a{color:var(--soft);text-decoration:none}
nav .links a:hover{color:var(--ink)}
h1{font-family:"Instrument Serif",Georgia,serif;font-weight:400;font-size:clamp(40px,6.2vw,76px);line-height:1.04;letter-spacing:-.025em;margin:0 0 20px;text-wrap:balance;max-width:16ch}
h2{font-family:"Instrument Serif",Georgia,serif;font-weight:400;font-size:clamp(32px,4vw,48px);line-height:1.05;letter-spacing:-.02em;margin:0 0 16px;text-wrap:balance}
h3{font-size:19px;font-weight:600;margin:0 0 6px}
.lede{font-size:clamp(17px,1.6vw,20px);color:var(--soft);max-width:60ch;margin:0}
.hero{display:grid;grid-template-columns:minmax(0,1fr);gap:32px}.hero .facts{max-width:820px}
.cta{display:flex;gap:12px;flex-wrap:wrap;margin-top:28px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 22px;border-radius:999px;font:600 16px/1 inherit;text-decoration:none;border:1px solid var(--sky);color:var(--ink);background:transparent;cursor:pointer}
.btn.primary{background:var(--pink);border-color:var(--pink);color:#04210f}
.btn:hover{filter:brightness(1.08)}
.btn:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid var(--sky);outline-offset:2px}
.facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.facts div{background:var(--bg);padding:16px}
.facts b{display:block;font-family:"Instrument Serif",Georgia,serif;font-size:32px;font-weight:400;white-space:nowrap}
.facts span{color:var(--soft);font-size:14px}
.paddock{background:var(--deep);border-block:1px solid var(--line)}
.fig{position:relative;height:clamp(380px,32vw,430px)}
.fig>svg{position:absolute;inset:0;width:100%;height:100%}
.fig svg text{font-family:inherit;paint-order:stroke;stroke:var(--deep);stroke-width:4px}
.legend{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px;margin-top:20px}
.legend p{margin:0;color:var(--soft);font-size:15px}
.legend b{color:var(--ink);display:block;font-size:16px}
.steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;margin-top:28px}
.step{border-top:2px solid var(--sky);padding-top:16px}
.step .n{font-family:"Instrument Serif",Georgia,serif;font-size:48px;font-weight:400;color:var(--sky);line-height:1}
.step p{color:var(--soft);margin:6px 0 0}
pre{background:var(--deep);border:1px solid var(--line);border-radius:12px;padding:16px 18px;font:14px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;color:#e8e8ea;margin:0;overflow-x:auto}
.code{position:relative;margin-top:28px}
.copy{position:absolute;top:10px;right:10px;min-height:36px;padding:0 14px;font-size:14px}
.split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:48px;align-items:start}
.own{list-style:none;padding:0;margin:0;display:grid;gap:14px}
.own li{display:grid;grid-template-columns:110px minmax(0,1fr);gap:16px;padding-bottom:14px;border-bottom:1px solid var(--line)}
.own li b{color:var(--sky);font-weight:600}
.own li span{color:var(--soft)}
.plans{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px;margin-top:28px}
.plan{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:24px;display:flex;flex-direction:column}
.plan.lead{border-color:var(--pink);box-shadow:0 0 0 1px var(--pink) inset}
.plan .price{font-family:"Instrument Serif",Georgia,serif;font-size:48px;font-weight:400;letter-spacing:-.02em;margin:12px 0 0;white-space:nowrap}
.plan .price small{font-size:16px;color:var(--soft);letter-spacing:0}
.plan .note{color:var(--soft);font-size:14px;margin:4px 0 16px}
.plan ul{padding-left:18px;margin:0 0 20px;color:var(--soft);flex:1}
.plan li{margin:6px 0}
.plan form{display:grid;gap:10px}
.toggle{display:inline-flex;border:1px solid var(--line);border-radius:999px;padding:4px;margin-top:20px}
.toggle button{min-height:40px;padding:0 18px;border-radius:999px;border:0;background:transparent;color:var(--soft);font:600 15px/1 inherit;cursor:pointer}
.toggle button[aria-pressed=true]{background:var(--sky);color:#04210f}
.why{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;margin-top:36px}
.why p{color:var(--soft);margin:4px 0 0}
.addon{margin-top:24px;display:flex;gap:16px;align-items:baseline;flex-wrap:wrap;border:1px dashed var(--line);border-radius:14px;padding:16px 20px;color:var(--soft)}
.addon b{color:var(--ink)}
details{border-bottom:1px solid var(--line);padding:16px 0}
summary{cursor:pointer;font-weight:600;font-size:17px}
details p{color:var(--soft);margin:10px 0 0;max-width:70ch}
footer{border-top:1px solid var(--line);color:var(--soft);font-size:14px}
footer .wrap{display:flex;gap:24px;flex-wrap:wrap;justify-content:space-between}
.card{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:clamp(20px,3vw,32px)}
label{display:block;font-weight:600;margin:0 0 6px}
input,select,textarea{width:100%;min-height:48px;padding:10px 14px;border-radius:10px;border:1px solid var(--line);background:var(--deep);color:var(--ink);font:16px/1.4 inherit}
.muted{color:var(--soft)}
.pill{display:inline-block;padding:3px 10px;border-radius:999px;background:var(--grass);color:var(--sky);font-size:14px;font-weight:600}
.wizard{display:grid;gap:20px;margin-top:28px}
.wstep{display:grid;grid-template-columns:56px minmax(0,1fr);gap:20px}
.wstep .n{width:48px;height:48px;border-radius:50%;border:2px solid var(--sky);display:grid;place-items:center;font-size:20px;color:var(--sky)}
.row{display:flex;gap:12px;flex-wrap:wrap;align-items:end}
.row>div{flex:1 1 240px}
.key{font:600 clamp(18px,2.4vw,24px)/1.2 ui-monospace,Menlo,monospace;letter-spacing:.04em;overflow-wrap:anywhere}
@media(max-width:1100px){.plans{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:900px){.hero,.split{grid-template-columns:minmax(0,1fr)}.legend{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:720px){.steps,.why{grid-template-columns:minmax(0,1fr)}nav .links a.hide{display:none}}
@media(max-width:600px){.plans{grid-template-columns:minmax(0,1fr)}.facts{grid-template-columns:minmax(0,1fr)}.legend{grid-template-columns:minmax(0,1fr)}.own li{grid-template-columns:minmax(0,1fr);gap:2px}.wstep{grid-template-columns:minmax(0,1fr)}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}.rider{animation:none!important}}
`;

const LOGO = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect x="1" y="1" width="26" height="26" rx="7" fill="none" stroke="#55d487" stroke-width="2"/><path d="M6 19V9M11 19V9M17 19V9M22 19V9M4 12h20M4 16h20" stroke="#55d487" stroke-width="1.6"/><rect x="12" y="11" width="4" height="7" fill="#28c26a"/></svg>`;

function head(title: string) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="Centaur, deployed into your own Slack and cloud with one command. Independent commercial support for the open-source Centaur agent platform.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>${STYLE}</style></head><body>`;
}

function nav(o: RenderOpts) {
  const home = o.preview ? "index.html" : "/";
  return `<nav><div class="wrap"><a class="logo" href="${home}">${LOGO}Centaur Deploy</a><div class="links">
<a href="${home}#how" class="hide">How it works</a><a href="${home}#yours" class="hide">What stays yours</a><a href="${home}#pricing">Pricing</a><a href="${home}#faq" class="hide">FAQ</a></div></div></nav>`;
}

function footer(env: Pick<Env, "CONTACT_URL">) {
  const c = esc(env.CONTACT_URL);
  return `<footer class="band"><div class="wrap"><div><b style="color:var(--ink)">Centaur Deploy</b> · shared AI agents on your own infrastructure<br>
Sales and support: <a href="${c}">${c.replace(/^https?:\/\//, "")}</a></div><div style="max-width:52ch">Built on <a href="https://github.com/paradigmxyz/centaur">Centaur</a>, open source under MIT / Apache-2.0.
Centaur Deploy is an independent commercial distribution and is not affiliated with or endorsed by the Centaur authors.</div></div></footer>`;
}

/** The paddock: the hero picture, drawn at real pixel size so labels never scale. */
const CDEPLOY_SCRIPT = `
{const s=document.getElementById('pd');
const draw=()=>{const W=s.clientWidth,H=s.clientHeight,narrow=W<620;
const fx=narrow?16:Math.round(W*.30),fy=narrow?Math.round(H*.30):34,fw=W-fx-(narrow?16:24),fh=H-fy-34;
const gx=narrow?fx+fw-60:fx+fw,gy=narrow?fy+fh:fy+fh*.5;
let o='';
// fence posts and rails (your cloud)
o+='<rect x="'+fx+'" y="'+fy+'" width="'+fw+'" height="'+fh+'" rx="18" fill="#0d1a12"/>';
const posts=[];for(let x=fx;x<=fx+fw;x+=34)posts.push([x,fy],[x,fy+fh]);for(let y=fy+34;y<fy+fh;y+=34)posts.push([fx,y],[fx+fw,y]);
o+='<rect x="'+fx+'" y="'+fy+'" width="'+fw+'" height="'+fh+'" rx="18" fill="none" stroke="#55d487" stroke-width="3"/>';
o+='<rect x="'+(fx+6)+'" y="'+(fy+6)+'" width="'+(fw-12)+'" height="'+(fh-12)+'" rx="14" fill="none" stroke="#55d487" stroke-opacity=".35" stroke-width="1.5" stroke-dasharray="2 6"/>';
posts.forEach(([x,y])=>{o+='<rect x="'+(x-3)+'" y="'+(y-7)+'" width="6" height="14" rx="2" fill="#55d487"/>'});
o+='<text x="'+(fx+20)+'" y="'+(fy+34)+'" fill="#55d487" font-size="15" font-weight="600">'+(narrow?'Your cloud':'Your cloud · your Kubernetes or one VM')+'</text>';
// control plane
const cpW=Math.min(200,fw*.36),cpX=fx+24,cpY=fy+56,cpH=Math.min(150,fh-90);
o+='<rect x="'+cpX+'" y="'+cpY+'" width="'+cpW+'" height="'+cpH+'" rx="12" fill="#050506" stroke="#26262b"/>';
o+='<text x="'+(cpX+14)+'" y="'+(cpY+26)+'" fill="#fff" font-size="15" font-weight="600">Control plane</text>';
['API + workflows','Postgres history','Console + perms'].forEach((t,i)=>{o+='<text x="'+(cpX+14)+'" y="'+(cpY+52+i*22)+'" fill="#9b9ba1" font-size="14">'+t+'</text>'});
// sandbox pens
const px0=cpX+cpW+24,pw=fx+fw-px0-(narrow?20:40),cols=pw>300?3:2,rows=2,pg=12,penW=(pw-(cols-1)*pg)/cols,penH=Math.min(64,(fh-110)/rows-pg);
for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){const x=px0+c*(penW+pg),y=cpY+r*(penH+pg);const live=(r*cols+c)%3===0;
o+='<rect x="'+x+'" y="'+y+'" width="'+penW+'" height="'+penH+'" rx="10" fill="#050506" stroke="'+(live?'#28c26a':'#26262b')+'" stroke-width="'+(live?2:1)+'"/>';
const ch=['#eng-ci','#billing','DM','#ops','#data','#support'][(r*cols+c)%6];
if(penW>=96){o+='<text x="'+(x+12)+'" y="'+(y+24)+'" fill="#fff" font-size="14" font-weight="600">sandbox</text>';o+='<text x="'+(x+12)+'" y="'+(y+44)+'" fill="#9b9ba1" font-size="13">'+ch+'</text>'}
else o+='<text x="'+(x+penW/2)+'" y="'+(y+penH/2+5)+'" text-anchor="middle" fill="#fff" font-size="13">'+ch+'</text>';}
if(!narrow)o+='<text x="'+px0+'" y="'+(cpY+rows*(penH+pg)+18)+'" fill="#9b9ba1" font-size="14">One isolated pod per Slack thread</text>';
const ty=Math.max(cpY+cpH,cpY+rows*(penH+pg)+18)+24,tools=['GitHub','Linear','Warehouse','Internal APIs','Your workflows'];let tx=cpX;
if(ty+34<fy+fh-8){o+='<text x="'+cpX+'" y="'+(ty+4)+'" fill="#55d487" font-size="14" font-weight="600">Your tools</text>';
tools.forEach(t=>{const w=t.length*7.6+24;if(tx+w<gx-30){o+='<rect x="'+tx+'" y="'+(ty+14)+'" width="'+w+'" height="30" rx="15" fill="none" stroke="#55d487" stroke-opacity=".6"/><text x="'+(tx+12)+'" y="'+(ty+34)+'" fill="#fff" font-size="13">'+t+'</text>'}tx+=w+10})}
// the gate
o+='<rect x="'+(gx-16)+'" y="'+(gy-30)+'" width="32" height="60" rx="6" fill="#28c26a"/>';
o+='<path d="M'+(gx-8)+' '+(gy-22)+'v44M'+gx+' '+(gy-22)+'v44M'+(gx+8)+' '+(gy-22)+'v44" stroke="#04210f" stroke-width="2"/>';
const lx=narrow?gx-150:gx-180,ly=narrow?gy+50:gy+52;
o+='<text x="'+lx+'" y="'+ly+'" fill="#28c26a" font-size="14" font-weight="600">The only gate out</text>';
o+='<text x="'+lx+'" y="'+(ly+18)+'" fill="#9b9ba1" font-size="13">keys swapped in at egress</text>';
// slack thread riding in
const sx=narrow?16:24,sy=narrow?16:fy+fh*.22,sw=narrow?Math.min(W-32,300):fx-48;
const msgs=[['dana','@centaur why is the billing suite red?'],['centaur','Running it in a sandbox… found it: a stale fixture. PR #482.']];
if(!narrow){msgs.forEach((m,i)=>{const y=sy+i*86;o+='<rect x="'+sx+'" y="'+y+'" width="'+sw+'" height="72" rx="12" fill="'+(i?'#111114':'#050506')+'" stroke="#26262b"/>';
o+='<text x="'+(sx+14)+'" y="'+(y+24)+'" fill="'+(i?'#55d487':'#fff')+'" font-size="14" font-weight="600">'+m[0]+'</text>';
const words=m[1].split(' ');let line='',ln=0;const max=Math.floor((sw-28)/7.4);words.forEach(w=>{if((line+w).length>max){o+='<text x="'+(sx+14)+'" y="'+(y+44+ln*18)+'" fill="#9b9ba1" font-size="13">'+line+'</text>';line='';ln++}line+=w+' '});
o+='<text x="'+(sx+14)+'" y="'+(y+44+ln*18)+'" fill="#9b9ba1" font-size="13">'+line+'</text>'});
o+='<text x="'+sx+'" y="'+(sy-14)+'" fill="#55d487" font-size="15" font-weight="600">Your Slack</text>';
o+='<path class="rider" d="M'+(sx+sw+4)+' '+(sy+36)+'C'+(fx-6)+' '+(sy+36)+' '+(fx-20)+' '+(cpY+40)+' '+cpX+' '+(cpY+40)+'" fill="none" stroke="#55d487" stroke-width="2" stroke-dasharray="6 6"/>';}
else{o+='<rect x="'+sx+'" y="'+sy+'" width="'+sw+'" height="'+(fy-sy-28)+'" rx="12" fill="#050506" stroke="#26262b"/>';
o+='<text x="'+(sx+14)+'" y="'+(sy+26)+'" fill="#55d487" font-size="14" font-weight="600">Your Slack</text>';
o+='<text x="'+(sx+14)+'" y="'+(sy+48)+'" fill="#9b9ba1" font-size="13">@centaur why is the billing suite red?</text>';
o+='<path d="M'+(sx+40)+' '+(fy-26)+'V'+(cpY+20)+'" stroke="#55d487" stroke-width="2" stroke-dasharray="6 6"/>';}
// outside world beyond the gate
const ox=narrow?gx-40:Math.min(W-10,gx+12);
if(!narrow)o+='<path d="M'+(gx+16)+' '+gy+'h'+Math.max(0,W-gx-24)+'" stroke="#28c26a" stroke-width="2" stroke-dasharray="4 6"/>';
s.innerHTML=o;};
const ro=new ResizeObserver(draw);ro.observe(s);}
`;

const COPY_SCRIPT = `
{document.querySelectorAll('[data-copy]').forEach(b=>b.addEventListener('click',async()=>{
const t=document.getElementById(b.dataset.copy).innerText;try{await navigator.clipboard.writeText(t);b.textContent='Copied'}catch{b.textContent='Select and copy'}
setTimeout(()=>b.textContent='Copy',1600)}));}
`;

function planCard(p: Plan, o: RenderOpts, contactUrl: string) {
  const price =
    p.monthlyUsd === 0
      ? `<p class="price">$0</p>`
      : p.monthlyUsd === null
      ? `<p class="price">Custom</p>`
      : `<p class="price"><span data-m="${formatUsd(p.monthlyUsd)}" data-a="${formatUsd(Math.round(p.annualUsd! / 12))}">${formatUsd(p.monthlyUsd)}</span><small> /mo</small></p>`;
  let action: string;
  const contact = esc(contactUrl);
  if (p.id === "free")
    action = o.preview
      ? `<a class="btn primary" href="onboard-free.html">${esc(p.cta)}</a>`
      : `<form method="post" action="/start"><label for="t-email">Work email</label><input id="t-email" name="email" type="email" required autocomplete="email" placeholder="you@company.com">
<label for="t-company">Company</label><input id="t-company" name="company" autocomplete="organization" placeholder="Company name">
<input name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px">
<button class="btn primary" type="submit">Get my free license</button></form>`;
  else if (!p.checkout) action = `<a class="btn" href="${contact}">${esc(p.cta)}</a>`;
  else if (o.preview) action = `<a class="btn" href="onboard-${p.id}.html">${esc(p.cta)}</a>`;
  else if (!o.checkoutLive) action = `<a class="btn" href="${contact}">Request ${esc(p.name)}</a>`;
  else
    action = `<form method="post" action="/checkout"><input type="hidden" name="plan" value="${p.id}"><input type="hidden" name="billing" value="monthly" class="billing">
<button class="btn" type="submit">${esc(p.cta)}</button></form>`;
  return `<div class="plan ${p.id === "free" ? "lead" : ""}"><h3>${esc(p.name)}</h3><p class="muted" style="margin:0">${esc(p.tagline)}</p>
${price}<p class="note">${esc(p.priceNote)}</p><ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>${action}</div>`;
}

export function landingPage(env: Pick<Env, "CONTACT_URL" | "PUBLIC_URL">, o: RenderOpts = {}) {
  const plans = Object.values(PLANS);
  const launch = ADD_ONS[0];
  return `${head("Centaur Deploy")}${nav(o)}
<header class="band"><div class="wrap hero"><div>
<h1>A shared AI agent for your team, fenced inside your own cloud</h1>
<p class="lede">Centaur Deploy deploys Centaur, the open-source Slack agent platform, into your Kubernetes or a single VM with one command. Your Slack app, your model keys, your data. We handle the install, the upgrades and the support.</p>
<div class="cta"><a class="btn primary" href="#pricing">Install free</a><a class="btn" href="#how">See the install</a></div></div>
<div class="facts"><div><b>1 command</b><span>from empty VM to agent in Slack</span></div><div><b>$0</b><span>markup on your tokens or compute</span></div><div><b>0 bytes</b><span>of your conversations reach us</span></div></div>
</div></header>
<section class="paddock band" aria-label="How Centaur Deploy is laid out"><div class="wrap">
<div class="fig"><svg id="pd" role="img" aria-label="Slack messages enter a fenced area labelled your cloud, holding a control plane and one sandbox per thread; the only way out is a gate where credentials are injected"></svg></div>
<div class="legend"><p><b>Your Slack app</b>Created from a pre-filled manifest in one click. Mention it in any channel.</p>
<p><b>Your infrastructure</b>Runs on your cluster. Postgres keeps every thread, run and event.</p>
<p><b>A sandbox per thread</b>Shell, git, Python, Node and your tools, isolated by default-deny network policy.</p>
<p><b>One gate out</b>Agents only see placeholder keys; the proxy swaps real ones in for approved hosts.</p></div>
</div></section>
<section id="how" class="band"><div class="wrap"><h2>From checkout to @centaur in about twenty minutes</h2>
<p class="lede">No 1Password, no image builds, no Helm values to hand-write. The installer generates every secret, pulls signed images and wires HTTPS.</p>
<div class="steps"><div class="step"><div class="n">1</div><h3>Pick a plan</h3><p>Checkout gives you a license key and an onboarding page made for your workspace.</p></div>
<div class="step"><div class="n">2</div><h3>Create your Slack app</h3><p>Type your hostname; we open Slack with a manifest already pointed at it. Click Create, then Install.</p></div>
<div class="step"><div class="n">3</div><h3>Run one command</h3><p>On any Kubernetes cluster, or a fresh 4 vCPU / 16 GB Linux VM with <code>--k3s</code>. Then say hi in Slack.</p></div></div>
<div class="code"><button class="btn copy" data-copy="cmd">Copy</button><pre id="cmd">export SLACK_BOT_TOKEN=xoxb-…  SLACK_SIGNING_SECRET=…  ANTHROPIC_API_KEY=sk-ant-…
curl -fsSL ${esc(env.PUBLIC_URL)}/install.sh | bash -s -- \\
  --license CDP-XXXX-XXXX-XXXX-XXXX --domain agents.acme.com \\
  --tls-email ops@acme.com --k3s</pre></div></div></section>
<section id="yours" class="band" style="background:var(--deep);border-block:1px solid var(--line)"><div class="wrap split">
<div><h2>What stays yours</h2><p class="lede">You own the whole deployment. Centaur Deploy only ever learns your license key, your hostname and whether the API is healthy, once a day. Turn even that off with <code>--no-heartbeat</code>.</p></div>
<ul class="own"><li><b>Model keys</b><span>Anthropic, OpenAI or both, billed to you directly. We never see or resell tokens.</span></li>
<li><b>Data</b><span>Threads, tool output and history live in your Postgres. Nothing is routed through us.</span></li>
<li><b>Slack</b><span>Your app, your scopes, your workspace. Revoke it any time from Slack's admin page.</span></li>
<li><b>Code</b><span>Open source underneath. If you leave, keep running it; nothing phones home to stay alive.</span></li></ul></div></section>
<section id="pricing" class="band"><div class="wrap"><h2>One flat price per workspace</h2>
<p class="lede">No per-seat fees, so the whole team uses it. No markup on tokens or compute, so the bill tracks the work, not our margin.</p>
<div class="toggle" role="group" aria-label="Billing period"><button type="button" aria-pressed="true" data-b="monthly">Monthly</button><button type="button" aria-pressed="false" data-b="annual">Annual · 2 months free</button></div>
<div class="plans">${plans.map((p) => planCard(p, o, env.CONTACT_URL)).join("")}</div>
<div class="addon"><b>${esc(launch.name)} · ${formatUsd(launch.priceUsd)} one-time</b><span>${esc(launch.description)}</span></div>
<div class="why"><div><h3>Why not per seat?</h3><p>An agent in Slack is most useful when everyone can ask it. Seat pricing makes teams ration access.</p></div>
<div><h3>Why not a cut of tokens?</h3><p>You pay Anthropic or OpenAI directly at list price. Our incentive is a reliable deployment, not more tokens.</p></div>
<div><h3>Why at-cost hosting?</h3><p>On Managed, compute is itemised and passed through. Typical teams spend $80–250 a month on it.</p></div></div>
</div></section>
<section id="faq" class="band" style="border-top:1px solid var(--line)"><div class="wrap split"><h2>Questions engineering leads ask</h2><div>
<details open><summary>What do I need before installing?</summary><p>A Kubernetes cluster you can reach with kubectl, or a Linux VM (4 vCPU, 16 GB RAM, 80 GB disk) with ports 80 and 443 open; a DNS name pointing at it; a Slack workspace where you can create apps; and an Anthropic or OpenAI API key.</p></details>
<details><summary>How is this different from the open-source repo?</summary><p>Same engine. Centaur Deploy adds a turnkey installer with no 1Password dependency, a Slack manifest generator, tested upgrade paths, a support channel with people who run Centaur daily, and the option for us to operate it.</p></details>
<details><summary>What happens if I stop paying?</summary><p>Your deployment keeps running. You stop receiving supported upgrades and help, and new installs with that license are refused.</p></details>
<details><summary>Which agents can it run?</summary><p>Claude Code and Codex out of the box with your API keys, plus Amp and other CLI harnesses. Pick per channel or per message with --claude or --codex.</p></details>
<details><summary>Can it reach our internal tools?</summary><p>Yes. Tools are small Python plugins; credentials stay in your cluster and are injected only for the hosts you approve. The Setup service connects your first two.</p></details>
</div></div></section>
<section class="band" style="background:var(--pink);color:#04210f"><div class="wrap" style="display:flex;gap:24px;align-items:center;justify-content:space-between;flex-wrap:wrap">
<h2 style="margin:0;max-width:22ch">Put an agent in your Slack this afternoon</h2><a class="btn" style="border-color:#04210f;color:#04210f" href="#pricing">Get a free license</a></div></section>
${footer(env)}
<script>{const bs=document.querySelectorAll('.toggle button');bs.forEach(b=>b.addEventListener('click',()=>{bs.forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
const a=b.dataset.b==='annual';document.querySelectorAll('[data-m]').forEach(s=>s.textContent=a?s.dataset.a:s.dataset.m);
document.querySelectorAll('input.billing').forEach(i=>i.value=b.dataset.b)}));}</script>
<script>${CDEPLOY_SCRIPT}${COPY_SCRIPT}</script></body></html>`;
}

export function onboardPage(license: License, env: Pick<Env, "CONTACT_URL" | "PUBLIC_URL">, o: RenderOpts = {}) {
  const plan = PLANS[license.plan];
  const manifestTemplate = JSON.stringify(buildSlackManifest({ domain: "__DOMAIN__", botName: "__NAME__" }));
  const statusText =
    license.domains.length > 0
      ? `Active on ${license.domains.map(esc).join(", ")}`
      : license.status === "trialing"
        ? `Trial · ${plan.trialDays} days`
        : "Ready to install";
  const managed = license.plan === "managed";
  const step3 = managed
    ? `<h3>Tell us where to run it</h3><p class="muted">We provision a dedicated cluster, then email a one-time link for your Slack and model keys. Nothing secret goes in this form.</p>
<form method="post" action="${o.preview ? "#" : "/api/managed/request"}" class="wizard" style="margin-top:12px" id="mform"><input type="hidden" name="license" value="${esc(license.key)}">
<div class="row"><div><label for="region">Region</label><select id="region" name="region"><option value="us-east">US East (Virginia)</option><option value="us-west">US West (Oregon)</option><option value="eu-west">EU (Frankfurt)</option><option value="ap-southeast">Asia Pacific (Singapore)</option></select></div>
<div><label for="ws">Slack workspace URL</label><input id="ws" name="slack_workspace" placeholder="acme.slack.com" required></div></div>
<div><label for="contact">Technical contact</label><input id="contact" name="contact" placeholder="Name, email" required></div>
<div><label for="notes">Anything we should know</label><textarea id="notes" name="notes" rows="3" placeholder="Repos, tools, compliance needs"></textarea></div>
<div><button class="btn primary" type="submit">Request my cluster</button></div><p id="mdone" class="muted" hidden>Request received. In the live product this notifies our on-call engineer.</p></form>`
    : `<h3>Run the installer</h3><p class="muted">Export the two Slack values from your new app and your own model key, then run this on a machine with kubectl access, or on a fresh Linux VM (keep <code>--k3s</code>). Secrets stay in your shell; they are never sent to us.</p>
<div class="code"><button class="btn copy" data-copy="icmd">Copy</button><pre id="icmd"></pre></div>
<p class="muted" style="margin-top:12px">When it finishes, invite the bot to a channel and type <code>@centaur reply with exactly PONG</code>. This page will show the activation.</p>`;
  return `${head("Centaur Deploy Onboarding")}${nav(o)}
<header class="band"><div class="wrap"><p><span class="pill">${esc(plan.name)} · ${esc(statusText)}</span></p>
<h1 style="font-size:clamp(36px,5vw,56px)">Welcome${license.company ? ", " + esc(license.company) : ""}. Let's put Centaur in your Slack.</h1>
<div class="card" style="display:flex;gap:24px;flex-wrap:wrap;align-items:center;justify-content:space-between"><div><div class="muted" style="font-size:14px">Your license key</div><div class="key" id="lic">${esc(license.key)}</div></div>
<div class="muted" style="font-size:15px;max-width:44ch">Bookmark this page; it is your install guide. Receipts go to ${esc(license.email || "your billing email")}.</div></div>
<div class="wizard">
<div class="wstep card"><div class="n">1</div><div><h3>Choose the hostname Slack will call</h3><p class="muted">A DNS name you control that will point at your cluster or VM. The Console lives at <code>console.</code> plus this name.</p>
<div class="row"><div><label for="domain">Hostname</label><input id="domain" value="agents.example.com" autocomplete="off" spellcheck="false"></div>
<div><label for="bot">Bot name in Slack</label><input id="bot" value="Centaur" maxlength="35"></div></div></div></div>
<div class="wstep card"><div class="n">2</div><div><h3>Create your Slack app from our manifest</h3><p class="muted">Opens Slack with every scope, event and URL filled in. Choose your workspace, click Create, then Install to Workspace. Copy the Bot User OAuth Token (Install App) and Signing Secret (Basic Information).</p>
<div class="cta" style="margin-top:12px"><a class="btn primary" id="slackbtn" href="#" target="_blank" rel="noopener">Create Slack app</a><button class="btn" type="button" data-copy="manifest">Copy manifest JSON</button></div>
<details style="border:0;padding:8px 0 0"><summary class="muted" style="font-weight:400;font-size:15px">View manifest</summary><pre id="manifest" style="margin-top:10px;max-height:280px"></pre></details></div></div>
<div class="wstep card"><div class="n">3</div><div>${step3}</div></div>
</div>
<p class="muted" style="margin-top:28px">Stuck? <a href="${esc(env.CONTACT_URL)}">Reach us</a> with your license key and we will get on a call.</p>
</div></header>
${footer(env)}
<script>{const T=${JSON.stringify(manifestTemplate)},K=${JSON.stringify(license.key)},U=${JSON.stringify(env.PUBLIC_URL)};
const d=document.getElementById('domain'),b=document.getElementById('bot'),sb=document.getElementById('slackbtn'),mf=document.getElementById('manifest'),ic=document.getElementById('icmd');
const ok=v=>/^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(v);
const upd=()=>{const dom=d.value.trim().toLowerCase(),name=(b.value.trim()||'Centaur').replace(/["\\\\]/g,'');const good=ok(dom);d.setAttribute('aria-invalid',String(!good));
const slug=name.toLowerCase().replace(/[^a-z0-9._-]/g,'-');
const m=JSON.parse(T.split('__DOMAIN__').join(good?dom:'agents.example.com').split('__name__').join(slug).split('__NAME__').join(name));
mf.textContent=JSON.stringify(m,null,2);sb.href='https://api.slack.com/apps?new_app=1&manifest_json='+encodeURIComponent(JSON.stringify(m));
if(ic)ic.textContent='export SLACK_BOT_TOKEN=xoxb-...       # Slack: Install App\\nexport SLACK_SIGNING_SECRET=...      # Slack: Basic Information\\nexport ANTHROPIC_API_KEY=sk-ant-...  # and/or OPENAI_API_KEY\\n\\ncurl -fsSL '+U+'/install.sh | bash -s -- \\\\\\n  --license '+K+' \\\\\\n  --domain '+(good?dom:'agents.example.com')+' \\\\\\n  --tls-email ops@'+(good?dom.split('.').slice(-2).join('.'):'example.com')+' \\\\\\n  --k3s';};
d.addEventListener('input',upd);b.addEventListener('input',upd);upd();
const mfm=document.getElementById('mform');if(mfm&&${o.preview ? "true" : "false"})mfm.addEventListener('submit',e=>{e.preventDefault();document.getElementById('mdone').hidden=false});}</script>
<script>${COPY_SCRIPT}</script></body></html>`;
}

export function messagePage(title: string, body: string) {
  return `${head(title)}<header class="band"><div class="wrap"><a class="logo" href="/">${LOGO}Centaur Deploy</a>
<h1 style="font-size:clamp(32px,4vw,48px);margin-top:40px">${esc(title)}</h1><p class="lede">${esc(body)}</p>
<div class="cta"><a class="btn" href="/">Back to home</a></div></div></header></body></html>`;
}
