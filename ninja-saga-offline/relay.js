'use strict';
// Plays the game on this computer only. Starts the game's own server, and
// passes its files on with every web address inside them replaced.
// The replacements are exactly as long as the originals, so the files stay valid.
// Nothing on disk is changed except the server's own save and log files.
const http = require('http'), net = require('net'), zlib = require('zlib'), path = require('path'), fs = require('fs');
const { spawn } = require('child_process'), bridge = require('./bridge.js'), items = require('./new-items.js'), windows = require('./windows.js'), studio = require('../studio/server.js');

const GAME = process.env.GAME || path.join(__dirname, '..', 'KodaAsset');
const PORT = Number(process.env.PORT || 8090), BACK = Number(process.env.BACK || 8080), HOME = `http://127.0.0.1:${PORT}/`;
const KEEP = /^(ns\.adobe\.com|(www\.)?adobe\.com|(www\.)?w3\.org|purl\.org|(www\.)?iec\.ch|127\.0\.0\.1.*|localhost)$/i;
const dead = n => n > 8 ? 'x'.repeat(n - 8) + '.invalid' : '0'.repeat(n);

function local(body, HOME) {
  let s = body.toString('latin1');
  s = s.replace(/https:\/\/(cdn|amf)\.ninjasaga\.cc\//g, m => HOME.padEnd(m.length, '/'));
  // Opened from this computer, the game uses its developers' test addresses. Those come here too.
  s = s.replace(/https:\/\/localhost\/Ninja%20Saga\/web\/(?!graph)/g, m => HOME.padEnd(m.length - 4, '/') + 'cdn/');
  s = s.replace(/https:\/\/localhost\/(?:Ninja%20Saga\/engine\/server\/php|NinjaSaga\/web)\//g, m => HOME.padEnd(m.length, '/'));
  s = s.replace(/((?:https?|xmlsocket):\/\/)([A-Za-z0-9.\-]+)/g, (m, p, h) => KEEP.test(h) || m === HOME.split(':').slice(0, 2).join(':').replace(/\/$/, '') ? m : p + dead(h.length));
  s = s.replace(/(?:[a-z0-9\-]+\.)*ninjasaga\.(?:cc|com)(?![A-Za-z0-9_])/g, m => dead(m.length));
  return Buffer.from(s, 'latin1');
}
function rewrite(b, home = HOME) {
  const sig = b.toString('latin1', 0, 3);
  if (sig !== 'CWS' && sig !== 'FWS') return b;
  const raw = sig === 'CWS' ? zlib.inflateSync(b.subarray(8)) : b.subarray(8), out = local(raw, home);
  if (out.length !== raw.length) throw new Error('length changed');
  const head = Buffer.from(b.subarray(0, 8)); head.write('FWS', 0, 'latin1');
  return Buffer.concat([head, out]);
}
// How fights work: the two shortcuts built into CharacterBase.updateHP are blanked out in the copy that is sent
const FIGHTS = { easy: 'Easy: one hit kills', real: 'Real damage, you cannot be hurt', normal: 'Normal: both sides take damage' };
const FIGHTS_FILE = process.env.FIGHTS_FILE || path.join(__dirname, 'fights.txt');
const fights = () => { try { const m = fs.readFileSync(FIGHTS_FILE, 'utf8').trim(); return FIGHTS[m] ? m : 'easy'; } catch { return 'easy'; } };
const SHORTCUTS = /\xd0\x66([\s\S]{2})\xd0\x66[\s\S]{2}\x14\x09\x00\x00\xd1\x24\x00\x0c\x02\x00\x00\xd2\x48(\xd0\x66\1\xd0\x66[\s\S]{2}\x14\x17\x00\x00\xd1\x24\x00\x0c\x10\x00\x00\xd0\x60[\s\S]{7}\x4f[\s\S]{2}\x02\x24\x00\x48)/g;
function setFights(swf, mode) {
  if (mode === 'easy') return swf;
  const s = swf.toString('latin1'), found = [...s.matchAll(SHORTCUTS)];
  if (found.length !== 1) throw new Error('fight shortcuts found ' + found.length + ' times');
  const all = found[0][0], hit = found[0][2], out = Buffer.from(swf), at = found[0].index;
  out.fill(2, mode === 'normal' ? at : at + all.length - hit.length, at + all.length);
  return out;
}
// Five bosses are listed as three bodies in one, but this version of the game has only one of the three and the fight
// stops. Here they count as one body: in the game's table their "limb" goes from 3 to 1.
const LIMBS = ['enemy501', 'enemy533', 'enemy546', 'enemy561', 'enemy570'];
function fixParts(swf) {
  const out = Buffer.from(swf), num = n => { const o = []; do { o.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return Buffer.from(o); };
  const text = i => { let p = i, n = 0, s = 0, c; do { c = out[p++]; n |= (c & 127) << s; s += 7; } while (c & 128); return [p, n >>> 0]; };
  let i = 8 + ((5 + 4 * (out[8] >> 3) + 7) >> 3) + 4, done = 0;
  while (i < out.length) {
    const h = out.readUInt16LE(i); let l = h & 63; i += 2; if (l === 63) { l = out.readUInt32LE(i); i += 4; }
    if (h >> 6 === 82) {
      let p = i + 4, n, L; while (out[p++]); p += 4;
      for (let k = 0; k < 2; k++) { [p, n] = text(p); while (--n > 0) [p] = text(p); }
      [p, n] = text(p); if (n) p += 8 * (n - 1);
      const ids = {}; [p, n] = text(p);
      for (let k = 1; k < n; k++) { [p, L] = text(p); if (L < 9) ids[out.toString('latin1', p, p + L)] = k; p += L; }
      const push = s => Buffer.concat([Buffer.from([0x2c]), num(ids[s])]), end = i + l;
      if (ids.limb) for (const e of LIMBS) if (ids[e]) for (let at = p; (at = out.indexOf(push(e), at + 1)) >= 0 && at < end;) {
        const k = out.indexOf(Buffer.concat([push('limb'), Buffer.from([0x24, 3])]), at);
        if (k > at && k < at + 400) { out[k + push('limb').length + 1] = 1; done++; break; }
      }
    }
    i += l; if (!(h >> 6)) break;
  }
  console.log('bosses counted as one body: ' + done + ' of ' + LIMBS.length); return out;
}
// Two event windows are taller than the screen, so their Battle button cannot be seen. The game only makes them
// smaller in its desktop version; here it always does.
const TALL = /\x12\x09\x00\x00(?=\xd0\x66[\s\S]{2}\x2f[\s\S]\x61[\s\S]{2})/g;
const fitScreen = swf => { const out = Buffer.from(swf); for (const m of swf.toString('latin1').matchAll(TALL)) out.set([0x29, 2, 2, 2], m.index); return out; };
module.exports = { rewrite, setFights, fixParts, fitScreen };
if (require.main !== module) return;

const WEB = process.argv.includes('--web');
let server = null;
function startServer() {
  const s = server = spawn(process.execPath, ['index.js'], { cwd: path.join(GAME, 'server'), stdio: 'ignore', windowsHide: true });
  s.on('exit', c => { if (s !== server) return; console.log('The game server stopped, code', c, '(is port ' + BACK + ' in use?)'); process.exit(1); });
}
if (!process.env.BACK || process.env.OWN) startServer();
// The server keeps the save in memory, so it is stopped while the save file changes
const { DO, apply, ELEMENTS } = require('./reset');
const EVENTS = [["Shisui's Susanoo: buy the 3 versions", 'academy'], ['Halloween', 'Halloween_2016'], ['Halloween monsters', 'Halloween_battle_2016'], ['Tengu Goblin', 'kage_battle'], ['Kage Apprenticeship', 'kage_menu'], ['Level 80 story missions', 'Panel_80level_mission_map'],
  ["Mother's Day: Blossom Spirit", 'Panel_MothersDay2016_special_enemy'], ['Sunflower Monster', 'Panel_FathersDay2016_special_enemy'], ["Father's Day", 'Popup_FatherDay_Event_2015_Menu'], ["Father's Day package", 'Popup_fatherday_2017_menu'],
  ["Children's Day", 'childrenday_mainmenu_2018'], ["Genzu's Chronicles", 'genzu_chronicles'], ['Wishing Tree', 'Panel_Sixth_Anniversary_2015_wishing_tree'], ['Lucky Spin', 'Popup_LuckyDraw_2014', 'LuckyRoulette2014'],
  ['Six-Element Gauntlet', 'Popup_Gauntlet_menu'], ['Mysterious Merchant', 'limited_package_store_2018', 'LimitSkill2018'], ['Easter', 'Popup_Easter_2015_Menu'], ['Easter jutsu: Rabbit Boxing', 'Popup_skill787_2017_Package', 'Easter2017SkillPackage2'],
  ["Valentine's Day", 'Panel_ValentinesDay_2016_Menu'], ['Sakura', 'Popup_Sakura_Event_2016_Menu'], ['Olympic Event', '3rd_ann_menu'], ['Soccer Fever', 'soccerfever_mainmenu_2018'], ['Battle Soul package', 'Popup_IronManPackage_2019_Menu'], ['Iron Patriot package', 'Popup_IronManPackage_2019_Menu2'],
  ['Phantom Impulse jutsu', 'popup_phantom_impulse_skill_2019', 'SpecialTraining2019'], ['Soul Impulse jutsu', 'Popup_skill701_2019_Package', 'Skill701_Package2']];
let pause = null, running = 0; const open = new Set();
function reset(req, res) {
  const pick = [...new Set((new URL(req.url, HOME).searchParams.get('pick') || '').match(/\d+/g) || [])].filter(x => DO[x]);
  const el = (new URL(req.url, HOME).searchParams.get('elements') || '').split(',').filter(x => ELEMENTS.includes(x)), elements = el.length >= 1 && el.length <= 3 ? el : null;
  if (req.method !== 'POST' || req.headers['x-game'] !== '1' || !server || !(pick.length || elements)) { res.writeHead(403); return res.end(); }
  const old = server; server = null;
  // The game may ask for something in the meantime: running requests are finished first, new ones wait until the server is back
  let go; pause = new Promise(ok => { go = ok; }); const since = Date.now();
  old.once('exit', () => {
    let text; try { text = apply(pick, elements).join('; '); } catch (e) { text = ''; console.log('Reset failed:', e.message); }
    startServer(); const done = () => { pause = null; go(); res.writeHead(text ? 200 : 500); res.end(text); };
    const look = () => { const c = net.connect(BACK, '127.0.0.1'); c.once('connect', () => { c.destroy(); done(); }); c.once('error', () => Date.now() - since > 15000 ? done() : setTimeout(look, 60)); }; look();
  });
  if (process.env.RLOG) { console.log('reset waits for', [...open]); res.once('close', () => console.log('reset took', Date.now() - since, 'ms')); }
  const stop = () => running && Date.now() - since < 4000 ? setTimeout(stop, 30) : old.kill(); stop();
}
process.on('exit', () => server?.kill());
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(0));

// The browser version: Ruffle, an open-source Flash player, in a page of this computer
const TYPES = { '.js': 'text/javascript', '.wasm': 'application/wasm' };
const page = () => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><title>Offline game</title>
<style>html,body{margin:0;height:100%;background:#111;overflow:hidden}#b{height:30px;display:flex;gap:8px;align-items:center;padding:0 8px;font:14px system-ui;color:#ddd}#b button,#b select{font:inherit;background:#2b2b2b;color:#eee;border:1px solid #555;border-radius:4px;padding:2px 10px}#g{width:100vw;height:calc(100vh - 30px)}#g:fullscreen{height:100vh}#g{position:relative}#snow{position:absolute;inset:0;z-index:3;width:100%;height:100%;pointer-events:none}#ask{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;background:#000a;font:17px system-ui;color:#eee}#ask[hidden]{display:none}#ask>div{background:#1d1d1d;border:1px solid #555;border-radius:8px;padding:18px 20px;margin:12px;max-width:380px}#ask p{margin:0 0 12px}#w{color:#aaa;font-size:14px}#ask button{font:inherit;min-height:44px;min-width:110px;margin-right:10px;border-radius:6px;border:1px solid #666;background:#2b2b2b;color:#eee}#yes{background:#a33!important}#pick{display:grid;gap:8px;margin-bottom:12px;max-height:60vh;overflow:auto}#pick[hidden]{display:none}#pick button[aria-pressed=true]{background:#2c6e35;border-color:#6c6}#pick button{margin:0;width:100%;text-align:left;padding:0 12px}#g{touch-action:none}@media(max-width:700px){body{display:flex;flex-direction:column;height:100dvh}#b{height:auto;flex-wrap:wrap;padding:6px 8px}#b select{flex:1 1 40%;min-width:0;max-width:100%}#b button,#b select{min-height:40px;font-size:16px}#g{flex:1;height:auto;min-height:0}}@media(max-height:500px){#b{position:fixed;z-index:2;left:0;top:0;width:88px;flex-direction:column;align-items:stretch;flex-wrap:nowrap;padding:6px}#b button,#b select{width:76px;min-height:40px;padding:2px 4px;font-size:16px}#t{font-size:12px}#g{height:100dvh}}</style>
<div id="b"><select id="r" aria-label="Reset"><option value="">Reset…</option>${Object.entries(DO).filter(([k]) => k < 7).map(([k, v]) => '<option value="' + k + '">' + v[0] + '</option>').join('')}</select><button id="y" hidden>Yes, reset it</button><select id="m" aria-label="Fights">${Object.entries(FIGHTS).map(([k, v]) => '<option value="' + k + '"' + (k === fights() ? ' selected' : '') + '>' + v + '</option>').join('')}</select><button id="ny">New Year</button><button id="ev">Events</button><button id="n" aria-pressed="true">Snow</button><button id="st">Studio</button><button id="f">Full screen</button><span id="t"></span></div><div id="g"><canvas id="snow" aria-hidden="true"></canvas><div id="ask" role="alertdialog" aria-labelledby="q" hidden><div><p id="q"></p><p id="w">Your character is updated right away.</p><div id="pick" hidden></div><button id="yes">Reset</button><button id="no">Cancel</button></div></div></div>
<script>window.RufflePlayer={config:{autoplay:'on',unmuteOverlay:'hidden',letterbox:'on',logLevel:'${process.env.RLOG || 'error'}',scale:'showAll',maxExecutionDuration:60,openUrlMode:'deny',allowNetworking:'all',allowScriptAccess:true,splashScreen:false}}</script>
<script>{const f=window.fetch;window.fetch=function(a,b){const u=a&&a.url||String(a);let at=u.indexOf('/ask-reset?kind=');if(at>=0)return window.askReset(u.slice(at+16)).then(t=>new Response(t));at=u.indexOf('/missing?name=');if(at>=0){window.missing(u.slice(at+14));return Promise.resolve(new Response('ok'))}return f.call(this,a,b)}}</script>
<script>// Ruffle asks for memory in steps of 64 KB and each step takes milliseconds: entering the village froze for about 9 seconds.
// Here it gets one large block at the start, and another when that is used up. Memory that is not used yet costs almost nothing.
{const MB=1048576,first=matchMedia('(pointer:coarse)').matches?160:512,more=192;let x,size=0;
const reserve=mb=>{try{const n=mb*MB,at=x.__wbindgen_malloc(n,1);x.__wbindgen_free(at,n,1)}catch(e){console.warn('memory not reserved',e)}size=x.memory.buffer.byteLength};
const use=r=>{const e=(r.instance||r).exports;if(!x&&e&&e.memory&&e.__wbindgen_malloc){x=e;setTimeout(()=>{reserve(first);setInterval(()=>{if(x.memory.buffer.byteLength>size)reserve(more)},200)})}return r};
for(const k of['instantiate','instantiateStreaming']){const f=WebAssembly[k];WebAssembly[k]=function(...a){return f.apply(this,a).then(use)}}}</script>
<script src="/ruffle/ruffle.js"></script>
<script>const p=window.RufflePlayer.newest().createPlayer();p.style.cssText='width:100%;height:100%';document.getElementById('g').prepend(p);
p.ruffle().load({url:'/koda.swf?fb_uid=1%26fb_name=Player%26time=0&nocache='+Date.now()});
const $=i=>document.getElementById(i);if($('g').requestFullscreen)$('f').onclick=()=>$('g').requestFullscreen();else $('f').hidden=true;
{const c=$('snow'),x=c.getContext('2d');let on=localStorage.snow!=='off'&&!matchMedia('(prefers-reduced-motion:reduce)').matches,last=0,flakes=[];
const size=()=>{c.width=c.clientWidth;c.height=c.clientHeight;flakes=Array.from({length:Math.min(70,Math.round(c.width/11))},()=>({x:Math.random()*c.width,y:Math.random()*c.height,r:1+Math.random()*2.4,v:14+Math.random()*34,p:Math.random()*6}))};
const draw=t=>{if(!on)return;requestAnimationFrame(draw);if(t-last<40)return;const d=Math.min(.1,(t-last)/1000);last=t;x.clearRect(0,0,c.width,c.height);x.fillStyle='#fffd';x.beginPath();for(const f of flakes){f.y+=f.v*d;f.x+=Math.sin(t/1400+f.p)*10*d;if(f.y>c.height+4){f.y=-4;f.x=Math.random()*c.width}x.moveTo(f.x+f.r,f.y);x.arc(f.x,f.y,f.r,0,7)}x.fill()};
const show=()=>{$('n').setAttribute('aria-pressed',on);$('n').textContent=on?'Snow: on':'Snow: off';x.clearRect(0,0,c.width,c.height);if(on)requestAnimationFrame(draw)};
addEventListener('resize',size);new ResizeObserver(size).observe(c);size();show();$('n').onclick=()=>{on=!on;localStorage.snow=on?'on':'off';show()}}
$('m').onchange=async()=>{const a=await fetch('/fights?mode='+$('m').value,{method:'POST',headers:{'x-game':'1'}}).catch(()=>0);$('t').textContent=a.ok?'Reload the page to use this.':'That did not work.'};
const doReset=async(pick,say)=>{say('Resetting…');const a=await fetch('/reset?pick='+pick,{method:'POST',headers:{'x-game':'1'}}).catch(()=>0);if(!a.ok)say('That did not work. Nothing was changed.');else if(playing())p.refresh();return a.ok};
const playing=()=>{try{return /^(map|panel)/i.test(p.place())}catch(e){return false}};
window.askReset=kind=>new Promise(tell=>{const s=/senjutsu/i.test(kind)?[1,'Reset your senjutsu? You can choose Toad or Snake again, with all your points back.']:/blood|talent/i.test(kind)?[2,'Reset your talents? You get all your talent points back.']:/academy/i.test(kind)?[0,'Choose up to 3 elements for your ninjutsu. You get all their jutsu. The others are put aside, and you can switch back any time.']:[4,'Take off all your equipped jutsu? You keep every jutsu you have learned.'];
const list=$('pick');list.replaceChildren();list.hidden=!!s[0];
let want=null;if(!s[0]){want=[];const add=(t,f)=>{const b=document.createElement('button');b.textContent=t;b.onclick=()=>f(b);list.append(b)};
for(const e of ['wind','fire','lightning','earth','water'])add(e[0].toUpperCase()+e.slice(1),b=>{const at=want.indexOf(e);if(at>=0)want.splice(at,1);else if(want.length<3)want.push(e);else return;b.setAttribute('aria-pressed',at<0);$('yes').hidden=!want.length});
add('Only reset my element points',()=>{want=null;s[0]=3;list.hidden=true;$('q').textContent='Get all your element points back to spend again?';$('yes').hidden=false})}
$('q').textContent=s[1];$('w').hidden=false;$('yes').hidden=!s[0];$('ask').hidden=false;$('no').onclick=()=>{$('ask').hidden=true;tell('no')};$('yes').onclick=async()=>{$('yes').hidden=true;$('w').hidden=true;list.hidden=true;if(await doReset((s[0]||'')+(want?'&elements='+want:''),t=>$('q').textContent=t)){$('ask').hidden=true;tell('ok')}}});
$('r').onchange=()=>{$('y').hidden=!$('r').value;$('t').textContent=''};
$('y').onclick=async()=>{$('y').disabled=true;const ok=await doReset($('r').value,t=>$('t').textContent=t);$('y').disabled=false;if(ok){$('t').textContent=playing()?'Done.':'Done. You see it after you choose your character.';$('y').hidden=true;$('r').value=''}};
const EVENTS=${JSON.stringify(EVENTS)};
const menu=(title,text,buttons)=>{const list=$('pick');list.replaceChildren();list.hidden=false;$('q').textContent=title;$('w').textContent=text;$('w').hidden=!text;$('yes').hidden=true;$('no').textContent='Close';$('no').onclick=()=>{$('ask').hidden=true;$('no').textContent='Cancel'};
for(const [t,f] of buttons){const b=document.createElement('button');b.textContent=t;b.onclick=f;list.append(b)}$('ask').hidden=false};
const go=(w,c)=>{if(!playing())return menu('First go to the village','Choose your character and finish your fight, then open this again.',[]);$('ask').hidden=true;$('no').textContent='Cancel';p.openEvent(w,c?'ninjasaga.linkage.'+c:'')};
const events=()=>menu('Events','All events in the game files, open all year.',EVENTS.map(([t,w,c])=>[t,w==='academy'?susanoo:()=>go(w,c)]));
const susanoo=()=>menu('Shisui\\'s Susanoo','Three versions, for sale in the Academy under Taijutsu. Jade Skeleton, 500 tokens: +65% damage, blows make the enemy bleed. Emerald Warrior, 1,000 tokens: +70% damage, 70% less damage taken, blows heal you and can stun. Perfect Susanoo, 2,000 tokens: +80% damage, 80% less damage taken, blows take 10% of the enemy HP and can remove its good effects.',[['Open the Academy',()=>go('academy')]]);
const newYear=()=>menu('Happy New Year 2027!','Fight the four winter bosses on the first page of the Eudemon Garden: 120,000 XP, 200,000 gold and the new gear.',[['Buy Shisui\\'s Susanoo (3 versions)',susanoo],['Get my New Year gifts',async()=>{if(!playing())return go();const ok=await doReset(7,t=>$('q').textContent=t);if(ok)menu('Your gifts are here','The Frost Blade 2027, Emerald New Year Armor and Nine Tails of Ice are under Gear. You also got 1,000,000 gold.',[])}],['Wear the New Year outfit',async()=>{if(!playing())return go();const ok=await doReset(8,t=>$('q').textContent=t);if(ok)menu('You are wearing it now','Your old gear is still in the Gear menu.',[])}],['Fight the winter bosses',()=>go('hunting_house')]]);
$('st').onclick=()=>open('/studio/','studio');$('ev').onclick=events;$('ny').onclick=newYear;
window.missing=n=>/newyear/i.test(n)?newYear():menu('This part is not in the game files','The files you have never included this window, so it cannot be opened. The other events work.',[['Show all events',events]]);</script></html>`;
function browser(req, res) {
  const u = req.url.split('?')[0], m = /^\/ruffle\/([\w.\-]+)$/.exec(u), f = m && path.join(__dirname, 'ruffle', m[1]);
  if (req.method !== 'GET' || (u !== '/' && !(f && fs.existsSync(f)))) return false;
  res.writeHead(200, { 'Content-Type': f ? TYPES[path.extname(f)] || 'text/plain' : 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(f ? fs.readFileSync(f) : page());
  return true;
}

const handle = home => async (req, res) => {
  // Only pages opened from this address may talk to the game
  if (req.headers.host !== home.slice(7, -1)) { res.writeHead(403); return res.end(); }
  if (home !== HOME && !allowed(req, res)) return;
  if (req.url.startsWith('/reset?')) return reset(req, res);
  if (req.url.startsWith('/fights?')) {
    const m = new URL(req.url, HOME).searchParams.get('mode');
    if (req.method !== 'POST' || req.headers['x-game'] !== '1' || !FIGHTS[m]) { res.writeHead(403); return res.end(); }
    fs.writeFileSync(FIGHTS_FILE, m); res.writeHead(200); return res.end();
  }
  if (browser(req, res)) return;
  if (/^\/studio(\/|$|\?)/.test(req.url)) { if (home !== HOME) { res.writeHead(403); return res.end(); } return studio(req, res, path.join(process.env.WEB || path.join(GAME, 'web'), 'cdn', 'swf', 'latest', 'swf'), items.file); }
  const inside = /\/swf\/latest\/swf\/([a-z]+\/[\w.\-]+\.swf)/.exec(req.url), FOLDER = path.join(process.env.WEB || path.join(GAME, 'web'), 'cdn', 'swf', 'latest', 'swf');
  if (inside && req.method === 'GET') {
    const panel = /^panels\/([\w\-]+)\.swf$/.exec(inside[1]), own = items.file(inside[1], FOLDER) || (panel && panel[1] === 'popup_reset_skill' ? windows.resetWindow() : null) || (panel && !fs.existsSync(path.join(FOLDER, inside[1])) ? windows.missingWindow(panel[1]) : null);
    if (own) { res.writeHead(200, { 'Content-Type': 'application/x-shockwave-flash', 'Content-Length': own.length, 'Cache-Control': 'no-store' }); return res.end(own); }
  }
  if (pause) await pause;
  running++; open.add(req.url); res.once('close', () => { running--; open.delete(req.url); });
  const up = http.request({ host: '127.0.0.1', port: BACK, method: req.method, path: req.url, headers: req.headers }, r => {
    const parts = [];
    r.on('data', c => parts.push(c));
    r.on('end', () => {
      let body = Buffer.concat(parts);
      try { if (req.method === 'GET') body = rewrite(body, home); if (/\/code_library\.swf/.test(req.url) && r.statusCode === 200) body = items.strike(setFights(body, fights())); if (/\/data_library_en\.swf/.test(req.url) && r.statusCode === 200) body = items.table(fixParts(body)); if (/\/skill_icon_\d+-\d+\.swf/.test(req.url) && r.statusCode === 200) body = items.icons(body, req.url); if (/^\/koda\.swf/.test(req.url) && r.statusCode === 200) body = bridge(body); if (/_special_enemy\.swf/.test(req.url) && r.statusCode === 200) body = fitScreen(body); }
      catch (e) { console.log('blocked', req.url, e.message); res.writeHead(502); return res.end(); }
      const h = { ...r.headers, 'content-length': body.length }; delete h['transfer-encoding']; if (/code_library/.test(req.url)) h['cache-control'] = 'no-store';
      res.writeHead(r.statusCode, h); res.end(body);
    });
  });
  up.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(up);
};

// Playing from a phone on the same Wi-Fi. The link holds a secret; without it nothing is answered.
// The address must be short enough to fit inside the game files, so it uses port 80.
const KEY_FILE = path.join(__dirname, 'phone-key.txt');
let KEY = '';
function allowed(req, res) {
  const crypto = require('crypto'), same = v => { const a = Buffer.from(String(v || '')), b = Buffer.from(KEY); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const u = new URL(req.url.replace(/^\/+/, '/'), HOME);
  if (u.pathname === '/' && same(u.searchParams.get('k'))) {
    res.writeHead(302, { 'Set-Cookie': 'k=' + KEY + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000', Location: '/' }); res.end(); return false;
  }
  if (same((/(?:^|;\s*)k=([^;]*)/.exec(req.headers.cookie || '') || [])[1])) return true;
  res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Open the full link, with the part after ?k='); return false;
}
if (process.argv.includes('--phone')) {
  const crypto = require('crypto'), os = require('os'), port = Number(process.env.PHONE_PORT || 80);
  try { KEY = fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch {}
  if (!/^[a-z0-9]{12}$/.test(KEY)) { KEY = Array.from(crypto.randomBytes(12), x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join(''); fs.writeFileSync(KEY_FILE, KEY); }
  const ip = Object.entries(os.networkInterfaces()).filter(([n]) => !/vethernet|wsl|docker|virtual|vmware|vpn|tailscale/i.test(n)).flatMap(([, a]) => a).find(a => a.family === 'IPv4' && !a.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))?.address;
  if (!ip) console.log('Phone: no home network found.');
  else {
    const home = 'http://' + ip + (port === 80 ? '' : ':' + port) + '/';
    http.createServer(handle(home)).on('error', e => console.log('Phone: could not start,', e.message))
      .listen(port, ip, () => console.log('On your phone, on the same Wi-Fi, open ' + home + '?k=' + KEY));
  }
}

http.createServer(handle(HOME)).listen(PORT, '127.0.0.1', () => {
  const player = path.join(GAME, 'flashplayer_32_sa_debug.exe');
  const url = HOME + 'koda.swf?fb_uid=1%26fb_name=Player%26time=0&nocache=' + Date.now();
  console.log('Running. Close the game window to stop.');
  if (WEB) { console.log('Open ' + HOME + ' in your browser. Close this window to stop.'); if (!process.env.BACK && !process.argv.includes('--no-open')) setTimeout(() => spawn('cmd', ['/c', 'start', '', HOME], { stdio: 'ignore' }), 1500); return; }
  if (process.argv.includes('--no-player') || !fs.existsSync(player)) return console.log(url);
  setTimeout(() => spawn(player, [url], { stdio: 'ignore' }).on('exit', () => process.exit(0)), 1500);
});
