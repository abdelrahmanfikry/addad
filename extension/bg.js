importScripts('fake.js');
/* عدّاد: بيعدّ حجم اللي نزل واترفع لكل موقع. المحفوظ: اسم الموقع وعدد البايتات لكل يوم، على الجهاز بس.
 * الموقع = الصفحة اللي إنت فاتحها، مش السيرفر: فيديو من googlevideo.com جوه يوتيوب بيتحسب على youtube.com. */
'use strict';
const SITE = 'https://abdelrahmanfikry.github.io/addad/', SITES = [SITE, 'https://abdelrahmanfikry.github.io/routerly/'];
/* سيرفرات التخزين بتتحسب على صاحبها: فيديو يوتيوب بييجي من googlevideo.com */
const OWNERS = Object.entries({
  'youtube.com': 'googlevideo.com ytimg.com youtu.be youtube-nocookie.com ggpht.com youtubei.googleapis.com youtube.googleapis.com',
  'google.com': 'gstatic.com googleapis.com googleusercontent.com google.com.eg google.com.sa gvt1.com gvt2.com googletagmanager.com google-analytics.com doubleclick.net googlesyndication.com',
  'instagram.com': 'cdninstagram.com', 'facebook.com': 'fbcdn.net facebook.net fbsbx.com fb.com messenger.com', 'whatsapp.com': 'whatsapp.net',
  'tiktok.com': 'tiktokcdn.com tiktokcdn-us.com tiktokcdn-eu.com tiktokv.com ttwstatic.com ibytedtos.com byteoversea.com',
  'x.com': 'twitter.com twimg.com t.co', 'netflix.com': 'nflxvideo.net nflximg.net nflximg.com nflxext.com nflxso.net',
  'github.com': 'githubusercontent.com githubassets.com', 'spotify.com': 'scdn.co spotifycdn.com', 'reddit.com': 'redd.it redditmedia.com redditstatic.com',
  'twitch.tv': 'ttvnw.net jtvnw.net', 'steampowered.com': 'steamcontent.com steamstatic.com steamcommunity.com steamserver.net', 'telegram.org': 't.me telegram.me telesco.pe',
  'chatgpt.com': 'openai.com oaistatic.com oaiusercontent.com', 'claude.ai': 'claudeusercontent.com', 'amazon.com': 'media-amazon.com ssl-images-amazon.com',
  'windowsupdate.com': 'delivery.mp.microsoft.com update.microsoft.com', 'linkedin.com': 'licdn.com', 'pinterest.com': 'pinimg.com', 'discord.com': 'discordapp.com discordapp.net discord.gg',
}).flatMap(([site, list]) => list.split(' ').map((d) => [d, site])).sort((a, b) => b[0].length - a[0].length);
const HOSTED = /(?:^|\.)([a-z0-9-]+\.(?:github\.io|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|netlify\.app|vercel\.app|blogspot\.com))$/;
function siteOf(host) {
  host = String(host).toLowerCase().replace(/\.$/, '');
  if (/^[\d.]+$|:/.test(host)) return host;
  if (/^(instagram|scontent[^.]*\.cdninstagram)\..*fbcdn\.net$/.test(host)) return 'instagram.com';
  for (const [d, site] of OWNERS) if (host === d || host.endsWith('.' + d)) return site;
  const hosted = HOSTED.exec(host);
  if (hosted) return hosted[1];
  const p = host.split('.');
  const two = p.length > 2 && p[p.length - 1].length === 2 && /^(com|co|net|org|gov|edu|ac|mil|sch|or|ne|go|gob)$/.test(p[p.length - 2]);
  return p.slice(two ? -3 : -2).join('.');
}

const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
/* أول يوم في الباقة الحالية. يوم 31 في شهر أقصر = آخر يوم فيه */
function cycleOf(now, day) {
  const at = (y, m) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
  const d = new Date(now), y = d.getFullYear(), m = d.getMonth();
  const start = at(y, m) <= d ? at(y, m) : at(y, m - 1);
  return { start, end: at(start.getFullYear(), start.getMonth() + 1) };
}

