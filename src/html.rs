pub const LANDING_HTML: &str = r#"<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>AirdropTracker · Full Rust</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link href="https://fonts.googleapis.com/css2?family=Anton&family=JetBrains+Mono:ital,wght@0,400;0,600;0,700;1,400&display=swap" rel="stylesheet"/>
<style>
  :root{color-scheme:dark;--bg:#07080c;--surf:#0f121a;--well:#0b0d13;--bd:#222836;--txt:#f3f5f8;--mut:#9aa4b5;--faint:#687386;--acc:#e84b27;--done:#22c55e}
  *{box-sizing:border-box}
  body{margin:0;background:radial-gradient(650px 380px at 18% -4%,rgba(232,75,39,.16),transparent 65%),radial-gradient(500px 340px at 88% 8%,rgba(34,197,94,.08),transparent 65%),linear-gradient(rgba(255,255,255,.025) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.025) 1px,transparent 1px),var(--bg);background-size:auto,auto,40px 40px,40px 40px,auto;color:var(--txt);font-family:'JetBrains Mono',ui-monospace,monospace;min-height:100dvh;display:flex;flex-direction:column;justify-content:space-between;padding:24px clamp(18px,4vw,48px)}
  .wrap{max-width:1120px;width:100%;margin:0 auto}
  header,footer{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--txt);font-family:'Anton',Impact,sans-serif;font-size:21px;letter-spacing:.02em}
  .brand img{width:38px;height:38px;border-radius:10px}
  .brand span{color:var(--acc)}
  .rust-tag{font-family:'JetBrains Mono',monospace;font-size:10px;padding:2px 8px;border-radius:99px;border:1px solid rgba(34,197,94,.35);background:rgba(34,197,94,.1);color:#4ade80;font-weight:600}
  .btn-primary{background:var(--acc);color:#fff;padding:11px 24px;border-radius:11px;text-decoration:none;font-weight:700;font-size:13px;display:inline-flex;align-items:center;gap:6px;box-shadow:0 10px 28px -10px rgba(232,75,39,.7);transition:transform .15s}
  .btn-primary:hover{transform:translateY(-1px)}
  .pill{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--bd);background:rgba(15,18,26,.9);padding:6px 12px;border-radius:99px;font-size:11px;color:var(--mut)}
  .dot{width:7px;height:7px;border-radius:99px;background:var(--done);box-shadow:0 0 8px var(--done)}
  h1{font-family:'Anton',Impact,sans-serif;font-size:clamp(2.6rem,6.3vw,4.8rem);line-height:.97;margin:16px 0;text-transform:uppercase;letter-spacing:.01em}
  h1 span{color:var(--acc)}
  p.lead{max-width:660px;color:var(--mut);font-size:13.5px;line-height:1.72;margin:0 0 22px}
  .src-head{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin:40px 0 12px;font-size:11px}
  .src-head b{text-transform:uppercase;letter-spacing:.14em;color:var(--mut)}
  .src-head em{color:var(--faint)}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
  @media(max-width:700px){.grid{grid-template-columns:1fr}}
  .card{display:flex;flex-direction:column;gap:14px;border:1px solid var(--bd);background:rgba(15,18,26,.92);border-radius:16px;padding:18px;text-decoration:none;color:var(--txt);transition:transform .18s,border-color .18s}
  .card:hover{transform:translateY(-2px);border-color:#3a435a}
  .card-top{display:flex;align-items:center;gap:12px}
  .card-top img{width:52px;height:52px;border-radius:99px;object-fit:cover;border:1px solid #30394d;box-shadow:0 0 0 2px rgba(232,75,39,.2)}
  .card-foot{display:flex;justify-content:space-between;border-top:1px solid rgba(34,40,54,.8);padding-top:12px;font-size:10.5px;color:var(--mut)}
  footer{border-top:1px solid rgba(34,40,54,.8);padding-top:16px;margin-top:34px;font-size:11px;color:var(--faint)}
  footer a{color:var(--faint);text-decoration:none} footer a:hover{color:var(--txt)}
</style>
</head>
<body>
<header class="wrap">
  <a class="brand" href="/"><img src="/icon-maskable-512.png" alt="logo"/><div>Airdrop<span>Tracker</span></div><span class="rust-tag">rust engine</span></a>
  <a class="btn-primary" style="padding:8px 18px;font-size:12px" href="/login">masuk →</a>
</header>
<main class="wrap" style="padding:28px 0">
  <div class="pill"><span class="dot"></span><span>__STATS__</span></div>
  <h1>Source buat lu <span>penggarap airdrop</span></h1>
  <p class="lead">daripada scroll tiga grup Telegram satu-satu cuma buat nyari update, link claim, atau info testnet yang udah ketumpuk, semua kita kumpulin rapi di satu tempat, tiap berita tetap nyambung ke pesan aslinya di Telegram, dan kalau lo butuh nyatet checklist &amp; streak harian cukup klik START sekali di bot resmi Telegram kita</p>
  <a class="btn-primary" href="/login">mulai sekarang →</a>
  <div class="src-head"><b>Sumber Telegram</b><em>hanya 3 grup ini yang diambil, chat lain gak pernah masuk</em></div>
  <div class="grid">
    <a class="card" href="https://t.me/airdropfind" target="_blank" rel="noopener"><div class="card-top"><img src="/groups/airdropfind.jpg" alt="Airdrop Finder"/><div><b>Airdrop Finder</b><div style="font-size:11px;color:var(--faint)">@airdropfind</div></div></div><div class="card-foot"><span>495.5K subs · global · harian</span><span style="color:#ff8467">buka ↗</span></div></a>
    <a class="card" href="https://t.me/airdropasc" target="_blank" rel="noopener"><div class="card-top"><img src="/groups/airdropasc.jpg" alt="AIRDROP ASC"/><div><b>AIRDROP ASC</b><div style="font-size:11px;color:var(--faint)">@airdropasc</div></div></div><div class="card-foot"><span>43.2K subs · kurasi · update</span><span style="color:#ff8467">buka ↗</span></div></a>
    <a class="card" href="https://t.me/bangpateng_airdrop" target="_blank" rel="noopener"><div class="card-top"><img src="/groups/bangpateng_airdrop.jpg" alt="BANG PATENG"/><div><b>BANG PATENG | AIRDROP</b><div style="font-size:11px;color:var(--faint)">@bangpateng_airdrop</div></div></div><div class="card-foot"><span>55.9K subs · id · sejak 2017</span><span style="color:#ff8467">buka ↗</span></div></a>
  </div>
</main>
<footer class="wrap">
  <span>airdroptracker · tanpa wallet, cukup telegram</span>
  <div style="display:flex;gap:16px"><a href="https://x.com/OxbfnoHome" target="_blank">x / @OxbfnoHome ↗</a><a href="https://github.com/oxbfnohom/airdrop-tracker" target="_blank">github ↗</a></div>
</footer>
</body>
</html>"#;

pub const LOGIN_HTML: &str = r#"<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Masuk Telegram · AirdropTracker Rust</title>
<link href="https://fonts.googleapis.com/css2?family=Anton&family=JetBrains+Mono:ital,wght@0,400;0,700;1,400&display=swap" rel="stylesheet"/>
<style>
  :root{color-scheme:dark;--bg:#07080c;--surf:#0f121a;--well:#0a0d14;--bd:#222836;--txt:#f3f5f8;--mut:#9aa4b5;--acc:#e84b27;--done:#22c55e}
  *{box-sizing:border-box}
  body{margin:0;min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:24px;background:radial-gradient(600px 320px at 50% 0%,rgba(232,75,39,.16),transparent 65%),var(--bg);color:var(--txt);font-family:'JetBrains Mono',monospace}
  h1{font-family:'Anton',Impact,sans-serif;font-size:clamp(2.4rem,5vw,3.4rem);margin:0;line-height:.98;text-transform:uppercase}
  h1 span{color:var(--acc)}
  .card{width:100%;max-width:440px;border:1px solid var(--bd);background:var(--surf);border-radius:18px;padding:22px;display:flex;flex-direction:column;gap:14px;box-shadow:0 24px 60px -20px rgba(0,0,0,.7)}
  .box{border:1px solid var(--bd);background:var(--well);border-radius:12px;padding:14px;font-size:12px;color:var(--mut);line-height:1.65}
  .btn{width:100%;min-height:44px;border:0;border-radius:11px;background:var(--acc);color:#fff;font-family:inherit;font-weight:700;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;text-decoration:none}
  .btn2{width:100%;min-height:38px;border:1px solid var(--bd);border-radius:10px;background:var(--well);color:var(--txt);font-family:inherit;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;text-decoration:none}
  .btn2.danger{border-color:rgba(239,68,68,.4);color:#fca5a5}
  .chips{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
  .chip{font-size:10.5px;color:var(--mut);border:1px solid var(--bd);background:var(--surf);padding:4px 10px;border-radius:99px;display:inline-flex;align-items:center;gap:6px}
  .dot{width:6px;height:6px;border-radius:99px;background:var(--done)}
  .grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  .stat{border:1px solid var(--bd);background:var(--well);border-radius:10px;padding:10px;text-align:center}
  .stat b{font-family:'Anton',sans-serif;font-size:22px;display:block;margin-top:2px}
  .links{display:flex;gap:14px;font-size:12px;color:var(--mut)} .links a{color:var(--mut);text-decoration:none} .links a:hover{color:var(--txt)}
</style>
</head>
<body>
  <img src="/icon-maskable-512.png" alt="logo" style="width:52px;height:52px;border-radius:14px"/>
  <h1>masuk <span>telegram</span></h1>
  <p style="margin:0;color:var(--mut);font-size:12.5px;text-align:center"><em>klik start sekali di bot resmi</em>, semua garapan langsung ke-track</p>
  <div class="chips"><span class="chip"><span class="dot"></span>tanpa wallet</span><span class="chip"><span class="dot"></span>tanpa bikin bot</span><span class="chip"><span class="dot"></span>1 klik start</span></div>
  <div class="card" id="box"><div class="box">memuat sesi…</div></div>
  <div class="links" id="footerLinks"><a href="/">← kembali</a><span>·</span><a href="/app">lanjut ke berita tanpa login →</a></div>
<script>
let pending=null, pollTimer=null;
async function loadAuth(){
  const a=await (await fetch('/api/auth/me')).json();
  const box=document.getElementById('box');
  const fl=document.getElementById('footerLinks');
  if(a.authenticated){
    fl.innerHTML='<a href="/">← kembali</a>';
    box.innerHTML=`
      <div style="display:flex;align-items:center;gap:12px"><img src="/icon-maskable-512.png" style="width:42px;height:42px;border-radius:11px"/><div><div style="font-family:Anton,sans-serif;font-size:26px;line-height:1">AKUN AKTIF</div><div style="font-size:11px;color:var(--mut);font-style:italic">${a.workspace.label}</div></div></div>
      <div class="grid3">
        <div class="stat"><small style="font-size:9.5px;color:#687386">GARAPAN</small><b>${a.stats.projects}</b></div>
        <div class="stat"><small style="font-size:9.5px;color:#687386">TASK</small><b style="color:#4ade80">${a.stats.tasks}</b></div>
        <div class="stat"><small style="font-size:9.5px;color:#687386">WALLET</small><b style="color:#ff8467">${a.stats.wallets}</b></div>
      </div>
      <a class="btn" href="/app">lanjutkan ke dashboard →</a>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button class="btn2" onclick="logout('one')">keluar</button>
        <button class="btn2 danger" onclick="logout('all')">putus semua</button>
      </div>`;
    return;
  }
  fl.innerHTML='<a href="/">← kembali</a><span>·</span><a href="/app">lanjut ke berita tanpa login →</a>';
  if(!pending){
    box.innerHTML=`
      <div style="display:flex;align-items:center;gap:12px"><img src="/icon-maskable-512.png" style="width:42px;height:42px;border-radius:11px"/><div><div style="font-family:Anton,sans-serif;font-size:26px;line-height:1">KONEK TELEGRAM</div><div style="font-size:11px;color:var(--mut);font-style:italic">tanpa wallet · tanpa bikin bot</div></div></div>
      <div class="box">klik tombol di bawah, lalu tekan <b style="color:#fff">START</b> sekali di bot resmi Telegram, akun lo <em>langsung terverifikasi</em> dan semua garapan ke-track otomatis di sana</div>
      <button class="btn" onclick="startLogin()">masuk dengan telegram</button>
      <div style="text-align:center;font-size:10px;color:#687386">gratis · tanpa konek wallet · tanpa password · pure Rust local</div>`;
  } else {
    box.innerHTML=`
      <div class="box"><b style="color:#fff">@${pending.botUsername}</b> · kode <b>${pending.code}</b><br>Klik tombol di bawah lalu tekan <b style="color:#fff">START</b> di Telegram</div>
      <a class="btn" href="${pending.deepLink}" target="_blank">buka @${pending.botUsername} & klik start ↗</a>
      <button class="btn2" onclick="pending=null;clearInterval(pollTimer);loadAuth()">batal</button>`;
  }
}
async function startLogin(){
  const d=await (await fetch('/api/auth/tg/start',{method:'POST'})).json();
  pending=d; loadAuth();
  pollTimer=setInterval(async()=>{
    if(!pending)return;
    const r=await (await fetch('/api/auth/tg/poll',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nonce:pending.nonce})})).json();
    if(r.verified){clearInterval(pollTimer);location.href='/app';}
  },1500);
}
async function logout(scope){
  await fetch('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope})});
  loadAuth();
}
loadAuth();
</script>
</body>
</html>"#;

pub const APP_HTML: &str = r#"<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>AirdropTracker · Dashboard Rust</title>
<link href="https://fonts.googleapis.com/css2?family=Anton&family=JetBrains+Mono:ital,wght@0,400;0,600;0,700;1,400&display=swap" rel="stylesheet"/>
<style>
  :root{color-scheme:dark;--bg:#07080c;--surf:#0f121a;--well:#0a0d14;--bd:#222836;--txt:#f3f5f8;--mut:#9aa4b5;--faint:#687386;--acc:#e84b27;--done:#22c55e}
  *{box-sizing:border-box}
  body{margin:0;background:radial-gradient(650px 360px at 0% 0%,rgba(232,75,39,.1),transparent 60%),var(--bg);color:var(--txt);font-family:'JetBrains Mono',monospace;min-height:100dvh;display:flex}
  aside{width:236px;flex-shrink:0;border-right:1px solid var(--bd);background:rgba(12,15,22,.96);padding:16px 12px;display:flex;flex-direction:column;justify-content:space-between;position:sticky;top:0;height:100dvh}
  @media(max-width:760px){body{flex-direction:column} aside{width:100%;height:auto;position:static;border-right:0;border-bottom:1px solid var(--bd)}}
  .brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--txt);font-family:'Anton',sans-serif;font-size:19px;margin-bottom:14px}
  .brand img{width:36px;height:36px;border-radius:10px} .brand span{color:var(--acc)}
  nav button{width:100%;display:flex;align-items:center;justify-content:space-between;border:1px solid transparent;background:none;color:var(--mut);padding:10px 12px;border-radius:11px;cursor:pointer;font-family:inherit;font-size:13px;margin-bottom:4px;text-align:left}
  nav button.active{background:rgba(232,75,39,.14);border-color:rgba(232,75,39,.4);color:#fff;font-weight:700}
  main{flex:1;padding:22px clamp(16px,3vw,34px);max-width:1200px;min-width:0}
  .top{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:18px}
  h1{font-family:'Anton',sans-serif;font-size:32px;margin:0;letter-spacing:.01em;text-transform:uppercase}
  .latency{font-size:11px;color:#4ade80;border:1px solid rgba(34,197,94,.3);background:rgba(34,197,94,.08);padding:5px 11px;border-radius:99px}
  .search{width:100%;max-width:460px;background:var(--well);border:1px solid var(--bd);color:var(--txt);padding:10px 14px;border-radius:11px;font-family:inherit;font-size:12.5px}
  .chips{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 18px}
  .chip{border:1px solid var(--bd);background:var(--surf);color:var(--mut);padding:6px 12px;border-radius:99px;font-size:11.5px;cursor:pointer;font-family:inherit}
  .chip.active{background:var(--acc);border-color:var(--acc);color:#fff;font-weight:700}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:12px}
  .card{border:1px solid var(--bd);background:var(--surf);border-radius:14px;padding:15px;display:flex;flex-direction:column;gap:8px}
  .card h3{margin:0;font-size:14px;line-height:1.4}
  .badges{display:flex;flex-wrap:wrap;gap:5px;font-size:10px}
  .b{border:1px solid var(--bd);background:var(--well);color:var(--mut);padding:2px 8px;border-radius:99px}
  .b.S{color:#ff8467;border-color:#e84b27;background:rgba(232,75,39,.12)} .b.A{color:#4ade80;border-color:#15803d;background:rgba(34,197,94,.1)}
  .card a{color:#ff8467;font-size:11.5px;text-decoration:none} .card a:hover{text-decoration:underline}
  .btn{border:1px solid var(--bd);background:var(--well);color:var(--txt);padding:7px 12px;border-radius:9px;cursor:pointer;font-family:inherit;font-size:11.5px}
  .btn.pri{background:var(--acc);border-color:var(--acc);color:#fff;font-weight:700}
  .task{display:flex;align-items:center;gap:8px;padding:7px 10px;border:1px solid var(--bd);background:var(--well);border-radius:9px;font-size:12px;cursor:pointer}
  .task.done{opacity:.65;text-decoration:line-through;border-color:rgba(34,197,94,.35)}
  .tip{margin-top:10px;font-size:10px;color:var(--faint);border:1px solid var(--bd);background:var(--well);padding:7px 10px;border-radius:10px;cursor:pointer;display:flex;justify-content:space-between}
  .social{position:fixed;right:16px;bottom:16px;display:flex;gap:8px;border:1px solid var(--bd);background:rgba(15,18,26,.92);padding:6px 10px;border-radius:99px;font-size:11px}
  .social a{color:var(--mut);text-decoration:none} .social a:hover{color:#fff}
</style>
</head>
<body>
<aside>
  <div>
    <a class="brand" href="/"><img src="/icon-maskable-512.png" alt="logo"/><div>Airdrop<span>Tracker</span></div></a>
    <nav>
      <button id="t-news" class="active" onclick="setTab('news')"><span>Berita</span></button>
      <button id="t-oppo" onclick="setTab('oppo')"><span>Peluang</span><span id="oppCount" style="font-size:11px;color:#ff8467">…</span></button>
      <button id="t-today" onclick="setTab('today')"><span>Garapan</span><span id="projCount" style="font-size:11px"></span></button>
      <button id="t-settings" onclick="setTab('settings')"><span>Setelan</span></button>
    </nav>
  </div>
  <div>
    <a href="/login" id="accCard" style="display:block;border:1px solid var(--bd);background:var(--well);padding:10px;border-radius:11px;text-decoration:none;color:var(--txt);font-size:11.5px">akun: …</a>
    <div class="tip" onclick="navigator.clipboard?.writeText('0x7fC9557570DB851A1463EeAB078AC6D137B3A075');this.lastChild.textContent='disalin ✓'"><span>🙏 Seikhlasnya</span><span>0x7fC9…A075</span></div>
  </div>
</aside>
<main>
  <div class="top"><h1 id="title">Berita</h1><span class="latency" id="lat">pure rust · ready</span></div>
  <div id="content"></div>
</main>
<div class="social"><a href="https://x.com/OxbfnoHome" target="_blank">X</a><span>·</span><a href="https://github.com/oxbfnohom/airdrop-tracker" target="_blank">GitHub</a></div>
<script>
let tab='news', auth=null, newsData=[], oppData=[], projData=[], q='', bucket='all', cat='all', tier='all';
const esc=s=>String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function bucketOf(day){
  const diff=(Date.now()-Date.parse((day||'2020-01-01')+'T00:00:00+07:00'))/86400000;
  if(diff<=1)return '24h'; if(diff<=7)return '7d'; if(diff<=30)return '30d'; if(diff<=90)return '90d'; return 'old';
}
async function timed(url){const t=performance.now();const r=await fetch(url);const d=await r.json();return{d,ms:(performance.now()-t).toFixed(1),cache:r.headers.get('x-rust-cache')||''};}
async function init(){
  const [a,p,n,o]=await Promise.all([timed('/api/auth/me'),timed('/api/projects'),timed('/api/news'),timed('/api/opportunities')]);
  auth=a.d; projData=p.d.projects||[]; newsData=n.d.items||[]; oppData=o.d.opportunities||[];
  document.getElementById('oppCount').textContent=oppData.length;
  document.getElementById('projCount').textContent=projData.length||'';
  document.getElementById('accCard').innerHTML=auth.authenticated?`<b>${esc(auth.workspace.label)}</b><br><span style="color:#4ade80">● terkoneksi</span>`:`<b>Masuk Telegram</b><br><span style="color:#9aa4b5">1 klik START →</span>`;
  document.getElementById('lat').textContent=`rust · news ${n.ms}ms · opp ${o.ms}ms`;
  render();
}
function setTab(t){tab=t;['news','oppo','today','settings'].forEach(k=>document.getElementById('t-'+k).classList.toggle('active',k===t));document.getElementById('title').textContent={news:'Berita',oppo:'Peluang',today:'Garapan',settings:'Setelan'}[t];render();}
function render(){
  const el=document.getElementById('content');
  if(tab==='news'){
    let list=newsData.filter(n=>(!q||(n.title+' '+n.body+' '+n.source).toLowerCase().includes(q.toLowerCase()))&&(bucket==='all'||bucketOf(n.day)===bucket)&&(cat==='all'||n.category===cat));
    el.innerHTML=`<input class="search" placeholder="Cari berita, project, atau grup…" value="${esc(q)}" oninput="q=this.value;render()"/>
    <div class="chips">${[['all','Semua'],['24h','24 jam'],['7d','1 minggu'],['30d','1 bulan'],['90d','3 bulan']].map(([k,l])=>`<button class="chip ${bucket===k?'active':''}" onclick="bucket='${k}';render()">${l}</button>`).join('')}</div>
    <div style="font-size:11px;color:#687386;margin-bottom:10px">Menampilkan ${Math.min(30,list.length)} dari ${list.length} berita</div>
    <div class="grid">${list.slice(0,30).map(n=>`<div class="card"><div class="badges"><span class="b">${esc(n.category)}</span><span class="b">${esc(n.day)}</span>${n.important?'<span class="b S">penting</span>':''}</div><h3><a style="color:#fff" href="${esc(n.action_url||n.url)}" target="_blank">${esc(n.title)}</a></h3><div style="font-size:11.5px;color:var(--mut);line-height:1.5">${esc((n.body||'').slice(0,150))}</div><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:auto">${(n.sources||[]).map(s=>`<a href="${esc(s.link)}" target="_blank">${esc(s.group)} ↗</a>`).join('')}</div></div>`).join('')}</div>`;
  } else if(tab==='oppo'){
    let list=oppData.filter(o=>(!q||(o.name+' '+o.title).toLowerCase().includes(q.toLowerCase()))&&(tier==='all'||o.tier===tier));
    el.innerHTML=`<input class="search" placeholder="Cari peluang airdrop…" value="${esc(q)}" oninput="q=this.value;render()"/>
    <div class="chips">${['all','S','A','B','C'].map(t=>`<button class="chip ${tier===t?'active':''}" onclick="tier='${t}';render()">${t==='all'?'Semua':'Tier '+t}</button>`).join('')}</div>
    <div class="grid">${list.slice(0,32).map(o=>`<div class="card"><div class="badges"><span class="b ${o.tier}">TIER ${o.tier}</span><span class="b">${esc(o.questType)}</span><span class="b">${o.tgReplies} komen</span></div><h3>${esc(o.name)}</h3><div style="font-size:11.5px;color:var(--mut)">${esc(o.tierReason)}</div><div style="display:flex;gap:6px;margin-top:auto">${o.url?`<a class="btn" href="${esc(o.url)}" target="_blank">Situs ↗</a>`:''}<button class="btn pri" onclick="actOpp(${o.ids[0]},'adopt')">Garap</button><button class="btn" onclick="actOpp(${o.ids[0]},'dismiss')">Skip</button></div></div>`).join('')}</div>`;
  } else if(tab==='today'){
    if(!auth.authenticated){el.innerHTML=`<div class="card"><h3>Masuk dulu biar garapan & streak ke-track</h3><a class="btn pri" style="width:fit-content" href="/login">masuk dengan telegram →</a></div>`;return;}
    el.innerHTML=`<form onsubmit="addProj(event)" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px"><input class="search" id="pn" placeholder="Nama project baru…" required/><input class="search" id="pu" placeholder="URL project (opsional)"/><button class="btn pri">+ Tambah</button></form>
    <div class="grid">${projData.map(p=>`<div class="card"><div style="display:flex;justify-content:space-between"><h3>${esc(p.name)}</h3><button class="btn" onclick="delProj(${p.id})">hapus</button></div><div class="badges"><span class="b">${esc(p.category)}</span></div>${p.tasks.map(t=>`<div class="task ${t.doneToday?'done':''}" onclick="toggleTask(${t.id})"><span>${t.doneToday?'✓':'○'}</span><span>${esc(t.title)}</span></div>`).join('')}</div>`).join('')||'<div class="card">Belum ada garapan aktif, tambah atau ambil dari tab Peluang</div>'}</div>`;
  } else {
    el.innerHTML=`<div class="card" style="max-width:540px"><h3>Setelan & Engine Info</h3><div style="font-size:12px;color:var(--mut);line-height:1.7">Engine: <b style="color:#4ade80">Pure Rust (hyper + tokio + rusqlite)</b><br>Sumber Telegram: 3 grup terkunci (Airdrop Finder, AIRDROP ASC, BANG PATENG)<br>Mode DB: isolated local copy (aman gak ganggu VPS live)</div>${auth.authenticated?`<button class="btn" onclick="fetch('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{\"scope\":\"one\"}'}).then(()=>init())">Keluar sesi</button>`:`<a class="btn pri" style="width:fit-content" href="/login">Masuk Telegram →</a>`}</div>`;
  }
}
async function actOpp(id,action){
  const r=await fetch(`/api/opportunities/${id}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})});
  if(r.status===401){location.href='/login';return;}
  init();
}
async function addProj(e){
  e.preventDefault();
  await fetch('/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:document.getElementById('pn').value,url:document.getElementById('pu').value})});
  init();
}
async function toggleTask(id){await fetch(`/api/tasks/${id}/toggle`,{method:'POST'});init();}
async function delProj(id){await fetch(`/api/projects/${id}`,{method:'DELETE'});init();}
init();
</script>
</body>
</html>"#;