const isLocal = (ip) => /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80)/i.test(ip || '');
const blank = () => ({ v: 1, since: Date.now(), paused: false, plan: { gb: 0, day: 1, before: 0, beforeCycle: '' }, days: {} });
let data = blank(), tabs = {}, saveError = '', dirty = false, timer = 0;
/* سجل بالدقيقة عشان «من وقت لوقت»: مفتاح لكل ساعة، وبيفضل 35 يوم */
const hourOf = (t) => Math.floor(t / 36e5), KEEP = 35 * 24;
let log = { h: hourOf(Date.now()), m: {} }, before = {};
function note(site, n) {
  const t = Date.now(), hr = hourOf(t), m = Math.floor(t / 6e4) % 60;
  if (hr !== log.h) { chrome.storage.local.set({ ['m:' + log.h]: log.m }).catch(() => {}); before = hr === log.h + 1 ? log.m : {}; log = { h: hr, m: {} }; }
  if (data.pruned !== dayKey(t)) { data.pruned = dayKey(t); chrome.storage.local.remove(Array.from({ length: 9000 }, (_, i) => 'm:' + (hr - KEEP - 1 - i))).catch(() => {}); }
  const x = log.m[m] || (log.m[m] = {}); x[site] = (Object.hasOwn(x, site) ? x[site] : 0) + n; watch(site);
}
/* كل مدة [من، لـ) بالدقيقة. اللي لسه ماخلصش بيتحسب لحد دلوقتي */
async function between(list) {
  const now = Date.now(), last = Math.floor(now / 6e4) + 1, first = (hourOf(now) - KEEP) * 60;
  const wins = list.map(([a, z]) => [Math.max(first, Math.floor(a / 6e4)), Math.min(last, Math.floor(z / 6e4))]), hours = new Set();
  for (const [a, z] of wins) for (let x = Math.floor(a / 60); x * 60 < z; x++) hours.add(x);
  const got = await chrome.storage.local.get([...hours].map((x) => 'm:' + x)); got['m:' + log.h] = log.m;
  return { since: Math.max(data.minutes, first * 6e4), list: wins.map(([a, z]) => {
    const sites = {}; let sum = 0;
    for (let x = Math.floor(a / 60); x * 60 < z; x++) for (const [m, v] of Object.entries(got['m:' + x] || {})) {
      const at = x * 60 + Number(m); if (at < a || at >= z) continue;
      for (const [n, b] of Object.entries(v)) { sum += b; sites[n] = (Object.hasOwn(sites, n) ? sites[n] : 0) + b; }
    }
    return { total: sum, sites: Object.entries(sites).sort((p, q) => q[1] - p[1]).slice(0, 5) };
  }) };
}
/* ---------- حدود المواقع والتوفير والتنبيهات ---------- */
const FOCUS = { on: false, sites: [], a: '10:00', z: '18:00', days: [0, 1, 2, 3, 4] };
const optsOf = () => ({ limits: {}, video: false, images: false, spike: true, badge: true, quality: '', dayMb: 0, noShare: [], guard: true, safe: { fake: true, pass: true, files: true, links: true }, shareOk: [], focus: FOCUS, hot: null, bgLow: false, ads: false, adsHard: false, adsOk: [], timeOn: true, tlimits: {}, meet: { cam: '', seen: '', mic: '' }, ...data.opts });
let told = {}; // اللي اتنبّه عليه، عشان التنبيه مايتكررش
const todayOf = (site) => { const d = data.days[dayKey(Date.now())], n = d && Object.hasOwn(d.sites, site) ? d.sites[site] : [0, 0]; return n[0] + n[1]; };
const isOver = (site) => { const l = optsOf().limits[site]; return !!l && l.free !== dayKey(Date.now()) && todayOf(site) >= l.mb * 2 ** 20; };
/* شركات إعلانات وتتبع معروفة. القايمة قصيرة عن قصد: مفيهاش حاجة بتوقف تسجيل دخول أو مشغّل فيديو */
const ADS = ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com', 'google-analytics.com', 'amazon-adsystem.com', 'adnxs.com', 'criteo.com', 'criteo.net', 'taboola.com', 'outbrain.com', 'pubmatic.com', 'rubiconproject.com', 'openx.net', 'casalemedia.com', 'smartadserver.com', 'adsrvr.org', 'bidswitch.net', 'sharethrough.com', 'teads.tv', 'moatads.com', 'scorecardresearch.com', 'quantserve.com', 'quantcount.com', 'hotjar.com', 'mouseflow.com', 'fullstory.com', 'clarity.ms', 'chartbeat.com', 'chartbeat.net', 'adform.net', 'yieldmo.com', '3lift.com', 'indexww.com', 'contextweb.com', 'propellerads.com', 'popads.net', 'popcash.net', 'exoclick.com', 'adsterra.com', 'mgid.com', 'revcontent.com', 'zedo.com', 'media.net', 'gumgum.com', 'spotxchange.com', 'springserve.com', 'advertising.com', 'demdex.net', 'krxd.net', 'bluekai.com', 'everesttech.net', 'mathtag.com', 'rlcdn.com', 'tapad.com', 'agkn.com', 'onetag-sys.com', 'id5-sync.com', 'liadm.com', 'adroll.com', 'ads-twitter.com', 'analytics.tiktok.com'];
const isAd = (u) => { const h = hostOf(u); return ADS.some((d) => h === d || h.endsWith('.' + d)); };
/* وقت كل موقع: الموقع اللي قدامك والمتصفح هو النافذة المفتوحة. لو سبت الجهاز 5 دقايق بيقف، غير لو فيه صوت شغّال */
let cur = null;
const timeOf = (site) => { const d = data.days[dayKey(Date.now())]; return d && d.time && Object.hasOwn(d.time, site) ? d.time[site] : 0; };
async function where() {
  if (data.paused || !optsOf().timeOn) return ''; const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); if (!t || !isPage(t.url)) return '';
  const w = await chrome.windows.get(t.windowId).catch(() => null); if (!w || !w.focused || w.state === 'minimized') return '';
  const st = await chrome.idle.queryState(300); return st === 'locked' || (st === 'idle' && !t.audible) ? '' : pageSite(hostOf(t.url));
}
async function pulse() {
  const now = Date.now(), c = cur; cur = null;
  if (c && now > c.t) { // فجوة أكبر من دقيقتين = الجهاز كان نايم
    const s = Math.min(now - c.t, 12e4) / 1000, day = dayKey(now), d = data.days[day] || (data.days[day] = { sites: {} }); d.time = d.time || {}; d.time[c.site] = (Object.hasOwn(d.time, c.site) ? d.time[c.site] : 0) + s; save();
    const m = optsOf().tlimits[c.site], left = m ? m * 60 - d.time[c.site] : 0;
    if (m && left <= 0) { if (once('time:' + day + c.site, 864e5)) { tell('عدّاد: ' + c.site, 'خلّصت وقته النهارده (' + m + ' دقيقة). اتقفل لحد بكرة.', 'time:' + c.site); await rules(); await shut(); } }
    else if (m > 10 && left <= 300 && once('timenear:' + day + c.site, 864e5)) { tell('عدّاد: ' + c.site, 'فاضل 5 دقايق من وقته النهارده.', 'time:' + c.site); }
  }
  const site = await where().catch(() => ''); cur = site ? { site, t: Date.now() } : null; chrome.storage.session.set({ cur });
}
const beat = () => ready.then(pulse);
chrome.tabs.onActivated.addListener(beat); chrome.windows.onFocusChanged.addListener(beat); chrome.idle.setDetectionInterval(300); chrome.idle.onStateChanged.addListener(beat);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'time') return beat(); });
/* سرعة كل تاب دلوقتي: في الذاكرة بس ومابتتحفظش */
let curTab = -1; const flow = new Map();
function hitTab(n) { if (curTab < 0) return; const f = flow.get(curTab) || { all: 0, l: [] }, t = Date.now(); f.all += n; f.l.push([t, n]); while (f.l.length && t - f.l[0][0] > 1e4) f.l.shift(); flow.set(curTab, f); }
async function liveTabs() {
  const now = Date.now(), l = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  return l.map((t) => { const f = flow.get(t.id) || { all: 0, l: [] }; return { id: t.id, site: pageSite(hostOf(t.url)), title: String(t.title || '').slice(0, 120), now: f.l.filter((x) => now - x[0] <= 8000).reduce((a, x) => a + x[1], 0) / 8, all: f.all, active: t.active, sound: t.audible === true }; }).sort((a, b) => b.now - a.now || b.all - a.all).slice(0, 60);
}
/* وقت التركيز: مواقع بتتقفل من ساعة لساعة في أيام معينة. لو النهاية قبل البداية يبقى بيعدّي نص الليل، واليوم هو يوم البداية */
function focusNow(t = Date.now()) {
  const f = optsOf().focus; if (!f.on || !f.sites.length) return false; const d = new Date(t), n = d.getHours() * 60 + d.getMinutes(), m = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3)), a = m(f.a), z = m(f.z), day = d.getDay();
  return a < z ? f.days.includes(day) && n >= a && n < z : (f.days.includes(day) && n >= a) || (f.days.includes((day + 6) % 7) && n < z);
}
const blockOf = (site) => { const o = optsOf(), l = o.limits[site]; return site === HOME ? '' : focusNow() && o.focus.sites.includes(site) ? 'focus' : o.tlimits[site] && timeOf(site) >= o.tlimits[site] * 60 ? 'time' : l && l.block && isOver(site) ? 'limit' : ''; };
let focusWas = null;
const focusAlarm = () => (optsOf().focus.on ? chrome.alarms.create('focus', { periodInMinutes: 1, when: Date.now() + 1000 }) : chrome.alarms.clear('focus'));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'focus') ready.then(() => { const n = focusNow(); if (n !== focusWas) { focusWas = n; return rules().then(shut); } }); });
/* التنبيه بيفضل موجود لحد ما صاحبه يقفله: في إشعار ويندوز، وفي الصفحة المفتوحة، وفي نافذة الأيقونة. قفله في مكان بيقفله في الباقي */
const notes = () => (data.notes || []).filter((x) => !x.day || x.day === dayKey(Date.now())); // «النهارده» مالهاش معنى بكرة، وهي محفوظة في السجل
function tell(title, message, about, quiet) {
  const t = Date.now(), n = { id: 'n' + t + Math.random().toString(36).slice(2, 7), t, title, text: message, about: about || '', day: about ? dayKey(t) : '' };
  if (!quiet) data.alerts = [{ t, title, text: message }, ...(data.alerts || [])].slice(0, 100);
  const old = notes().filter((x) => x.title === title), rest = notes().filter((x) => x.title !== title); data.notes = [n, ...rest].slice(0, 10); save(); badge(); cards();
  for (const x of old) chrome.notifications.clear(x.id).catch(() => {});
  return chrome.notifications.create(n.id, { type: 'basic', iconUrl: '128.png', title, message, requireInteraction: true, priority: 2, buttons: [{ title: 'تمام' }, { title: 'افتح عدّاد' }] }).catch(() => {});
}
function dismiss(f) {
  const l = notes(), out = l.filter(f); if (!out.length) return; data.notes = l.filter((x) => !out.includes(x)); save(); badge(); cards(true); for (const x of out) chrome.notifications.clear(x.id).catch(() => {});
}
async function openSite() { const [t] = await chrome.tabs.query({ url: SITE + '*' }); if (!t) return chrome.tabs.create({ url: SITE }); await chrome.tabs.update(t.id, { active: true }); return chrome.windows.update(t.windowId, { focused: true }); }
chrome.notifications.onButtonClicked.addListener((id, i) => ready.then(() => { dismiss((x) => x.id === id); if (i === 1) return openSite(); }).catch(() => {}));
chrome.notifications.onClicked.addListener((id) => ready.then(() => { dismiss((x) => x.id === id); return openSite(); }).catch(() => {}));
chrome.notifications.onClosed.addListener((id, user) => { if (user) ready.then(() => dismiss((x) => x.id === id)); });
/* الكارت جوه الصفحة: متقفّل عليه، فالموقع نفسه مايقدرش يقرا اللي مكتوب فيه */
const card = (id) => chrome.scripting.executeScript({ target: { tabId: id }, args: [notes().slice(0, 3).map((x) => ({ id: x.id, title: x.title, text: x.text })), notes().length], func: (l, all) => {
  if (location.hostname === 'abdelrahmanfikry.github.io' && location.pathname.startsWith('/addad')) return; // موقع عدّاد بيعرضها جوه صفحته
  const G = globalThis, sig = JSON.stringify([l, all]); if (G.addadCard && G.addadCard.sig === sig && G.addadCard.host.isConnected) return; if (G.addadCard) { G.addadCard.host.remove(); G.addadCard = null; } if (!l.length) return;
  const host = document.createElement('div'), root = host.attachShadow({ mode: 'closed' }), mk = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; }, F = '"Segoe UI",Tahoma,sans-serif', send = (m) => { try { chrome.runtime.sendMessage(m).catch(() => {}); } catch (e) { /* الإضافة اتحدّثت */ } };
  host.style.cssText = 'all:initial!important;position:fixed!important;z-index:2147483647!important;top:16px!important;right:16px!important;width:min(380px,calc(100vw - 32px))!important;display:block!important';
  const box = mk('div', 'display:grid;gap:10px;direction:rtl'); box.setAttribute('role', 'alert'); root.append(box); const st = document.createElement('style'); st.textContent = 'button:hover{background:#ffffff26!important}button:focus-visible{outline:3px solid #8fc6fb}'; root.append(st);
  for (const n of l) {
    const c = mk('div', 'background:#0d2240;color:#fff;border:2px solid #e0343f;border-radius:14px;padding:12px 16px 14px;box-shadow:0 10px 34px #0008;font:400 16px/1.6 ' + F), top = mk('div', 'display:flex;align-items:center;gap:10px'), x = mk('button', 'all:unset;box-sizing:border-box;width:44px;height:44px;margin:-6px 0 -4px -8px;border-radius:10px;cursor:pointer;display:grid;place-items:center;font:400 26px/1 ' + F, '×'), b = mk('button', 'all:unset;box-sizing:border-box;margin-top:10px;min-height:44px;padding:6px 16px;border:1.5px solid #ffffff80;border-radius:10px;cursor:pointer;font:600 15px/1.6 ' + F, 'افتح عدّاد');
    x.setAttribute('aria-label', 'اقفل التنبيه'); x.dataset.x = n.id; const h = mk('b', 'flex:1;min-width:0;font:700 17px/1.5 ' + F + ';overflow-wrap:anywhere', n.title); top.append(h, x);
    x.onclick = (e) => { if (!e.isTrusted) return; c.remove(); if (!box.querySelector('[data-x]')) host.remove(); send({ type: 'seen', id: n.id }); }; b.onclick = (e) => { if (!e.isTrusted) return; c.remove(); send({ type: 'seen', id: n.id, open: true }); };
    c.append(top, mk('div', 'overflow-wrap:anywhere', n.text), b); box.append(c);
  }
  if (all > l.length) box.append(mk('div', 'background:#0d2240;color:#fff;border-radius:10px;padding:8px 16px;font:400 14px/1.6 ' + F, 'وكمان ' + (all - l.length) + ' في أيقونة عدّاد'));
  const put = () => { const f = document.fullscreenElement; (f && !/^(VIDEO|IFRAME)$/.test(f.tagName) ? f : document.documentElement).append(host); }; put(); G.addadCard = { host, box, sig, put };
  if (!G.addadFull) { G.addadFull = true; document.addEventListener('fullscreenchange', () => { if (G.addadCard && G.addadCard.host.isConnected) G.addadCard.put(); }); }
} }).catch(() => {});
async function cards(every) { for (const t of await chrome.tabs.query(every ? { url: ['http://*/*', 'https://*/*'] } : { active: true, url: ['http://*/*', 'https://*/*'] })) card(t.id); }
chrome.tabs.onActivated.addListener((x) => ready.then(() => { if ((data.notes || []).length) card(x.tabId); }));
chrome.tabs.onUpdated.addListener((id, x, t) => { if (x.status === 'complete' && t.active && isPage(t.url)) ready.then(() => { if (notes().length) card(id); }); });
/* رفعت المنع؟ الصفحات اللي اترفض فيها حاجة بترجع لوحدها: القدامك حالًا، والباقي أول ما تفتحه، عشان مانحمّلش كل التابات مرة واحدة */
let keepT = 0; const adsOn = (site) => optsOf().ads && !optsOf().adsOk.includes(site) && site !== HOME;
let hurt = {}, went = {}; // تاب ← اللي اترفض فيها، وتاب ← كانت فاتحة إيه قبل ما تتقفل بالحد
const keepHurt = () => chrome.storage.session.set({ hurt, went }), CALLS = ['meet.google.com', 'teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft', 'zoom.us', 'webex.com', 'whatsapp.com', 'messenger.com', 'discord.com', 'slack.com', 'claude.ai', 'chatgpt.com'];
function refused(d) {
  if (!(d.tabId >= 0) || d.type === 'main_frame') return; const o = optsOf(), host = hostOf(d.url), at = tabs[d.tabId] || '', img = o.images && d.type === 'image', vid = o.video && (d.type === 'media' || VIDEO.some((x) => host === x || host.endsWith('.' + x)));
  const ad = adsOn(at) && !blockOf(at) && (!(img || vid) || isAd(d.url)), l = [ad && 'ads', img && 'images', vid && 'video'].filter(Boolean); if (!l.length) return;
  if (ad) { const k = dayKey(Date.now()), y = data.days[k] || (data.days[k] = { sites: {} }); y.blocked = (y.blocked || 0) + 1; save(); }
  const h = hurt[d.tabId] || (hurt[d.tabId] = {}); for (const k of l) h[k] = 1; if (ad) h.n = (h.n || 0) + 1; if (!keepT) keepT = setTimeout(() => { keepT = 0; keepHurt(); }, 400);
}
chrome.webRequest.onBeforeRequest.addListener((d) => { ready.then(() => { const post = d.method === 'POST'; if (!hurt[d.tabId] && !post) return; if (post) hurt[d.tabId] = { post: 1 }; else delete hurt[d.tabId]; keepHurt(); }); }, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] });
chrome.webRequest.onBeforeRedirect.addListener((d) => { if (d.redirectUrl.startsWith(SITE + '?') && !d.url.startsWith(SITE)) ready.then(() => { went[d.tabId] = d.url; keepHurt(); }); }, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] });
/* جوه الصفحة: بترجّع الصور في مكانها، وبتقول لو فيه كلام مكتوب أو فيديو شغّال، وساعتها بتستنى لحد ما يخلص */
function look(images) {
  const shown = (e) => e.getClientRects().length > 0, busy = () => {
    for (const e of document.querySelectorAll('textarea,input:not([type]),input[type=text],input[type=email],input[type=url],input[type=tel],input[type=password]')) if (e.value.trim() && shown(e) && !/^(q|s|query|search|search_query)$/i.test(e.name) && !/combobox|searchbox/.test(e.getAttribute('role') || '')) return true;
    for (const e of document.querySelectorAll('input[type=file],input[type=number],input[type=date]')) if (e.value !== e.defaultValue) return true;
    for (const e of document.querySelectorAll('[contenteditable]:not([contenteditable=false])')) if (shown(e) && e.innerText.trim()) return true;
    for (const e of document.querySelectorAll('video,audio')) if (!e.error && e.readyState > 2 && !e.ended && !(e.muted && e.loop) && (!e.paused || (e.currentTime > 5 && e.duration > 30))) return true;
    return false;
  };
  if (images) for (const e of document.images) if (e.complete && !e.naturalWidth && (e.currentSrc || e.src)) { const s = e.getAttribute('srcset'), x = e.getAttribute('src'); if (s) { e.removeAttribute('srcset'); e.setAttribute('srcset', s); } if (x) e.setAttribute('src', x); }
  const b = busy(); if (b && !globalThis.addadWait) globalThis.addadWait = setInterval(() => { if (busy()) return; clearInterval(globalThis.addadWait); globalThis.addadWait = 0; try { chrome.runtime.sendMessage({ type: 'heal' }).catch(() => {}); } catch (e) { /* الإضافة اتحدّثت */ } }, 4000);
  const v = document.querySelector('video'); return { busy: b, at: v && v.currentTime > 10 ? Math.floor(v.currentTime) : 0 };
}
async function heal(id) {
  const t = await chrome.tabs.get(id).catch(() => null); if (!t || !t.active || !isPage(t.url)) return;
  if (went[id]) { // كان مقفول بحد واتفتح: يرجع للصفحة اللي كانت مفتوحة
    const now = t.pendingUrl || t.url; if (now === went[id]) return; /* لسه بيتنقل */ if (!now.startsWith(SITE)) { delete went[id]; keepHurt(); } else { if (blockOf(pageSite(hostOf(went[id])))) return; const url = went[id]; delete went[id]; keepHurt(); return chrome.tabs.update(id, { url }); }
  }
  if (veiled[id] && !adsOn(pageSite(hostOf(t.url)))) { delete veiled[id]; if (!(hurt[id] || {}).ads && await anyHidden(id, hostOf(t.url)).catch(() => false)) hurt[id] = { ...hurt[id], ads: 1 }; }
  const o = optsOf(), h = hurt[id], back = h ? ['ads', 'images', 'video'].filter((k) => h[k] && (k === 'ads' ? !adsOn(pageSite(hostOf(t.url))) : !o[k])) : []; if (!back.length) return;
  const l = await chrome.scripting.executeScript({ target: { tabId: id, allFrames: true }, func: look, args: [back.includes('images')] }).catch(() => []), r = l.map((x) => x.result).filter(Boolean);
  if (!r.length || h.post || t.audible || CALLS.includes(pageSite(hostOf(t.url))) || r.some((x) => x.busy)) return;
  delete hurt[id]; keepHurt(); const at = Math.max(...r.map((x) => x.at)), u = new URL(t.url);
  if (at && /(^|\.)youtube\.com$/.test(u.hostname) && u.pathname === '/watch') { u.searchParams.set('t', at + 's'); return chrome.tabs.update(id, { url: u.href }); } // يكمّل من نفس الثانية
  return chrome.tabs.reload(id);
}
const healAll = () => chrome.tabs.query({ active: true }).then((l) => { for (const t of l) heal(t.id).catch(() => {}); });
/* نزّلت قاطع الإعلانات: اللي ظاهر منها بيتشال في لحظته من غير تحميل */
async function hideAds() {
  for (const t of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) {
    if (!adsOn(pageSite(hostOf(t.url)))) continue; veiled[t.id] = 1; const from = { tab: t, frameId: 0, url: t.url }; hideStart(from).catch(() => {}); chrome.scripting.insertCSS({ target: { tabId: t.id }, files: ['ads/hide.css'], origin: 'USER' }).catch(() => {});
    chrome.scripting.executeScript({ target: { tabId: t.id }, args: [ADS], func: (l) => { let n = 0; for (const f of document.querySelectorAll('iframe[src]')) { let h = ''; try { h = new URL(f.src).hostname; } catch (e) { continue; } if (l.some((x) => h === x || h.endsWith('.' + x)) && !location.hostname.endsWith(h.split('.').slice(-2).join('.'))) { f.remove(); n++; } } return n; } }).then(([r]) => { if (r && r.result) { hurt[t.id] = { ...hurt[t.id], ads: 1 }; keepHurt(); } }, () => {});
  }
}
/* إخفاء مكان الإعلانات من قايمة EasyList: العام بالاسم، والخاص بكل موقع. القايمة بتتقري لما نحتاجها بس */
let hideList = null; const hideReady = () => hideList || (hideList = fetch(chrome.runtime.getURL('ads/hide.json')).then((r) => r.json()).then((x) => ({ ...x, g: new Set(x.g), ng: new Set(x.ng), nh: new Set(x.nh) })).catch((e) => { hideList = null; throw e; }));
const parents = (host) => { const p = host.split('.'), l = []; for (let i = 0; i < p.length - 1; i++) l.push(p.slice(i).join('.')); for (let i = 0; i < p.length - 1; i++) if (p.length - i <= 3) l.push(p[i] + '.*'); return l; };
const hideFrom = (L, host) => new Set(parents(host).flatMap((h) => (Object.hasOwn(L.x, h) ? L.x[h] : [])));
const hideIn = (from, l) => { const css = l.map((x) => x + '{display:none!important}').join('\n'); return chrome.scripting.insertCSS({ target: { tabId: from.tab.id, frameIds: [from.frameId] }, css, origin: 'USER' }).catch(() => {}); };
/* اللي المستخدم شاله بإيده: بيختفي كل مرة في الموقع ده، حتى لو منع الإعلانات واقف */
const mineCss = (s) => (Object.hasOwn(data.gone || {}, s) ? data.gone[s] : []).map((x) => x + '{display:none!important}').join('\n');
async function gone(site, list) {
  const old = mineCss(site); data.gone = data.gone || {}; if (list.length) data.gone[site] = [...new Set(list)].slice(-200); else delete data.gone[site]; save(); const now = mineCss(site);
  for (const t of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) if (pageSite(hostOf(t.url)) === site) { const go = (f, css) => css && chrome.scripting[f]({ target: { tabId: t.id }, css, origin: 'USER' }).catch(() => {}); await go('removeCSS', old); await go('insertCSS', now); }
}
/* نافذة جديدة فتحتها صفحة، وعنوانها في قايمة الإعلانات: بتتقفل في لحظتها */
let popList = null; const popReady = () => popList || (popList = Promise.all(['ads/pop.json', 'ads/net.json'].map((f) => fetch(chrome.runtime.getURL(f)).then((r) => r.json()))).then(([p, n]) => new Set([...p, ...n.filter((r) => r.action.type === 'block' && r.condition.requestDomains).flatMap((r) => r.condition.requestDomains)])).catch((e) => { popList = null; throw e; }));
const popsFor = (url) => isPage(url) && optsOf().adsHard && adsOn(pageSite(hostOf(url))), young = new Map();
async function popCheck(id, url) {
  const y = young.get(id); if (!y || !isPage(url)) return; if (Date.now() - y.t > 8000) { young.delete(id); return; } const host = hostOf(url); if (pageSite(host) === y.site || !adsOn(y.site)) return;
  const L = await popReady(), p = host.split('.'); if (!p.some((_, i) => i < p.length - 1 && L.has(p.slice(i).join('.')))) return;
  young.delete(id); await chrome.tabs.remove(id).catch(() => {}); chrome.tabs.update(y.from, { active: true }).catch(() => {}); adCount(y.from);
}
const adCount = (id) => { const k = dayKey(Date.now()), y = data.days[k] || (data.days[k] = { sites: {} }), h = hurt[id] || (hurt[id] = {}); y.blocked = (y.blocked || 0) + 1; h.n = (h.n || 0) + 1; save(); keepHurt(); };
chrome.tabs.onCreated.addListener((t) => ready.then(async () => { if (!optsOf().ads || !t.openerTabId) return; const o = await chrome.tabs.get(t.openerTabId).catch(() => null); if (!o || !isPage(o.url)) return; young.set(t.id, { site: pageSite(hostOf(o.url)), from: o.id, t: Date.now() }); const n = await chrome.tabs.get(t.id).catch(() => null); if (n) popCheck(t.id, n.pendingUrl || n.url).catch(() => {}); }).catch(() => {}));
chrome.tabs.onUpdated.addListener((id, x) => { if (x.url && young.size) ready.then(() => popCheck(id, x.url)).catch(() => {}); });
async function hideStart(from) {
  if (!from.frameId) { const css = mineCss(pageSite(hostOf(from.url))); if (css) chrome.scripting.insertCSS({ target: { tabId: from.tab.id }, css, origin: 'USER' }).catch(() => {}); }
  const host = hostOf(from.url), top = pageSite(hostOf(from.tab.url || from.url)); if (!host || !adsOn(top)) return { on: false };
  veiled[from.tab.id] = 1; const L = await hideReady(), up = parents(host); if (up.some((h) => L.nh.has(h))) return { on: true };
  const bad = hideFrom(L, host), odd = [...bad].some((x) => L.g.has(x) || L.c.includes(x)), own = up.flatMap((h) => (Object.hasOwn(L.s, h) ? L.s[h] : [])).filter((x) => !bad.has(x)), l = odd && !up.some((h) => L.ng.has(h)) ? own.concat([...L.g, ...L.c].filter((x) => !bad.has(x))) : own;
  if (l.length) hideIn(from, l); return { on: true };
}
const veiled = {}; // تابات اتفتحت والإخفاء شغّال
/* الصفحة فيها حاجة مخفية فعلًا؟ بنسأل مرة واحدة لما المستخدم يسمح بالإعلانات تاني */
async function anyHidden(id, host) {
  const L = await hideReady(), [r] = await chrome.scripting.executeScript({ target: { tabId: id }, func: () => { const s = new Set(); for (const e of document.querySelectorAll('[id],[class]')) { if (typeof e.id === 'string' && e.id) s.add('#' + e.id); for (const c of e.classList) s.add('.' + c); } return [...s]; } }), n = new Set(r.result);
  return [...n].some((x) => L.g.has(x)) || parents(host).some((h) => (L.s[h] || []).some((x) => n.has(x)));
}
chrome.tabs.onActivated.addListener((x) => ready.then(() => { if (hurt[x.tabId] || went[x.tabId] || veiled[x.tabId]) return heal(x.tabId); }).catch(() => {}));
/* وصل للحد ومطلوب يتقفل: التابات المفتوحة منه بتتنقل لصفحة الحد على طول، فالفيديو الشغّال بيقف */
async function shut() {
  for (const t of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) { const x = pageSite(hostOf(t.url)), why = blockOf(x); if (why) went[t.id] = t.url, keepHurt(), chrome.tabs.update(t.id, { url: SITE + '?' + why + '=' + encodeURIComponent(x) }).catch(() => {}); }
}
function once(key, every) { const t = Date.now(); if (told[key] && t - told[key] < every) return false; told[key] = t; chrome.storage.session.set({ told }); return true; }
const short = (b) => (b >= 2 ** 30 ? (b / 2 ** 30).toFixed(b < 10 * 2 ** 30 ? 1 : 0) + 'G' : Math.round(b / 2 ** 20) + 'M');
const SPIKE = 500 * 2 ** 20;
function watch(site) {
  const o = optsOf(), l0 = o.limits[site], l = l0 && l0.free !== dayKey(Date.now()) ? l0 : null, used = l ? todayOf(site) : 0, day = dayKey(Date.now());
  if (l && used >= l.mb * 2 ** 20) { if (once('full:' + day + site, 864e5)) { tell('عدّاد: ' + site, 'وصل للحد اللي حددته النهارده (' + short(l.mb * 2 ** 20) + ').' + (l.block ? ' اتقفل لحد بكرة.' : ''), 'limit:' + site); if (l.block) rules().then(shut); } }
  else if (l && used >= l.mb * 2 ** 20 * .8 && once('near:' + day + site, 864e5)) { tell('عدّاد: ' + site, 'استهلك 80% من الحد بتاع النهارده (' + short(l.mb * 2 ** 20) + ').', 'limit:' + site); }
  if (o.dayMb) { // حد لليوم كله: تنبيه بس، مابيقفلش النت
    const d = data.days[day], t = d ? total(d) : [0, 0], all = t[0] + t[1], cap = o.dayMb * 2 ** 20, step = all >= cap ? 100 : all >= cap * .8 ? 80 : 0;
    if (step && once('day' + step + ':' + day, 864e5)) { const m = step === 100 ? 'وصلت لحد اليوم كله (' + short(cap) + ').' : 'استهلكت 80% من حد اليوم كله (' + short(cap) + ').'; tell('حد اليوم كله', m, 'day'); }
  }
  if (!o.spike) return;
  const m = Math.floor(Date.now() / 6e4) % 60; let sum = 0; for (let i = m - 9; i <= m; i++) { const x = i < 0 ? before[i + 60] : log.m[i]; sum += x && Object.hasOwn(x, site) ? x[site] : 0; }
  if (sum < SPIKE || told['spike:' + site] > Date.now() - 6 * 36e5) return;
  chrome.tabs.query({ active: true }).then((l2) => { if (!l2.some((t) => tabs[t.id] === site) && once('spike:' + site, 6 * 36e5)) tell('سحب كبير في الخلفية', site + ' سحب ' + short(sum) + ' في آخر 10 دقايق وإنت مش فاتحه قدامك.'); });
}
/* رفع من خطك وإنت بتتفرج: مواقع بث بتخلّي جهازك يبعت الفيديو لناس تانية. المكالمات العادية مش داخلة */
const MEET = ['meet.google.com', 'teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft', 'zoom.us', 'whatsapp.com', 'messenger.com', 'facebook.com', 'discord.com', 'slack.com', 'webex.com', 'telegram.org', 'instagram.com', 'claude.ai', 'chatgpt.com'];
const SHARE = 60 * 2 ** 20;
function shared(site, down, up) {
  if (data.paused || !site || MEET.includes(site) || !(up > 0)) return; const day = dayKey(Date.now()), d = data.days[day]; if (!d) return;
  d.share = d.share || {}; const x = Object.hasOwn(d.share, site) ? d.share[site] : (d.share[site] = [0, 0]); x[0] += Math.round(down); x[1] += Math.round(up);
  if (x[1] < SHARE || x[1] < x[0] || optsOf().noShare.includes(site) || !once('share:' + day + site, 864e5)) return;
  tell('موقع بيرفع من خطك', site + ' رفع ' + short(x[1]) + ' من النت بتاعك. تقدر توقفه من عدّاد.');
}
const shareOffFor = (url) => isPage(url) && optsOf().noShare.includes(pageSite(hostOf(url)));
const guardFor = (url) => { const s = isPage(url) ? pageSite(hostOf(url)) : ''; return !!s && s !== HOME && optsOf().guard && !MEET.includes(s) && !optsOf().shareOk.includes(s); };
/* ===== الأمان: مواقع النصب، والتنزيلات المتخفّية، وأكواد التتبع ===== */
const TRACKS = ['fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'yclid', 'twclid', 'ttclid', 'igshid', 'igsh', 'mc_eid', 'mc_cid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', '_hsenc', '_hsmi', 'mkt_tok', 'li_fat_id', 'srsltid'];
let stops = {}, passed = []; const keepStops = () => chrome.storage.session.set({ stops, passed }), safeCount = (k) => { const x = data.safeN || (data.safeN = {}); x[k] = (x[k] || 0) + 1; save(); };
chrome.storage.session.get(['stops', 'passed']).then((x) => { stops = { ...x.stops, ...stops }; passed = [...new Set([...(x.passed || []), ...passed])]; }).catch(() => {});
/* قايمة OpenPhish الصغيرة (حوالي 10 كيلو) بتتحدّث كل 12 ساعة. الموقع كله لو اللينك هو أول صفحة فيه، وإلا اللينك نفسه بس */
function feedRules(next) {
  const l = (data.feed && data.feed.list) || [], hosts = [], urls = []; for (const u of l) { try { const x = new URL(u); if ((x.pathname === '/' || !x.pathname) && !x.search) hosts.push(x.hostname); else if (/^[\x21-\x7e]+$/.test(x.pathname) && !/[*^|]/.test(x.pathname)) urls.push('|' + x.protocol + '//' + x.host + x.pathname); } catch (e) { /* سطر مش لينك */ } }
  const go = (condition) => ({ id: next(), priority: 40, action: { type: 'redirect', redirect: { extensionPath: '/stop.html' } }, condition: { ...condition, resourceTypes: ['main_frame'] } });
  return [...(hosts.length ? [go({ requestDomains: [...new Set(hosts)].slice(0, 2000) })] : []), ...[...new Set(urls)].slice(0, 800).map((urlFilter) => go({ urlFilter }))];
}
async function feed() {
  if (!optsOf().safe.fake || (data.feed && Date.now() - data.feed.t < 12 * 36e5)) return; const r = await fetch('https://raw.githubusercontent.com/openphish/public_feed/main/feed.txt', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20000) }); if (!r.ok) return;
  const list = (await r.text()).split('\n').map((x) => x.trim()).filter((x) => /^https?:\/\/[^\s]{4,500}$/.test(x)).slice(0, 2000); if (!list.length) return; data.feed = { t: Date.now(), list }; save(); return rules();
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'feed') ready.then(feed).catch(() => {}); });
const STOP = chrome.runtime.getURL('stop.html');
chrome.webRequest.onBeforeRedirect.addListener((d) => { if (d.redirectUrl === STOP) ready.then(() => { stops[d.tabId] = { url: d.url }; keepStops(); safeCount('fake'); }); }, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] });
chrome.webRequest.onBeforeRequest.addListener((d) => { ready.then(() => { const host = hostOf(d.url); if (!optsOf().safe.fake || passed.includes(host)) return; const like = lookalike(host); if (!like) return; stops[d.tabId] = { url: d.url, like }; keepStops(); safeCount('fake'); return chrome.tabs.update(d.tabId, { url: STOP }); }).catch(() => {}); }, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] });
async function stopGo(id) {
  const x = stops[id]; if (!x) return; const host = hostOf(x.url); passed = [...new Set([...passed, host])].slice(-100); delete stops[id]; keepStops();
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1], addRules: [{ id: 1, priority: 41, action: { type: 'allow' }, condition: { requestDomains: passed, resourceTypes: ['main_frame'] } }] }); return chrome.tabs.update(id, { url: x.url });
}
/* ملف شكله صورة أو ورق وهو برنامج، أو اسمه فيه حرف بيقلب الكتابة */
const TRICK = /\.(jpe?g|png|gif|webp|pdf|docx?|xlsx?|pptx?|txt|csv|mp3|mp4|mkv|avi|zip|rar)[\s._-]*\.(exe|scr|com|bat|cmd|pif|js|jse|vbs|vbe|wsf|hta|msi|lnk|ps1|jar|apk|reg)$/i, sure = new Map();
const judged = new Set();
async function judge(id, file, link) {
  await ready; const name = String(file || '').split(/[\\/]/).pop(); if (judged.has(id) || !optsOf().safe.files || !(TRICK.test(name) || /[\u202a-\u202e\u2066-\u2069]/.test(name))) return; judged.add(id);
  if (link === undefined) { const [d] = await chrome.downloads.search({ id }); link = d ? d.finalUrl || d.url : ''; } const k = link.startsWith('blob:') || link.startsWith('data:') ? name : link; if (sure.get(k) > Date.now()) return; sure.set(k, Date.now() + 12e4);
  await chrome.downloads.cancel(id).catch(() => {}); const [x] = await chrome.downloads.search({ id }); if (x && x.state === 'complete') await chrome.downloads.removeFile(id).catch(() => {}); safeCount('files');
  tell('وقّفنا ملف متخفّي', name.replace(/[\u202a-\u202e\u2066-\u2069]/g, '') + ' شكله ملف عادي بس هو برنامج بيشتغل على جهازك. لو واثق فيه، نزّله تاني خلال دقيقتين.');
}
chrome.downloads.onDeterminingFilename.addListener((d) => { judge(d.id, d.filename, d.finalUrl || d.url).catch(() => {}); });
chrome.downloads.onCreated.addListener((d) => { judge(d.id, d.filename, d.finalUrl || d.url).catch(() => {}); });
chrome.downloads.onChanged.addListener((d) => { if (d.filename && d.filename.current) judge(d.id, d.filename.current).catch(() => {}); });
/* مين وصّل جهازك بأجهزة تانية: عدد وعناوين متغطّية بس، والمكالمات مابتدخلش هنا */
function peer(site, m) {
  if (data.paused || !site || MEET.includes(site)) return; const all = data.peers || (data.peers = {}), first = !Object.hasOwn(all, site), x = first ? (all[site] = { t: 0, n: 0, cut: 0, list: [] }) : all[site], t = Date.now();
  if (m.cut === true) { x.cut = Math.min(1e6, x.cut + 1); x.t = t; if (!x.told) { x.told = 1; tell('حمينا جهازك', site + ' كان عايز يوصّل جهازك بأجهزة ناس تانية ويبعتلهم من النت بتاعك، ومنعناه. لو الموقع وقف، اسمحله من «الأمان» في عدّاد.'); } }
  else if (Number.isInteger(m.n) && m.n > 0 && m.n < 1e4) {
    const l = (Array.isArray(m.list) ? m.list : []).filter((a) => /^(\d{1,3}\.\d{1,3}\.x\.x|[0-9a-f]{0,4}:[0-9a-f]{0,4}:…)$/.test(a)); x.n = Math.max(x.day === dayKey(t) ? x.n : 0, m.n); x.day = dayKey(t); x.t = t; x.list = [...new Set([...l, ...x.list])].slice(0, 20);
    if (!x.met && !optsOf().shareOk.includes(site)) { x.met = 1; tell('موقع وصّلك بناس تانية', site + ' وصّل جهازك مباشرة بأجهزة تانية، وهما يقدروا يشوفوا الـIP بتاعك. تقدر تمنعه من «الأمان» في عدّاد.'); }
  }
  const k = Object.keys(all); if (k.length > 100) for (const s of k.sort((a, b) => all[a].t - all[b].t).slice(0, k.length - 100)) delete all[s]; save();
}
/* الـIP زي ما أي موقع بيشوفه. بنسأل Cloudflare لما المستخدم يطلب بس، ومابنحفظوش */
async function myIp() {
  const go = (u) => fetch(u, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) }).then((r) => { if (!r.ok) throw new Error('ip'); return r.text(); });
  try { const j = JSON.parse(await go('https://speed.cloudflare.com/meta')); if (j.clientIp) return { ip: String(j.clientIp), org: String(j.asOrganization || ''), country: String(j.country || ''), city: String(j.city || '') }; } catch (e) { /* الطريقة التانية تحت */ }
  try { const x = Object.fromEntries((await go('https://www.cloudflare.com/cdn-cgi/trace')).split('\n').map((l) => l.split('='))); if (x.ip) return { ip: x.ip, org: '', country: x.loc || '', city: '' }; } catch (e) { /* مفيش نت */ }
  return null;
}
async function shareAll() { for (const t of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) chrome.tabs.sendMessage(t.id, { type: 'share', off: shareOffFor(t.url), guard: guardFor(t.url), pops: popsFor(t.url), meet: optsOf().meet }).catch(() => {}); }
function badge() {
  if (data.rulesDay !== dayKey(Date.now())) rules(); // يوم جديد أو الساعة اتعدّلت
  const wait = notes().length; if (wait && !data.paused) { chrome.action.setBadgeBackgroundColor({ color: '#c4242c' }); if (chrome.action.setBadgeTextColor) chrome.action.setBadgeTextColor({ color: '#ffffff' }); return chrome.action.setBadgeText({ text: wait + '!' }); }
  const d = data.days[dayKey(Date.now())], z = trip(), t = z ? [z.down, z.up] : d ? total(d) : [0, 0], o = optsOf();
  chrome.action.setBadgeBackgroundColor({ color: data.paused ? '#c4242c' : '#0f5fae' }); if (chrome.action.setBadgeTextColor) chrome.action.setBadgeTextColor({ color: '#ffffff' });
  chrome.action.setBadgeText({ text: data.paused ? 'واقف' : o.badge && (z || t[0] + t[1] >= 2 ** 20) ? short(t[0] + t[1]) : '' });
}
const domainsOf = (site) => [site, ...OWNERS.filter(([, s]) => s === site).map(([d]) => d)];
const VIDEO = ['googlevideo.com', 'nflxvideo.net', 'ttvnw.net', 'tiktokv.com', 'video.xx.fbcdn.net', 'video.twimg.com'];
const HOME = new URL(SITE).hostname;
let ruling = Promise.resolve();
/* قواعد المنع بتتبني من الأول كل مرة من الإعدادات، فمفيش منع بيفضل ناسي */
/* الإخفاء العام: ملف CSS بيحطه المتصفح أول ما الصفحة تبدأ. المواقع اللي ليها استثناءات في القايمة بتتساب، وhideStart بيتصرف فيها */
const oddHosts = (L) => [...new Set([...L.ng, ...L.nh, ...Object.keys(L.x).filter((h) => L.x[h].some((s) => L.g.has(s) || L.c.includes(s)))])].filter((h) => !h.endsWith('.*'));
async function veil(free) {
  const [had] = await chrome.scripting.getRegisteredContentScripts({ ids: ['veil'] }); if (!free) return had && chrome.scripting.unregisterContentScripts({ ids: ['veil'] }).catch(() => {});
  const L = await hideReady(), out = [...new Set([...free, ...oddHosts(L)])].map((h) => '*://*.' + h + '/*').sort(); if (had && JSON.stringify([...(had.excludeMatches || [])].sort()) === JSON.stringify(out)) return;
  const one = { id: 'veil', css: ['ads/hide.css'], matches: ['http://*/*', 'https://*/*'], excludeMatches: out, runAt: 'document_start', allFrames: true }; await (had ? chrome.scripting.updateContentScripts([one]) : chrome.scripting.registerContentScripts([one])).catch((e) => console.error(e));
}
/* يوتيوب محتاج ملف يشتغل قبل المشغّل نفسه، فبيتسجّل بس والمنع شغّال */
async function youTube(on) {
  const had = (await chrome.scripting.getRegisteredContentScripts({ ids: ['yt'] })).length > 0; if (had === on) return;
  if (on) await chrome.scripting.registerContentScripts([{ id: 'yt', js: ['yt.js'], matches: ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://www.youtube-nocookie.com/*'], runAt: 'document_start', world: 'MAIN', allFrames: true }]).catch(() => {}); else await chrome.scripting.unregisterContentScripts({ ids: ['yt'] }).catch(() => {});
}
function rules() {
  ruling = ruling.then(async () => {
    const o = optsOf(), add = []; let id = 1; const mine = [HOME]; data.rulesDay = dayKey(Date.now());
    for (const site of new Set([...Object.keys(o.limits), ...Object.keys(o.tlimits), ...o.focus.sites])) {
      const why = blockOf(site); if (!why) continue; const on = domainsOf(site), keep = OWN.filter((x) => x !== site && siteOf(x) === site);
      const not = (k) => (keep.length ? { [k]: keep } : {});
      add.push({ id: id++, priority: 30, action: { type: 'redirect', redirect: { url: SITE + '?' + why + '=' + encodeURIComponent(site) } }, condition: { requestDomains: on, ...not('excludedRequestDomains'), resourceTypes: ['main_frame'] } });
      add.push({ id: id++, priority: 30, action: { type: 'block' }, condition: { initiatorDomains: on, ...not('excludedInitiatorDomains'), excludedResourceTypes: ['main_frame'] } });
    }
    if (o.images) add.push({ id: id++, priority: 10, action: { type: 'block' }, condition: { excludedInitiatorDomains: mine, resourceTypes: ['image'] } });
    if (o.video) { add.push({ id: id++, priority: 10, action: { type: 'block' }, condition: { resourceTypes: ['media'] } }); add.push({ id: id++, priority: 10, action: { type: 'block' }, condition: { requestDomains: VIDEO, excludedResourceTypes: ['main_frame'] } }); }
    if (o.ads) {
      const free = [HOME, ...o.adsOk.flatMap(domainsOf)]; add.push({ id: id++, priority: 5, action: { type: 'allowAllRequests' }, condition: { requestDomains: free, resourceTypes: ['main_frame'] } }, { id: id++, priority: 5, action: { type: 'allow' }, condition: { initiatorDomains: free } }, { id: id++, priority: 4, action: { type: 'redirect', redirect: { extensionPath: '/ima.js' } }, condition: { urlFilter: '||imasdk.googleapis.com/js/sdkloader/ima3.js', resourceTypes: ['script'] } });
    }
    if (o.safe.links) add.push({ id: id++, priority: 2, action: { type: 'redirect', redirect: { transform: { queryTransform: { removeParams: TRACKS } } } }, condition: { urlFilter: '=', resourceTypes: ['main_frame'], requestMethods: ['get'] } });
    if (o.safe.fake) add.push(...feedRules(() => id++));
    const want = [...(o.ads ? ['ads', 'adsMore', ...(o.adsHard ? ['adsHard'] : [])] : []), ...(o.safe.fake ? ['fake'] : []), ...(o.safe.links ? ['mine'] : [])], have = await chrome.declarativeNetRequest.getEnabledRulesets(), more = want.filter((x) => !have.includes(x)), less = have.filter((x) => !want.includes(x)); shareAll(); await veil(o.ads ? [HOME, ...o.adsOk.flatMap(domainsOf)] : null); await youTube(o.ads && !o.adsOk.includes('youtube.com'));
    if (more.length || less.length) await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds: more, disableRulesetIds: less }).catch((e) => { console.error(e); if (o.ads) add.push({ id: id++, priority: 1, action: { type: 'block' }, condition: { requestDomains: ADS, domainType: 'thirdParty', excludedResourceTypes: ['main_frame'] } }); }); // القايمة الكبيرة اترفضت: القصيرة تسدّ
    const old = await chrome.declarativeNetRequest.getDynamicRules(); await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map((x) => x.id), addRules: add });
  }).catch((e) => console.error(e));
  return ruling;
}
const midnight = () => chrome.alarms.create('day', { when: new Date().setHours(24, 0, 5, 0) });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'day') ready.then(() => { midnight(); badge(); return rules(); }); });
/* أقصى جودة ليوتيوب: بنطلبها من مشغّل يوتيوب نفسه. بتنزّل الجودة لو عدّت الحد، ومابترفعهاش */
const QUALITY = ['', 'hd1080', 'hd720', 'large', 'medium', 'small', 'tiny'];
function cap(q, low) {
  const old = window.addadCap; window.addadQuality = ''; window.addadCap = { q, low, up: !!(old && (old.up || (old.q && old.q !== q))) }; if (window.addadCapOn || (!q && !low)) return; window.addadCapOn = true; let was = ''; // addadQuality بتاعة نسخة 1.8: بنفضّيها عشان ماتشتغلش مع دي
  const all = ['highres', 'hd2880', 'hd2160', 'hd1440', 'hd1080', 'hd720', 'large', 'medium', 'small', 'tiny'];
  const check = () => {
    try {
      const { q, low } = window.addadCap, p = document.getElementById('movie_player'); if (!p || !p.setPlaybackQualityRange) return;
      const pick = (i) => { const best = p.getAvailableQualityLevels().find((x) => x !== 'auto' && all.indexOf(x) >= i); if (best) p.setPlaybackQualityRange(best, best); };
      if (window.addadCap.up && !document.hidden) { window.addadCap.up = false; if (q) pick(all.indexOf(q)); else p.setPlaybackQualityRange('auto', 'auto'); return; } // الحد اتغيّر: الفيديو المفتوح يمشي معاه
      const away = low && document.hidden && !document.pictureInPictureElement, top = away ? Math.max(all.indexOf('small'), all.indexOf(q)) : all.indexOf(q);
      if (!away && was) { const back = Math.max(all.indexOf(was), top); was = ''; pick(back); return; }
      if (top < 0) return; const now = all.indexOf(p.getPlaybackQuality()); if (now < 0 || now >= top) return;
      if (away && !was) was = all[now]; pick(top);
    } catch (e) { /* يوتيوب غيّر المشغّل */ }
  };
  setInterval(check, 700); document.addEventListener('visibilitychange', () => setTimeout(check, 50));
}
const isYouTube = (u) => /(^|\.)youtube\.com$/.test(hostOf(u || ''));
const capTab = (t) => chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', func: cap, args: [optsOf().quality, optsOf().bgLow] }).catch(() => {});
const capAll = () => chrome.tabs.query({ url: '*://*.youtube.com/*' }).then((l) => l.forEach(capTab));
chrome.tabs.onUpdated.addListener((id, x, t) => { if (x.status && isYouTube(t.url)) ready.then(() => { if (optsOf().quality || optsOf().bgLow) capTab(t); }); });
/* إمتى شغّلت كل توفير، عشان نقارن الاستهلاك قبله وبعده */
function marks(o, n) {
  const m = { ...data.marks }, on = (x) => ({ ...(x.quality ? { 'youtube.com': 'quality' } : {}), ...Object.fromEntries(Object.keys(x.tlimits).map((s) => [s, 'time'])), ...Object.fromEntries(Object.keys(x.limits).map((s) => [s, 'limit'])), ...Object.fromEntries(x.noShare.map((s) => [s, 'share'])) }), was = on(o), now = on(n);
  for (const s of Object.keys(now)) if (!Object.hasOwn(was, s) || !Object.hasOwn(m, s)) m[s] = { t: Date.now(), why: now[s] };
  for (const s of Object.keys(m)) if (!Object.hasOwn(now, s)) delete m[s];
  data.marks = m;
}
/* رقم سري على الإعدادات. بيتحفظ متشفّر، وبعد 5 محاولات غلط بيستنى 5 دقايق */
let openTill = 0, tries = { n: 0, till: 0 };
const GUARDED = ['opts', 'limit', 'quality', 'hot', 'track', 'clear', 'restore', 'plan', 'reload', 'device'];
const locked = () => !!data.pin && Date.now() > openTill;
const hashPin = async (p, salt) => { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(p), 'PBKDF2', false, ['deriveBits']); return [...new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 2e5, salt: new Uint8Array(salt) }, k, 256))].join(','); };
async function pin(b) {
  if (data.pin) {
    if (b.lock === true) { openTill = 0; chrome.storage.session.set({ openTill }); return { data: report() }; }
    if (Date.now() < tries.till) return { error: 'PIN_WAIT' };
    if ((await hashPin(String(b.pin || ''), data.pin.salt)) !== data.pin.hash) { tries.n++; if (tries.n >= 5) tries = { n: 0, till: Date.now() + 3e5 }; chrome.storage.session.set({ tries }); return { error: 'PIN_BAD' }; }
    tries = { n: 0, till: 0 }; if (b.off === true) { delete data.pin; save(); } else openTill = Date.now() + 6e5;
  } else {
    if (!/^\d{4,8}$/.test(String(b.pin))) return { error: 'PIN_SHAPE' }; const salt = [...crypto.getRandomValues(new Uint8Array(16))]; data.pin = { salt, hash: await hashPin(String(b.pin), salt) }; openTill = 0; save();
  }
  chrome.storage.session.set({ tries, openTill }); return { data: report() };
}
/* أرقام جهاز تاني من ملف نسخته: بنحفظ مجموع كل يوم وأكتر المواقع بس، ومابتدخلش على أرقام الجهاز ده */
function device(b) {
  const name = String(b.name || '').trim().slice(0, 30); if (!name) return { error: 'BAD_FILE' }; const all = { ...data.other };
  if (b.remove === true) delete all[name];
  else {
    const x = b.file && b.file.addad === 1 && b.file.data; if (!x || x.v !== 1 || !x.days || typeof x.days !== 'object' || (!Object.hasOwn(all, name) && Object.keys(all).length >= 10)) return { error: 'BAD_FILE' }; const days = {}, sites = {}, from = dayKey(Date.now() - 62 * 864e5), num = (n) => Number.isFinite(n) && n >= 0 && n < 1e15;
    for (const [k, d] of Object.entries(x.days)) { if (!/^\d{4}-\d\d-\d\d$/.test(k) || !d || typeof d !== 'object') return { error: 'BAD_FILE' }; if (k < from) continue; let t = 0; for (const [s, n] of Object.entries(d.sites || {})) { if (!Array.isArray(n) || !num(n[0]) || !num(n[1]) || !/^[a-z0-9.:[\]-]{1,253}$/i.test(s)) return { error: 'BAD_FILE' }; t += n[0] + n[1]; if (k >= dayKey(cycleOf(Date.now(), data.plan.day).start)) sites[s] = (Object.hasOwn(sites, s) ? sites[s] : 0) + n[0] + n[1]; } if (Array.isArray(d.total) && d.total.every(num)) t += d.total[0] + d.total[1]; days[k] = t; }
    all[name] = { at: num(b.file.at) ? b.file.at : Date.now(), days, sites: Object.entries(sites).sort((p, q) => q[1] - p[1]).slice(0, 10) };
  }
  data.other = all; save(); return { data: report() };
}
const cleanSites = (l) => (Array.isArray(l) ? [...new Set(l.map((x) => pageSite(String(x))))].filter((x) => /^[a-z0-9.-]{3,253}$/.test(x) && x.includes('.')).slice(0, 200) : []);
const MEETQ = { cam: ['', 'mid', 'low'], seen: ['', 'low', 'off'], mic: ['', 'low'] }, meetOf = (m) => Object.fromEntries(Object.entries(MEETQ).map(([k, l]) => [k, m && l.includes(m[k]) ? m[k] : '']));
function setOpts(b) {
  const o = optsOf(), n = { limits: {}, video: b.video === true, images: b.images === true, spike: b.spike === true, badge: b.badge === true, quality: QUALITY.includes(b.quality) ? b.quality : '', dayMb: b.dayMb === undefined ? o.dayMb : Number(b.dayMb), noShare: Array.isArray(b.noShare) ? [...new Set(b.noShare.map((x) => pageSite(String(x))))].filter((x) => /^[a-z0-9.-]{3,253}$/.test(x) && x.includes('.')).slice(0, 100) : o.noShare, focus: o.focus, hot: o.hot, ...Object.fromEntries(['bgLow', 'ads', 'adsHard', 'timeOn', 'guard'].map((k) => [k, b[k] === undefined ? o[k] : b[k] === true])), tlimits: o.tlimits, adsOk: b.adsOk === undefined ? o.adsOk : cleanSites(b.adsOk), safe: o.safe, meet: b.meet === undefined ? o.meet : meetOf(b.meet), shareOk: b.shareOk === undefined ? o.shareOk : cleanSites(b.shareOk) }, l = Object.entries(b.limits && typeof b.limits === 'object' ? b.limits : {});
  if (b.tlimits !== undefined) {
    const e = Object.entries(b.tlimits && typeof b.tlimits === 'object' ? b.tlimits : {}).map(([s, m]) => [pageSite(s), Number(m)]); if (e.length > 50 || e.some(([s, m]) => s === HOME || !/^[a-z0-9.-]{3,253}$/.test(s) || !s.includes('.') || !(m >= 1 && m <= 1440))) return false;
    n.tlimits = Object.fromEntries(e);
  }
  if (b.focus !== undefined) {
    const f = b.focus || {}, time = (x) => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x), sites = Array.isArray(f.sites) ? [...new Set(f.sites.map((x) => pageSite(String(x).toLowerCase())))] : [];
    if (!time(f.a) || !time(f.z) || f.a === f.z || sites.length > 50 || sites.some((x) => x === HOME || !/^[a-z0-9.-]{3,253}$/.test(x) || !x.includes('.')) || !Array.isArray(f.days) || !f.days.every((x) => Number.isInteger(x) && x >= 0 && x < 7)) return false;
    n.focus = { on: f.on === true && sites.length > 0 && f.days.length > 0, sites, a: f.a, z: f.z, days: [...new Set(f.days)] };
  }
  if (l.length > 50 || !(n.dayMb >= 0 && n.dayMb <= 1e6)) return false;
  if (n.dayMb !== o.dayMb) for (const k of Object.keys(told)) if (/^day\d+:/.test(k)) delete told[k];
  for (const [name, v] of l) { const site = pageSite(name); if (site === HOME || !/^[a-z0-9.-]{3,253}$/.test(site) || !site.includes('.') || !v || !(v.mb >= 1 && v.mb <= 1e6)) return false; n.limits[site] = { mb: Number(v.mb), block: v.block === true, free: v.free === true ? dayKey(Date.now()) : (o.limits[site] || {}).free || '' }; if (v.free === false) n.limits[site].free = ''; }
  marks(o, n); data.opts = n; dismiss((x) => (x.about === 'day' && o.dayMb !== n.dayMb) || (x.about.startsWith('limit:') && JSON.stringify(o.limits[x.about.slice(6)]) !== JSON.stringify(n.limits[x.about.slice(6)])) || (x.about.startsWith('time:') && o.tlimits[x.about.slice(5)] !== n.tlimits[x.about.slice(5)])); for (const k of Object.keys(told)) { const m = /^(?:full|near):.{10}(.+)$/.exec(k); if (m && JSON.stringify(o.limits[m[1]]) !== JSON.stringify(n.limits[m[1]])) delete told[k]; } chrome.storage.session.set({ told }); save(); badge(); for (const k of Object.keys(told)) if (/^tim/.test(k) && JSON.stringify(o.tlimits) !== JSON.stringify(n.tlimits)) delete told[k]; focusWas = focusNow(); focusAlarm(); pulse(); return true;
}
const ready = Promise.all([chrome.storage.local.get(['data', 'm:' + log.h, 'm:' + (log.h - 1)]), chrome.storage.session.get(['tabs', 'told', 'cur', 'openTill', 'tries', 'hurt', 'went'])]).then(([a, b]) => { if (a.data && a.data.v === 1) data = a.data; log.m = a['m:' + log.h] || {}; before = a['m:' + (log.h - 1)] || {}; if (!data.minutes) { data.minutes = Date.now(); save(); } if (b.tabs) tabs = b.tabs; if (b.told) told = b.told; if (b.cur) cur = b.cur; if (b.openTill) openTill = b.openTill; if (b.tries) tries = b.tries; if (b.hurt) hurt = b.hurt; if (b.went) went = b.went; })
  .then(() => chrome.tabs.query({})).then((l) => { for (const t of l) if (!tabs[t.id]) setTab(t.id, t.url); });
ready.then(() => { chrome.alarms.get('time').then((a) => { if (!a) chrome.alarms.create('time', { periodInMinutes: 1 }); }); pulse(); badge(); chrome.alarms.get('day').then((a) => { if (!a || a.scheduledTime > Date.now() + 25 * 36e5) midnight(); }); chrome.alarms.get('focus').then((a) => { if (!a && optsOf().focus.on) focusAlarm(); }); chrome.alarms.get('net').then((a) => { if (!a && netOf().on) netAlarm(); }); });

function save() {
  dirty = true; if (timer) return;
  timer = setTimeout(async () => {
    timer = 0; dirty = false; badge();
    const keys = Object.keys(data.days).sort(), old = dayKey(Date.now() - 62 * 864e5);
    for (const k of keys.slice(0, -400)) delete data.days[k];
    for (const k of keys) { const d = data.days[k]; if (d && k < old && Object.keys(d.sites).length) data.days[k] = { ...d, sites: {}, time: {}, total: total(d) }; } // بعد شهرين الإجمالي بس
    try { await chrome.storage.local.set({ data, ['m:' + log.h]: log.m }); saveError = ''; } catch (e) { saveError = 'SAVE_FAILED'; }
  }, 1000);
}
const KINDS = ['video', 'image', 'call', 'download', 'page'];
function add(site, down, up, rough, kind) {
  if (data.paused || !site || !(down > 0 || up > 0)) return;
  const k = dayKey(Date.now()), d = data.days[k] || (data.days[k] = { sites: {} });
  hitTab(Math.round(down) + Math.round(up)); const x = Object.hasOwn(d.sites, site) ? d.sites[site] : (d.sites[site] = [0, 0]);
  x[0] += Math.round(down); x[1] += Math.round(up); if (rough) d.rough = (d.rough || 0) + Math.round(down);
  const all = Math.round(down) + Math.round(up), h = new Date().getHours(), t = KINDS.includes(kind) ? kind : 'page';
  d.kinds = d.kinds || {}; d.kinds[t] = (d.kinds[t] || 0) + all; d.hours = d.hours || {}; d.hours[h] = (d.hours[h] || 0) + all; note(site, all); save();
}

/* ---------- الطلبات ---------- */
const open = new Map();     // طلبات لسه شغّالة: رقم الطلب -> معلوماته
const waiting = new Map();  // ردود من غير حجم أو وقفت في النص: مستنية قياس الصفحة
const early = new Map();    // قياس وصل قبل ما الطلب يخلص
const media = new Map();    // فيديو بلينك مباشر: الجزء اللي نزل
const filter = { urls: ['http://*/*', 'https://*/*'] };
// خدمات بتستاهل سطر لوحدها بدل ما تدوب في google.com أو microsoft.com
const OWN = ['meet.google.com', 'mail.google.com', 'drive.google.com', 'docs.google.com', 'photos.google.com', 'teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft'];
const pageSite = (host) => (OWN.includes(host) ? host : siteOf(host));
const hostOf = (u) => { try { return new URL(u).hostname; } catch (e) { return ''; } };
const keyOf = (tab, url) => tab + '|' + url.split('#')[0];
const header = (d, n) => { const h = (d.responseHeaders || []).find((x) => x.name.toLowerCase() === n); return h ? h.value : null; };
function trim(m, n) { while (m.size > n) m.delete(m.keys().next().value); }
const isPage = (u) => /^https?:/.test(u || '');
function setTab(id, url) { if (isPage(url)) { tabs[id] = pageSite(hostOf(url)); chrome.storage.session.set({ tabs }); } }
/* الموقع = الصفحة المفتوحة في التاب. الطلب من الصفحة نفسها بيقول هو جاي منين، ومن إطار جواها بنرجع لعنوان التاب */
function siteFor(d) {
  const from = isPage(d.initiator) ? pageSite(hostOf(d.initiator)) : '';
  if (d.type === 'main_frame') return pageSite(hostOf(d.url));
  if (d.tabId >= 0 && d.frameId > 0 && tabs[d.tabId]) return tabs[d.tabId];
  return from || tabs[d.tabId] || pageSite(hostOf(d.url));
}
const isFile = (d) => /attachment/i.test(header(d, 'content-disposition') || '') || (d.type === 'main_frame' && /octet-stream|zip|x-msdownload|x-rar|7z|android/i.test(header(d, 'content-type') || ''));
function kindOf(d) {
  const t = header(d, 'content-type') || '', h = hostOf(d.url);
  if (isFile(d)) return 'download';
  if (d.type === 'media' || /^(video|audio)\/|yt-ump|mpegurl|dash\+xml/i.test(t) || h.endsWith('googlevideo.com') || h.endsWith('nflxvideo.net')) return 'video';
  return d.type === 'image' || /^image\//i.test(t) ? 'image' : 'page';
}
const on = (ev, fn, extra) => ev.addListener((d) => { ready.then(() => { curTab = d.tabId; fn(d); }); }, filter, extra);

on(chrome.webRequest.onBeforeRequest, (d) => {
  let up = 0; const b = d.requestBody;
  if (b && b.raw) for (const p of b.raw) up += p.bytes ? p.bytes.byteLength : 0;
  else if (b && b.formData) for (const [k, v] of Object.entries(b.formData)) for (const x of v) up += k.length + String(x).length + 2;
  open.set(d.requestId, { site: siteFor(d), up }); trim(open, 5000);
}, ['requestBody']);
on(chrome.webRequest.onHeadersReceived, (d) => {
  const o = open.get(d.requestId) || {}; o.site = o.site || siteFor(d); o.len = lengthOf(d); o.enc = header(d, 'content-encoding'); o.kind = kindOf(d);
  if (o.kind === 'download') { if (isPage(d.initiator)) o.site = pageSite(hostOf(d.initiator)); }
  else if (d.type === 'main_frame' && d.tabId >= 0 && d.statusCode < 300 && d.statusCode !== 204) setTab(d.tabId, d.url);
  const m = /\/(\d+)$/.exec(header(d, 'content-range') || ''); if (m) o.whole = Number(m[1]);
  open.set(d.requestId, o);
}, ['responseHeaders']);
function lengthOf(d) {
  if (d.method === 'HEAD' || d.statusCode === 304 || d.statusCode === 204) return 0;
  const n = header(d, 'content-length'); return n !== null && /^\d+$/.test(n) ? Number(n) : null;
}
/* بنعدّ الرد وهو نازل، مش لما يخلص: جزء الفيديو الواحد ممكن يبقى 25 ميجا، والحد لازم يحس بيه بدري */
on(chrome.webRequest.onResponseStarted, (d) => {
  const o = open.get(d.requestId); if (!o || d.fromCache || isLocal(d.ip) || d.type === 'media' || o.kind === 'download' || d.statusCode >= 300 || o.len === 0) return;
  const key = keyOf(d.tabId, d.url), e = early.get(key), w = { site: o.site, kind: o.kind, enc: o.enc, max: o.len === null || o.len === undefined ? Infinity : o.len };
  early.delete(key); o.live = w; waiting.set(key, w); trim(waiting, 3000); if (e) finish(w, e, key);
}, ['responseHeaders']);
function finish(w, e, key) { if (e.exact === undefined) return take(w, e.n); waiting.delete(key); exact(w, e.exact); }
function exact(w, n) { const b = Math.min(n, w.max === undefined ? Infinity : w.max) - (w.got || 0); w.got = (w.got || 0) + Math.max(0, b); add(w.site, b, 0, false, w.kind); }
on(chrome.webRequest.onCompleted, (d) => {
  const o = open.get(d.requestId) || { site: siteFor(d), up: 0 }; open.delete(d.requestId);
  if (d.fromCache || isLocal(d.ip)) return;
  const kind = o.kind || kindOf(d); add(o.site, 0, o.up || 0, false, kind);
  const len = lengthOf(d), key = keyOf(d.tabId, d.url);
  if (o.live) { if (len !== null) { if (waiting.get(key) === o.live) waiting.delete(key); exact(o.live, len); } return; }
  if (len !== null) { early.delete(key); if (d.type === 'media') seen(key, o.whole || len, len); return add(o.site, len, 0, false, kind); }
  if (kind === 'download') return file(d.url, { site: o.site });
  settle(key, { site: o.site, kind, enc: header(d, 'content-encoding') });
}, ['responseHeaders']);
on(chrome.webRequest.onErrorOccurred, (d) => {
  if (d.error === 'net::ERR_BLOCKED_BY_CLIENT') refused(d);
  const o = open.get(d.requestId); open.delete(d.requestId);
  if (!o || d.fromCache || isLocal(d.ip) || o.len === undefined) return; // وقف قبل ما أي حاجة تنزل
  add(o.site, 0, o.up || 0, false, o.kind);
  const key = keyOf(d.tabId, d.url);
  if (o.kind === 'download') return file(d.url, { site: o.site });
  if (o.live) return; // اللي نزل منه اتعدّ وهو نازل
  if (d.type === 'media') { const m = seen(key, o.whole || o.len || 0, 0); m.site = o.site; return mediaAdd(m); }
  settle(key, { site: o.site, kind: o.kind, enc: o.enc, max: o.len === null ? Infinity : o.len });
});
/* تنزيل من غير حجم أو اتلغى في النص: قايمة التنزيلات في المتصفح عارفة نزل منه كام */
async function file(url, w, tries = 0) {
  const list = await chrome.downloads.search({ orderBy: ['-startTime'], limit: 50 }).catch(() => []);
  const x = list.find((i) => i.finalUrl === url || i.url === url);
  if ((!x || x.state === 'in_progress') && tries < 5) return setTimeout(() => file(url, w, tries + 1), 700);
  curTab = -1; if (x) add(w.site, Math.max(x.bytesReceived, got.get(x.id) || 0), 0, false, 'download');
}
// المتصفح بيصفّر رقم التنزيل لما يتلغي، فبنتابعه كل ثانية وهو نازل
const got = new Map(); let follow = 0;
async function progress() {
  const list = await chrome.downloads.search({ state: 'in_progress' }).catch(() => []);
  for (const x of list) if (x.bytesReceived > 0) got.set(x.id, x.bytesReceived);
  trim(got, 200); if (!list.length) { clearInterval(follow); follow = 0; }
}
chrome.downloads.onCreated.addListener(() => { if (!follow) follow = setInterval(progress, 1000); });
/* رد من غير حجم: ناخد قياس الصفحة لو وصل، أو نستناه */
function settle(key, w) {
  const e = early.get(key);
  if (e) { early.delete(key); if (e.exact) return add(w.site, Math.min(e.exact, w.max || Infinity), 0, false, w.kind); take(w, e.n); }
  waiting.set(key, w); trim(waiting, 3000);
}
// قياس الصفحة بعد فك الضغط، فالنص المضغوط بيتقدّر بربع حجمه
function take(w, n) { const b = Math.min(w.enc ? n / 4 : n, (w.max === undefined ? Infinity : w.max) - (w.got || 0)); if (b > 0) { w.got = (w.got || 0) + b; add(w.site, b, 0, !!w.enc, w.kind); } }
function seen(key, whole, full) { const m = media.get(key) || { part: 0, got: 0 }; m.whole = whole || m.whole; m.got += full; media.set(key, m); trim(media, 300); return m; }
function mediaAdd(m) { const b = m.part * (m.whole || 0) - m.got; if (b > 0 && m.site) { m.got += b; add(m.site, b, 0, true, 'video'); } }

/* ---------- الرسايل ---------- */
function measured(m, tab, page) {
  curTab = tab;
  if (m.type === 'live') { const ok = (n) => Number.isFinite(n) && n >= 0 && n < 2 ** 30; if (ok(m.down) && ok(m.up)) { const s = isPage(page) ? pageSite(hostOf(page)) : tabs[tab]; add(s, m.down, m.up, false, m.call ? 'call' : 'page'); if (m.call) shared(s, m.down, m.up); } return; }
  if (m.type === 'media') {
    if (!(m.part >= 0 && m.part <= 1)) return;
    const x = seen(keyOf(tab, m.url), 0, 0); x.part = Math.max(x.part, m.part); return mediaAdd(x);
  }
  for (const it of (Array.isArray(m.list) ? m.list : []).slice(0, 2000)) {
    const [url, n] = it; if (typeof url !== 'string' || !Number.isFinite(n) || n < 0 || n > 2 ** 40) continue;
    const key = keyOf(tab, url), w = waiting.get(key);
    if (w && m.type === 'exact' && n === 0) continue; // طلب اتلغى: المتصفح بيقول صفر، واللي نزل بيتقاس من الصفحة
    if (w && m.type === 'exact') { waiting.delete(key); exact(w, n); continue; }
    if (w) { take(w, n); continue; }
    const e = early.get(key) || { n: 0 }; if (m.type === 'exact') e.exact = n; else e.n += n;
    early.delete(key); early.set(key, e); trim(early, 3000);
  }
}
const total = (d) => Object.values(d.sites).reduce((a, n) => [a[0] + n[0], a[1] + n[1]], d.total ? [...d.total] : [0, 0]);
function range(from) {
  const sites = {}, kinds = {}, hours = Array(24).fill(0); let down = 0, up = 0, rough = 0;
  for (const [k, d] of Object.entries(data.days)) {
    if (k < from) continue; const t = total(d); down += t[0]; up += t[1]; rough += d.rough || 0;
    for (const [n, v] of Object.entries(d.kinds || {})) kinds[n] = (kinds[n] || 0) + v;
    for (const [n, v] of Object.entries(d.hours || {})) if (n >= 0 && n < 24) hours[n] += v;
    for (const [s, n] of Object.entries(d.sites)) { const x = Object.hasOwn(sites, s) ? sites[s] : (sites[s] = [0, 0]); x[0] += n[0]; x[1] += n[1]; }
  }
  const list = Object.entries(sites).map(([site, n]) => ({ site, down: n[0], up: n[1] })).sort((a, b) => b.down + b.up - a.down - a.up);
  return { down, up, total: down + up, measured: down + up, home: null, rough, kinds, hours, count: list.length, sites: list.slice(0, 200) };
}
/* التصفير: بنحفظ قراءة اللحظة دي، والفرق عنها هو الرقم. أرقام الأيام نفسها مابتتمسحش */
function trip() {
  const b = data.trip; if (!b) return null; const sites = {};
  for (const [k, d] of Object.entries(data.days)) {
    if (k < b.day) continue;
    for (const [n, v] of Object.entries(d.sites)) { const o = k === b.day && Object.hasOwn(b.sites, n) ? b.sites[n] : [0, 0], x = Math.max(0, v[0] - o[0]), y = Math.max(0, v[1] - o[1]); if (x + y > 0) { const z = Object.hasOwn(sites, n) ? sites[n] : (sites[n] = [0, 0]); z[0] += x; z[1] += y; } }
  }
  const list = Object.entries(sites).map(([site, n]) => ({ site, down: n[0], up: n[1] })).sort((p, q) => q.down + q.up - p.down - p.up), down = list.reduce((a, s) => a + s.down, 0), up = list.reduce((a, s) => a + s.up, 0);
  return { t: b.t, total: down + up, down, up, measured: down + up, home: null, count: list.length, sites: list.slice(0, 200), kinds: {}, hours: [] };
}
function reset(b) {
  const good = (l) => (Array.isArray(l) ? l : []).filter((x) => x && [x.from, x.to, x.total].every((n) => Number.isFinite(n) && n >= 0)).map((x) => ({ from: x.from, to: x.to, total: x.total, top: String(x.top || '').slice(0, 253) }));
  const o = b.old; // نقل التصفير اللي كان محفوظ في صفحة الموقع قبل 1.8
  if (o) {
    if (data.trip || !Number.isFinite(o.t) || !/^\d{4}-\d\d-\d\d$/.test(o.day) || !o.sites || typeof o.sites !== 'object') return;
    data.trip = { t: o.t, day: o.day, sites: Object.fromEntries(Object.entries(o.split || o.sites).map(([n, v]) => [n, (Array.isArray(v) ? v : [v, 0]).map((x) => Number(x) || 0)])) }; data.trips = good(b.log).slice(0, 50);
  } else {
    const was = trip(), t = Date.now(), day = dayKey(t), d = data.days[day];
    if (was && was.total > 0) data.trips = [{ from: was.t, to: t, total: was.total, top: was.sites[0].site }, ...(data.trips || [])].slice(0, 50);
    data.trip = { t, day, sites: d ? JSON.parse(JSON.stringify(d.sites)) : {} };
  }
  badge(); save();
}
const times = (from) => { const o = {}; for (const [k, d] of Object.entries(data.days)) if (k >= from) for (const [s, n] of Object.entries(d.time || {})) o[s] = (Object.hasOwn(o, s) ? o[s] : 0) + n; return o; };
function report() {
  const t = Date.now(), cy = cycleOf(t, data.plan.day), start = dayKey(cy.start), wk = new Date(t); wk.setDate(wk.getDate() - 6);
  const days = []; for (const d = new Date(cy.start); dayKey(d) <= dayKey(t); d.setDate(d.getDate() + 1)) { const k = dayKey(d), x = data.days[k]; days.push({ d: k, total: x ? total(x)[0] + total(x)[1] : 0, home: null }); }
  let left = 0; for (const d = new Date(new Date(t).setHours(0, 0, 0, 0)); d < cy.end; d.setDate(d.getDate() + 1)) left++;
  const before = data.plan.beforeCycle === start ? data.plan.before : 0, month = range(start);
  return { since: data.since, today: range(dayKey(t)), week: range(dayKey(wk)), month, days, plan: { gb: data.plan.gb, day: data.plan.day, before, used: month.total + before * 2 ** 30, start, end: dayKey(cy.end), left }, track: { on: !data.paused, auto: true, error: '' }, home: false, computer: true, saveError, trip: trip(), trips: data.trips || [], time: { today: times(dayKey(t)), week: times(dayKey(wk)) }, blocked: { today: (data.days[dayKey(t)] || {}).blocked || 0, week: Object.entries(data.days).reduce((a, [k, d]) => a + (k >= dayKey(wk) ? d.blocked || 0 : 0), 0) }, alerts: (data.alerts || []).slice(0, 50), notes: notes(), peers: data.peers || {}, safeN: data.safeN || {}, feedAt: (data.feed && data.feed.t) || 0, gone: Object.fromEntries(Object.entries(data.gone || {}).map(([s, l]) => [s, l.length])), marks: data.marks || {}, pin: { on: !!data.pin, locked: locked() }, other: data.other || {}, opts: optsOf(), over: Object.keys(optsOf().limits).filter(isOver) };
}
/* ---------- الراوتر: قراءة بس، وعناوين شبكة البيت بس ---------- */
const KIND = [['zyxel', /zyxel|zycoo|VMG\d{4}/i], ['mikrotik', /mikrotik|routeros|webfig/i], ['openwrt', /openwrt|\bluci\b/i], ['tplink', /tp-?link|archer/i], ['huawei', /huawei|EchoLife|\bHG\d{3}/i], ['zte', /\bzte\b|ZXHN/i], ['asus', /asuswrt|\basus\b/i], ['dlink', /d-?link/i], ['netgear', /netgear/i], ['tenda', /tenda/i]];
function privateHost(raw) {
  const m = /^(?:(https?):\/\/)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?\/?$/i.exec(String(raw || '').trim()); if (!m) return { error: 'BAD_ADDRESS' };
  const p = m.slice(2, 6).map(Number); if (p.some((n) => n > 255) || Number(m[6] || 1) > 65535) return { error: 'BAD_ADDRESS' };
  if (!(p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168))) return { error: 'NOT_PRIVATE' };
  return { host: p.join('.') + (m[6] ? ':' + m[6] : ''), tries: m[1] ? [m[1].toLowerCase()] : ['https', 'http'] };
}
/* ردّ = رقم أي حالة. شهادة الراوتر اللي ماتوافقش عليها في المتصفح بتبان كأنه مش بيرد */
// أي ردّ من الراوتر كفاية، حتى لو تحويل لصفحة تانية. ومابنمشيش ورا التحويل
const answers = (host) => Promise.any(['http', 'https'].map((x) => fetch(x + '://' + host + '/', { cache: 'no-store', credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(4000) }))).then(() => true, () => false);
async function probe(raw) {
  const a = privateHost(raw); if (a.error) return a; let best = null;
  for (const scheme of a.tries) {
    const origin = scheme + '://' + a.host, t = performance.now();
    try {
      const q = await fetch(origin + '/', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(4000) }), ms = Math.round(performance.now() - t), end = new URL(q.url);
      if (end.hostname !== a.host.split(':')[0]) continue; const text = (await q.text()).slice(0, 2e5), title = ((/<title[^>]*>([^<]{0,120})/i.exec(text) || [])[1] || '').trim(), hit = KIND.find(([, re]) => re.test(title + ' ' + (q.headers.get('server') || '') + ' ' + text));
      best = { origin: end.origin, host: a.host, kind: hit ? hit[0] : '', title, ms, reachable: true, encrypted: end.protocol === 'https:' }; break;
    } catch (e) { /* الطريقة التانية */ }
  }
  if (best) return best; const t = performance.now(), up = await answers(a.host);
  return { origin: (up ? 'http' : a.tries[0]) + '://' + a.host, host: a.host, kind: '', title: '', ms: up ? Math.round(performance.now() - t) : null, reachable: up, encrypted: false };
}
/* فحص خفيف: بيجرّب كل عنوان في الشبكة ويرجّع اللي بيرد على http/https. مفيش MAC ولا اسم */
async function lanScan() {
  const known = netOf().host, gw = (known || (await findRouter()) || '').split(':')[0];
  if (!known && /^\d+\.\d+\.\d+\.\d+$/.test(gw)) { data.net = { ...netOf(), host: gw }; save(); }
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(gw)) return { devices: [], webOnly: true, noGateway: true };
  const base = gw.split('.').slice(0, 3).join('.'), up = [];
  const hit = (ip) => Promise.any(['http://' + ip + '/', 'https://' + ip + '/'].map((u) => fetch(u, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(1100) }))).then(() => up.push(ip), () => {});
  const ips = Array.from({ length: 254 }, (_, i) => base + '.' + (i + 1));
  for (let i = 0; i < ips.length; i += 40) await Promise.all(ips.slice(i, i + 40).map(hit));
  return { devices: up.sort((a, c) => Number(a.split('.')[3]) - Number(c.split('.')[3])).map((ip) => ({ ip, mac: 'ip-' + ip, name: '', router: ip === gw, self: false, randomMac: false })), webOnly: true, gateway: gw };
}
const COMMON = ['192.168.1.1', '192.168.0.1', '192.168.100.1', '192.168.8.1', '192.168.2.1', '192.168.1.254', '10.0.0.1', '10.0.0.138'];
async function findRouter() { const l = await Promise.all(COMMON.map(probe)), x = l.find((y) => y.reachable); return x ? x.host : null; }
/* ---------- مراقبة النت: كل دقيقة، ومقفولة لحد ما تشغّلها ---------- */
const netOf = () => ({ on: false, host: '', since: 0, last: 0, fails: 0, first: 0, cur: null, list: [], ...data.net });
const alive = (u) => fetch(u, { cache: 'no-store', credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(5000) }).then((x) => x.status === 204, () => false);
async function netTick(now = Date.now()) {
  if (!netOf().on) return; const up = (await alive('http://cp.cloudflare.com/generate_204')) || (await alive('http://www.gstatic.com/generate_204')), lan = up || (netOf().host ? await answers(netOf().host) : null), n = netOf(); if (!n.on) return;
  const shut = (to) => { n.list = [{ ...n.cur, to }, ...n.list].slice(0, 500); n.cur = null; };
  if (now - n.last > 18e4) { if (n.cur) shut(n.last); n.fails = 0; } // الجهاز كان نايم: مانعدّش النوم انقطاع
  if (up) { if (n.cur) { const from = n.cur.from; shut(now); tell('النت رجع', 'كان واقف ' + Math.max(1, Math.round((now - from) / 6e4)) + ' دقيقة.'); } n.fails = 0; }
  else { n.fails++; if (n.fails === 1) n.first = now; if (n.fails >= 2 && !n.cur) n.cur = { from: n.first, kind: lan === null ? 'unknown' : lan ? 'line' : 'lan' }; }
  n.last = now; data.net = n; save();
}
const netAlarm = () => (netOf().on ? chrome.alarms.create('net', { periodInMinutes: 1 }) : chrome.alarms.clear('net'));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'net') return ready.then(() => netTick()); });
async function netSet(b) {
  const given = b.address ? privateHost(b.address).host || '' : '', found = b.on === true && !given && !netOf().host ? (await findRouter()) || '' : '', n = netOf(), host = given || n.host || found;
  if (b.erase === true) Object.assign(n, { list: [], cur: null, since: Date.now() });
  if (typeof b.on === 'boolean') { if (n.cur && !b.on) { n.list = [{ ...n.cur, to: n.last }, ...n.list]; n.cur = null; } if (b.on && !n.on) Object.assign(n, { since: n.since || Date.now(), last: 0, fails: 0 }); n.on = b.on; }
  data.net = { ...n, host }; save(); await netAlarm(); if (b.on === true) await netTick(); return netOf();
}
/* استرجاع نسخة: لكل يوم بناخد الأكبر من النسخة أو الموجود، فمفيش رقم بينقص. الإعدادات بترجع لو مفيش إعدادات هنا */
function restore(b) {
  const x = b.data, num = (n) => Number.isFinite(n) && n >= 0 && n < 1e15, pair = (p) => Array.isArray(p) && p.length === 2 && p.every(num), map = (m) => (m && typeof m === 'object' && !Array.isArray(m) ? m : {});
  if (b.addad !== 1 || !x || x.v !== 1 || !x.days || typeof x.days !== 'object') return { error: 'BAD_FILE' }; const got = []; 
  for (const [k, d] of Object.entries(x.days)) {
    if (!/^\d{4}-\d\d-\d\d$/.test(k) || !d || typeof d !== 'object' || (d.total && !pair(d.total)) || !Object.entries(map(d.sites)).every(([s, n]) => /^[a-z0-9.:[\]-]{1,253}$/i.test(s) && pair(n))) return { error: 'BAD_FILE' };
    const nums = (m) => Object.fromEntries(Object.entries(map(m)).filter(([n, v]) => /^[a-z0-9]{1,12}$/.test(n) && num(v)));
    got.push([k, { sites: { ...map(d.sites) }, ...(d.total ? { total: d.total } : {}), kinds: nums(d.kinds), hours: nums(d.hours), time: Object.fromEntries(Object.entries(map(d.time)).filter(([s, v]) => /^[a-z0-9.:[\]-]{1,253}$/i.test(s) && num(v) && v <= 9e4)), blocked: num(d.blocked) ? d.blocked : 0 }]);
  }
  let days = 0; const all = (d) => { const t = total(d); return t[0] + t[1]; };
  for (const [k, d] of got) if (!data.days[k] || all(d) > all(data.days[k])) { data.days[k] = d; days++; }
  if (num(x.since)) data.since = Math.min(data.since, x.since);
  let settings = false; const o = optsOf();
  if (!Object.keys(o.limits).length && x.opts && setOpts({ ...o, ...x.opts, ...map(x.opts.hot) })) settings = true;
  const p = map(x.plan); if (!data.plan.gb && p.gb > 0 && p.gb <= 1e5 && Number.isInteger(p.day) && p.day >= 1 && p.day <= 31) { data.plan = { gb: p.gb, day: p.day, before: num(p.before) ? p.before : 0, beforeCycle: String(p.beforeCycle || '') }; settings = true; }
  save(); capAll(); shareAll(); return rules().then(shut).then(() => ({ data: { days, settings } }));
}
function site(what, b) {
  b = b && typeof b === 'object' ? b : {};
  if (locked() && GUARDED.includes(what) && !(what === 'reset')) return { error: 'LOCKED' };
  if (what === 'track') { data.paused = b.on !== true; badge(); save(); }
  else if (what === 'opts') { const ads = optsOf().ads; if (!setOpts(b)) return { error: 'BAD_LIMIT' }; capAll(); shareAll(); return rules().then(shut).then(() => { if (!ads && optsOf().ads) hideAds(); healAll(); return { data: report() }; }); }
  else if (what === 'reset') reset(b);
  else if (what === 'one') { // الموقع المفتوح قدامك، لنافذة الأيقونة
    const s = isPage(b.url) ? pageSite(hostOf(b.url)) : ''; return { data: s && s !== HOME && s.includes('.') ? { site: s, used: todayOf(s), time: timeOf(s), ads: (hurt[Number(b.id)] || {}).n || 0, adsOk: optsOf().adsOk.includes(s), gone: ((data.gone || {})[s] || []).length, limit: optsOf().limits[s] || null } : { site: '' } };
  } else if (what === 'limit') {
    const o = optsOf(), limits = { ...o.limits }, s = pageSite(String(b.site || '')); if (Number(b.mb) > 0) limits[s] = { mb: Number(b.mb), block: limits[s] ? limits[s].block : true, free: false }; else delete limits[s];
    if (!setOpts({ ...o, limits })) return { error: 'BAD_LIMIT' }; return rules().then(shut).then(() => { healAll(); return { data: report() }; });
  } else if (what === 'reload') { save(); setTimeout(() => chrome.runtime.reload(), 1500); return { data: { ok: true } }; }
  else if (what === 'pick') { const id = Number(b.id); return chrome.scripting.executeScript({ target: { tabId: id }, files: ['pick.js'] }).then(() => ({ data: report() }), () => ({ error: 'NO_PAGE' })); }
  else if (what === 'unhide') { const s = pageSite(String(b.site)), l = (data.gone || {})[s] || []; return gone(s, b.all === true ? [] : l.slice(0, -1)).then(() => ({ data: report() })); }
  else if (what === 'safe') { const o = optsOf(), k = String(b.k); if (!Object.hasOwn(o.safe, k)) return { error: 'BAD_LIMIT' }; data.opts = { ...o, safe: { ...o.safe, [k]: b.on === true } }; save(); if (k === 'fake' && b.on === true) feed().catch(() => {}); return rules().then(() => ({ data: report() })); }
  else if (what === 'meet') { const o = optsOf(), k = String(b.k); if (!Object.hasOwn(MEETQ, k) || !MEETQ[k].includes(b.v)) return { error: 'BAD_LIMIT' }; data.opts = { ...o, meet: { ...o.meet, [k]: b.v } }; save(); shareAll(); }
  else if (what === 'myip') return myIp().then((x) => (x ? { data: x } : { error: 'NO_NET' }));
  else if (what === 'guard') { // امنع المواقع تستعمل جهازك كسيرفر: للكل، أو اسمح لموقع
    const o = optsOf(), s = b.site === undefined ? '' : pageSite(String(b.site)); if (s && !cleanSites([s]).length) return { error: 'BAD_LIMIT' };
    data.opts = { ...o, guard: b.on === undefined ? o.guard : b.on === true, shareOk: !s ? o.shareOk : b.ok === true ? cleanSites([s, ...o.shareOk]) : o.shareOk.filter((x) => x !== s), noShare: s && b.ok === true ? o.noShare.filter((x) => x !== s) : o.noShare }; save(); shareAll();
  } else if (what === 'ads') { // درع الإعلانات: تشغيل، أو قوة، أو سماح لموقع واحد
    const o = optsOf(), was = o.ads, s = b.site === undefined ? '' : pageSite(String(b.site)); if (s && !cleanSites([s]).length) return { error: 'BAD_LIMIT' };
    data.opts = { ...o, ads: b.on === undefined ? o.ads : b.on === true, adsHard: b.hard === undefined ? o.adsHard : b.hard === true, adsOk: !s ? o.adsOk : b.ok === true ? cleanSites([s, ...o.adsOk]) : o.adsOk.filter((x) => x !== s) }; save();
    return rules().then(() => { if (optsOf().ads && (!was || (s && b.ok !== true))) hideAds(); healAll(); return { data: report() }; });
  } else if (what === 'hot') { // نت الموبايل: أقصى توفير بضغطة، والإعدادات القديمة محفوظة وبترجع زي ما كانت
    const o = optsOf(); if (b.on === true && !o.hot) data.opts = { ...o, hot: { quality: o.quality, video: o.video, images: o.images }, quality: ['small', 'tiny'].includes(o.quality) ? o.quality : 'medium', video: true, images: true }; else if (b.on !== true && o.hot) data.opts = { ...o, ...o.hot, hot: null };
    save(); capAll(); return rules().then(() => { healAll(); return { data: report() }; });
  } else if (what === 'quality') { if (!QUALITY.includes(b.q)) return { error: 'BAD_LIMIT' }; const o = optsOf(); marks(o, { ...o, quality: b.q }); data.opts = { ...o, quality: b.q }; save(); capAll(); }
  else if (what === 'clear') { data = { ...blank(), opts: data.opts, pin: data.pin, marks: data.marks, other: data.other, net: data.net && { ...data.net, list: [], cur: null, since: Date.now() }, minutes: Date.now(), paused: data.paused, plan: { ...data.plan, before: 0 } }; log.m = {}; before = {}; told = {}; chrome.storage.session.set({ told }); rules(); save();
    chrome.storage.local.get(null).then((a) => chrome.storage.local.remove(Object.keys(a).filter((k) => k.startsWith('m:') && k !== 'm:' + log.h))); }
  else if (what === 'plan') {
    const gb = Number(b.gb), day = Number(b.day), before = Number(b.before || 0);
    if (!(gb >= 0 && gb <= 1e5) || !Number.isInteger(day) || day < 1 || day > 31 || !(before >= 0 && before <= 1e5)) return { error: 'BAD_PLAN' };
    data.plan = { gb, day, before, beforeCycle: dayKey(cycleOf(Date.now(), day).start) }; save();
  } else if (what === 'between') {
    const l = b.list; if (!Array.isArray(l) || l.length > 80 || !l.every((w) => Array.isArray(w) && w.length === 2 && w.every((n) => Number.isFinite(n) && n >= 0 && n < 1e14))) return { error: 'BAD_TIME' };
    return between(l).then((data) => ({ data }), () => ({ error: 'ERROR' }));
  } else if (what === 'router') return probe(b.address).then((x) => (x.error ? x : { data: x }));
  else if (what === 'net') return netSet(b).then((x) => ({ data: x }));
  else if (what === 'gateway') return findRouter().then((gateway) => ({ data: { gateway } }));
  else if (what === 'scan') return lanScan().then((data) => ({ data }));
  else if (what === 'seen') { const id = String(b.id || ''); dismiss((x) => id === 'all' || x.id === id); }
  else if (what === 'testAlert') return tell('تنبيه تجريبي', 'التنبيه هيفضل قدامك كده لحد ما تقفله من ×.', '', true).then(() => chrome.notifications.getPermissionLevel()).then((l) => ({ data: { sent: l === 'granted' } }), () => ({ data: { sent: false } }));
  else if (what === 'pin') return pin(b);
  else if (what === 'device') return device(b);
  else if (what === 'tabs') return liveTabs().then((list) => ({ data: { list } }));
  else if (what === 'closeTab') return chrome.tabs.remove(Number(b.id)).then(() => ({ data: { ok: true } }), () => ({ error: 'ERROR' }));
  else if (what === 'goTab') return chrome.tabs.update(Number(b.id), { active: true }).then((t) => chrome.windows.update(t.windowId, { focused: true })).then(() => ({ data: { ok: true } }), () => ({ error: 'ERROR' }));
  else if (what === 'alertsClear') { data.alerts = []; save(); }
  else if (what === 'backup') return { data: { addad: 1, at: Date.now(), data: { ...data, pin: undefined, other: undefined, notes: undefined } } };
  else if (what === 'restore') return restore(b);
  else if (what === 'export') return { data: { days: data.days } };
  else if (what) return { error: 'NOT_FOUND' };
  return { data: report() };
}
chrome.runtime.onMessage.addListener((m, from, reply) => {
  if (!m || from.id !== chrome.runtime.id) return;
  if (m.type === 'popup') { if (from.url !== chrome.runtime.getURL('popup.html') || !['', 'net', 'track', 'reset', 'quality', 'one', 'limit', 'hot', 'seen', 'ads', 'pick', 'unhide'].includes(m.what)) return; ready.then(() => site(m.what, m.body)).then(reply); return true; }
  if (!from.tab) return;
  if (m.type === 'hide') { ready.then(() => hideStart(from)).then(reply, () => reply({ on: false })); return true; }
  if (m.type === 'stopped') { if (from.url === STOP) ready.then(() => reply(stops[from.tab.id] || null)); else reply(null); return true; }
  if (m.type === 'stopGo') { if (from.url === STOP) ready.then(() => stopGo(from.tab.id)).catch(() => {}); return; }
  if (m.type === 'pass') { ready.then(() => { const on = optsOf().safe.pass; if (on) safeCount('pass'); reply(on); }); return true; }
  if (m.type === 'gone') { ready.then(() => { const s = pageSite(hostOf(from.url)), x = String(m.sel || ''); if (!from.frameId && isPage(from.url) && x && x.length < 1000 && !/[{}]/.test(x)) return gone(s, [...((data.gone || {})[s] || []), x]); }).catch(() => {}); return; }
  if (m.type === 'pop') { ready.then(() => { adCount(from.tab.id); chrome.tabs.sendMessage(from.tab.id, { type: 'pop', url: m.url }, { frameId: 0 }).catch(() => {}); }); return; }
  if (m.type === 'open') { if (/^https?:/.test(String(m.url))) chrome.tabs.create({ url: String(m.url), openerTabId: from.tab.id }).then((t) => setTimeout(() => young.delete(t.id), 300)).catch(() => {}); return; }
  if (m.type === 'peer') { ready.then(() => { if (isPage(from.tab.url)) peer(pageSite(hostOf(from.tab.url)), m); }); return; }
  if (m.type === 'heal') { ready.then(() => heal(from.tab.id)).catch(() => {}); return; }
  if (m.type === 'seen') { ready.then(() => { dismiss((x) => x.id === m.id); if (m.open === true) return openSite(); }).catch(() => {}); return; }
  if (m.type === 'share') { ready.then(() => reply({ off: shareOffFor(from.tab.url), guard: guardFor(from.tab.url), pops: popsFor(from.tab.url), meet: optsOf().meet })); return true; }
  if (m.type === 'site') { if (from.frameId !== 0 || !SITES.some((x) => String(from.url).startsWith(x))) return; ready.then(() => site(m.what, m.body)).then(reply); return true; }
  ready.then(() => measured(m, from.tab.id, (from.frameId && m.type === 'live' && !m.call && isPage(from.url) ? from.url : from.tab.url || from.url) || ''));
});
chrome.tabs.onUpdated.addListener((id, x) => { if (x.url) ready.then(() => { setTab(id, x.url); return pulse(); }); });
chrome.tabs.onRemoved.addListener((id) => ready.then(() => { delete tabs[id]; flow.delete(id); delete hurt[id]; delete went[id]; delete veiled[id]; delete stops[id]; chrome.storage.session.set({ tabs, hurt, went }); }));
/* التابات اللي كانت مفتوحة قبل التسطيب أو التحديث: المتصفح مابيحطش فيها القياس لوحده، فالفيديو فيها ماكانش بيتحسب */
async function rejoin() {
  for (const t of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) {
    const target = { tabId: t.id, allFrames: true };
    chrome.scripting.executeScript({ target, files: ['relay.js', 'hide.js'], injectImmediately: true }).catch(() => {});
    chrome.scripting.executeScript({ target, files: ['measure.js'], world: 'MAIN', injectImmediately: true }).catch(() => {});
    if (SITES.some((x) => String(t.url).startsWith(x))) chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['site.js'] }).catch(() => {});
  }
}
chrome.runtime.onInstalled.addListener((e) => { if (e.reason === 'install' || e.reason === 'update') { rejoin(); ready.then(() => { rules(); if (optsOf().quality || optsOf().bgLow) capAll(); }); } if (e.reason === 'install') chrome.tabs.create({ url: SITE }); });
ready.then(async () => { if (!(await chrome.alarms.get('feed'))) chrome.alarms.create('feed', { periodInMinutes: 180, delayInMinutes: 1 }); });
