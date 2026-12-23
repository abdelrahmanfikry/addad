#!/usr/bin/env node
/*
 * عدّاد 1.0: سحبت كام من النت، وكل موقع سحب كام
 *
 *   node addad.js              يفتح العدّاد في المتصفح
 *   NO_OPEN=1 node addad.js    من غير ما يفتح المتصفح
 *   APP_PORT=8080 METER_PORT=8081 node addad.js
 *
 * حدود الأمان (مقصودة، متشيلهاش):
 *  - بيسمع على 127.0.0.1 بس، وبيرفض أي Host أو Origin غريب، وكل تشغيلة ليها رمز جديد.
 *  - عدّاد المواقع للنت بس، ومابيوصّلش لأي عنوان محلي.
 *  - المحفوظ اسم الموقع وعدد البايتات بس، على الجهاز.
 * محرك العدّ هو نفسه اللي في Routerly (bridge.js): أي تصليح يتعمل في الاتنين.
 */
'use strict';
const http = require('http');
const net = require('net');
const dns = require('dns');
const dgram = require('dgram');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn, spawnSync } = require('child_process');

const VERSION = '1.0.0';
const LOOPBACK = '127.0.0.1';
function fail(code) { return Object.assign(new Error(code), { code }); }
function isPrivateIPv4(ip) {
  if (net.isIPv4(ip) === false) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/* بيتنادى وقت الاتصال نفسه، فالاسم مايقدرش يتحوّل لعنوان عام بعد الفحص */
function privateLookup(hostname, options, cb) {
  if (typeof options === 'function') { cb = options; options = {}; }
  dns.lookup(hostname, { family: 4, all: true }, (err, list) => {
    if (err) return cb(err);
    if (!list.length || !list.every((r) => isPrivateIPv4(r.address))) {
      return cb(Object.assign(new Error('not a private address'), { code: 'NOT_PRIVATE' }));
    }
    if (options && options.all) cb(null, [list[0]]);
    else cb(null, list[0].address, 4);
  });
}

/* ---------- معلومات الشبكة من نظام التشغيل ---------- */
function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 6000, windowsHide: true, maxBuffer: 1 << 20 }, (e, out) => resolve(e ? '' : String(out)));
  });
}
function parseGateway(platform, text) {
  if (platform === 'win32') {
    const m = /^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+\.\d+\.\d+\.\d+)\s/m.exec(text);
    return m ? m[1] : null;
  }
  if (platform === 'linux') {
    for (const line of text.split('\n').slice(1)) {
      const c = line.trim().split(/\s+/);
      if (c[1] === '00000000' && /^[0-9A-F]{8}$/i.test(c[2] || '') && c[2] !== '00000000') {
        return c[2].match(/../g).reverse().map((h) => parseInt(h, 16)).join('.');
      }
    }
    return null;
  }
  const m = /gateway:\s*(\d+\.\d+\.\d+\.\d+)/.exec(text);
  return m ? m[1] : null;
}
async function findGateway() {
  const p = process.platform;
  let text = '';
  if (p === 'win32') text = await run('route', ['print', '-4', '0.0.0.0']);
  else if (p === 'linux') { try { text = fs.readFileSync('/proc/net/route', 'utf8'); } catch (e) { /* مش متاح */ } }
  else text = await run('route', ['-n', 'get', 'default']);
  const gw = parseGateway(p, text);
  return gw && isPrivateIPv4(gw) ? gw : null;
}

const ipToInt = (ip) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0);

/* الكارت اللي على نفس شبكة الراوتر، ولو مفيش فأول كارت خاص حقيقي */
function pickInterface(near) {
  const all = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list || []) {
      if ((i.family === 'IPv4' || i.family === 4) && !i.internal && isPrivateIPv4(i.address)) all.push({ name, address: i.address, netmask: i.netmask, mac: i.mac });
    }
  }
  if (near && net.isIPv4(near)) {
    const same = all.find((i) => {
      const size = 2 ** 32 - ipToInt(i.netmask);
      return Math.floor(ipToInt(i.address) / size) === Math.floor(ipToInt(near) / size);
    });
    if (same) return same;
  }
  return all.find((i) => !/docker|veth|vmware|virtualbox|vethernet|hyper-v|wsl|tailscale|zerotier|^br-|^tun|^utun/i.test(i.name)) || null;
}

/* ---------- عدّاد الاستهلاك ----------
 * 3 أرقام مستقلة:
 *  - sites: بايتات كل موقع، من بروكسي محلي بيعدّي الاتصال زي ما هو (CONNECT). مابيفكّش تشفير ومابيشوفش غير اسم الموقع.
 *  - total: عدّاد كارت الشبكة في الجهاز (كل البرامج).
 *  - home:  عدّاد خط النت في الراوتر عن طريق UPnP، لو الراوتر بيسمح.
 * الأرقام في ملف على الجهاز بس، ومفيش عناوين صفحات بتتحفظ، أسماء مواقع بس.
 */
const localNets = new net.BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]]) localNets.addSubnet(ip, bits, 'ipv4');
for (const [ip, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10]]) localNets.addSubnet(ip, bits, 'ipv6');
function isLocalAddress(ip) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) ip = mapped[1];
  const v = net.isIP(ip);
  return v === 0 || /^::ffff:/i.test(ip) || localNets.check(ip, v === 6 ? 'ipv6' : 'ipv4');
}
/* عكس privateLookup: البروكسي للنت بس، فمفيش صفحة تستعمله عشان توصل لشبكة البيت */
function publicLookup(hostname, options, cb) {
  dns.lookup(hostname, { all: true, family: options.family || 0 }, (err, list) => {
    if (err) return cb(err);
    const ok = list.filter((r) => !isLocalAddress(r.address));
    if (!ok.length) return cb(fail('LOCAL_ADDRESS'));
    if (options.all) cb(null, ok); else cb(null, ok[0].address, ok[0].family);
  });
}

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
  if (net.isIP(host)) return host;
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
/* عدّاد الراوتر 32 بت: بيلف كل 4 جيجا، وبيرجع صفر مع الريستارت */
function wanDelta(last, cur, seconds) {
  if (cur >= last) return cur - last;
  const limit = Math.max(1, seconds) * 125e6; // 1Gbps
  const wrapped = cur + 2 ** 32 - last;
  if (wrapped <= limit) return wrapped;
  return cur <= limit ? cur : 0;
}

/* عدّاد كارت الشبكة. في ويندوز PowerShell واحد بيفضل مفتوح ويقفل لوحده لو البرنامج وقف */
function createCounter() {
  let ps = null, buf = '', waiting = null;
  const script = "$ErrorActionPreference='SilentlyContinue'\nwhile($null -ne ($m=[Console]::In.ReadLine())){$r=[int64]-1;$s=[int64]-1\n" +
    "foreach($n in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()){if($n.GetPhysicalAddress().ToString() -eq $m -and $n.OperationalStatus -eq 'Up'){$i=$n.GetIPStatistics();if($i.BytesReceived -gt $r){$r=$i.BytesReceived;$s=$i.BytesSent}}}\n" +
    "[Console]::Out.WriteLine(\"$r $s\");[Console]::Out.Flush()}";
  function windows(mac) {
    if (!ps) {
      const p = ps = spawn(process.env.ADDAD_PS || 'powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      const gone = () => { if (ps === p) { ps = null; buf = ''; if (waiting) waiting(null); } };
      p.on('error', gone); p.on('exit', gone); p.stdin.on('error', gone);
      p.stdout.on('data', (d) => { buf += d; const i = buf.indexOf('\n'); if (i >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (waiting) waiting(line); } });
    }
    return new Promise((resolve) => {
      const t = setTimeout(() => { const p = ps; if (waiting) waiting(null); ps = null; buf = ''; if (p) p.kill(); }, 20000);
      waiting = (line) => { clearTimeout(t); waiting = null; const m = /(\d+) (\d+)/.exec(line || ''); resolve(m && !/-1/.test(line) ? [Number(m[1]), Number(m[2])] : null); };
      ps.stdin.write(mac.replace(/[:-]/g, '').toUpperCase() + '\n');
    });
  }
  return {
    async read(iface) {
      if (process.platform === 'win32' || process.env.ADDAD_PS) return windows(iface.mac);
      if (process.platform === 'linux') {
        try { return ['rx', 'tx'].map((k) => Number(fs.readFileSync('/sys/class/net/' + iface.name + '/statistics/' + k + '_bytes', 'utf8'))); } catch (e) { return null; }
      }
      const row = (await run('netstat', ['-ibn', '-I', iface.name])).split('\n').find((l) => l.includes('<Link#'));
      const c = row ? row.trim().split(/\s+/) : [];
      return c.length >= 11 ? [Number(c[c.length - 5]), Number(c[c.length - 2])] : null;
    },
    stop() { if (ps) { ps.stdin.end(); ps = null; } },
  };
}

/* UPnP: بنسأل راوتر البيت بس، وأي رد من جهاز تاني بيتهمل */
function httpText(url, options, body) {
  return new Promise((resolve, reject) => {
    const rq = http.request({ host: url.hostname, port: url.port || 80, path: url.pathname + url.search, lookup: privateLookup, timeout: 5000, agent: false, ...options }, (rs) => {
      let s = ''; rs.setEncoding('utf8');
      rs.on('data', (d) => { s += d; if (s.length > 262144) rq.destroy(fail('TOO_LARGE')); });
      rs.on('end', () => (rs.statusCode === 200 ? resolve(s) : reject(fail('HTTP_' + rs.statusCode)))); rs.on('error', reject);
    });
    rq.on('timeout', () => rq.destroy(fail('ETIMEDOUT'))); rq.on('error', reject); rq.end(body);
  });
}
function createWan(ssdp = { host: '239.255.255.250', port: 1900 }) {
  let service = null, nextTry = 0;
  function discover(ip, from) {
    return new Promise((resolve) => {
      const sock = dgram.createSocket('udp4'); let done = false;
      const finish = (v) => { if (!done) { done = true; clearTimeout(t); try { sock.close(); } catch (e) { /* مقفول */ } resolve(v); } };
      const t = setTimeout(() => finish(null), 3500);
      sock.on('error', () => finish(null));
      sock.on('message', (m, r) => { const l = /^location:\s*(\S+)/im.exec(String(m)); if (r.address === ip && l) finish(l[1]); });
      sock.bind(0, from, () => {
        for (const st of ['urn:schemas-upnp-org:device:InternetGatewayDevice:1', 'urn:schemas-upnp-org:device:InternetGatewayDevice:2', 'urn:schemas-upnp-org:service:WANCommonInterfaceConfig:1']) {
          const q = Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ' + st + '\r\n\r\n');
          sock.send(q, ssdp.port, ssdp.host, () => {}); sock.send(q, ssdp.port, ip, () => {});
        }
      });
    });
  }
  async function ask(action) {
    const xml = '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:' + action + ' xmlns:u="' + service.type + '"/></s:Body></s:Envelope>';
    const r = await httpText(service.url, { method: 'POST', headers: { 'content-type': 'text/xml; charset="utf-8"', soapaction: '"' + service.type + '#' + action + '"', 'content-length': Buffer.byteLength(xml) } }, xml);
    const m = /<(?:\w+:)?NewTotalBytes(?:Received|Sent)[^>]*>\s*(\d+)\s*</i.exec(r);
    if (!m) throw fail('NO_COUNTER');
    return Number(m[1]);
  }
  return {
    async read(ip, from) {
      if (service && service.ip !== ip) { service = null; nextTry = 0; }
      if (!service) {
        if (Date.now() < nextTry) return null;
        nextTry = Date.now() + 3e5;
        try {
          const loc = await discover(ip, from); if (!loc) return null;
          const base = new URL(loc); if (base.protocol !== 'http:' || base.hostname !== ip) return null;
          const s = (await httpText(base, { method: 'GET' })).match(/<service>[\s\S]*?<\/service>/gi) || [];
          const hit = s.find((x) => /WANCommonInterfaceConfig/i.test(x)); if (!hit) return null;
          const url = new URL(/<controlURL>\s*([^<]+?)\s*</i.exec(hit)[1], base); if (url.protocol !== 'http:' || url.hostname !== ip) return null;
          service = { ip, url, type: /<serviceType>\s*([\w:.-]+)\s*</i.exec(hit)[1] };
        } catch (e) { return null; }
      }
      try { const v = [await ask('GetTotalBytesReceived'), await ask('GetTotalBytesSent')]; return v[0] + v[1] > 0 ? v : null; }
      catch (e) { service = null; return null; }
    },
  };
}

/* إعداد «سكربت البروكسي» لليوزر الحالي في ويندوز. لو البرنامج وقف فجأة المتصفح بيكمّل مباشر */
const REG = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
function windowsProxy(url) {
  const reg = (...a) => { const r = spawnSync('reg.exe', a, { windowsHide: true, encoding: 'utf8', timeout: 8000 }); return { ok: r.status === 0, out: String(r.stdout || '') }; };
  const current = () => { const m = /AutoConfigURL\s+REG_\w+\s+(\S+)/i.exec(reg('query', REG, '/v', 'AutoConfigURL').out); return m ? m[1] : ''; };
  const ours = (u) => u.startsWith(url);
  return {
    supported: process.platform === 'win32',
    on() {
      const c = current();
      if ((c && !ours(c)) || /ProxyEnable\s+REG_DWORD\s+0x1/i.test(reg('query', REG, '/v', 'ProxyEnable').out)) throw fail('PROXY_EXISTS');
      if (!reg('add', REG, '/v', 'AutoConfigURL', '/t', 'REG_SZ', '/d', url + '?' + Date.now(), '/f').ok) throw fail('PROXY_SET_FAILED');
    },
    off() { if (ours(current()) && !reg('delete', REG, '/v', 'AutoConfigURL', '/f').ok) throw fail('PROXY_SET_FAILED'); },
  };
}
function dataDir() {
  return process.platform === 'win32' && process.env.APPDATA ? path.join(process.env.APPDATA, 'Addad') : path.join(os.homedir(), '.addad');
}

function createMeter(o) {
  const port = o.port, file = o.file, now = o.now || Date.now;
  const pacUrl = 'http://' + LOOPBACK + ':' + port + '/proxy.pac';
  const proxy = o.systemProxy || windowsProxy(pacUrl), counter = o.counter || createCounter(), wan = o.wan || createWan();
  const blank = () => ({ v: 1, since: now(), track: false, plan: { gb: 0, day: 1, before: 0, beforeCycle: '' }, days: {}, last: null });
  const count = (x) => Array.isArray(x) && x.length === 2 && x.every((n) => Number.isFinite(n) && n >= 0);
  let data = blank(), dirty = false, saveError = '', listening = false, active = false, trackError = '', homeLast = null, homeOk = false, totalOk = false, ticking = false, timers = [], wanAt = 0;
  const live = new Set(), sum = (a) => (a ? a[0] + a[1] : 0);

  function load() {
    let text; try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return; }
    try {
      const d = JSON.parse(text); if (d.v !== 1 || !d.days || typeof d.days !== 'object') throw fail('BAD_FILE');
      const days = {};
      for (const [k, x] of Object.entries(d.days)) {
        if (!/^\d{4}-\d\d-\d\d$/.test(k) || !x) continue;
        days[k] = { sites: Object.fromEntries(Object.entries(x.sites || {}).filter(([, n]) => count(n))) };
        for (const f of ['total', 'home']) if (count(x[f])) days[k][f] = x[f];
      }
      data = { ...blank(), ...d, plan: { ...blank().plan, ...d.plan }, days };
    } catch (e) { try { fs.renameSync(file, file + '.damaged-' + now()); } catch (e2) { /* بنبدأ من جديد */ } }
  }
  function save(force) {
    if (!dirty && !force) return true;
    try {
      const keep = Object.keys(data.days).sort().slice(-400), old = dayKey(now() - 62 * 864e5);
      data.days = Object.fromEntries(keep.map((k) => {
        const d = data.days[k]; if (k >= old || !Object.keys(d.sites).length) return [k, d];
        const s = Object.values(d.sites).reduce((a, n) => [a[0] + n[0], a[1] + n[1]], [0, 0]); // بعد شهرين بيفضل إجمالي اليوم بس
        return [k, { ...d, total: sum(d.total) >= sum(s) ? d.total : s, sites: {} }];
      }));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 }); fs.renameSync(file + '.tmp', file);
      dirty = false; saveError = ''; return true;
    } catch (e) { saveError = e.code || 'ERROR'; return false; }
  }
  function add(kind, down, up, site) {
    if (!(down > 0 || up > 0)) return;
    const k = dayKey(now()), d = data.days[k] || (data.days[k] = { sites: {} });
    const box = site ? d.sites : d, key = site || kind;
    if (site && !Object.hasOwn(d.sites, site) && Object.keys(d.sites).length >= 2000) return;
    if (!Object.hasOwn(box, key)) box[key] = [0, 0];
    box[key][0] += down; box[key][1] += up; dirty = true;
  }

  /* --- البروكسي --- */
  const flush = (c) => { const d = c.s.bytesRead, u = c.s.bytesWritten; add('site', d - c.d, u - c.u, c.site); c.d = d; c.u = u; };
  function open(host, p) {
    if (net.isIP(host) && isLocalAddress(host) && !o.allowLocal) throw fail('LOCAL_ADDRESS');
    return net.connect({ host, port: p, lookup: o.allowLocal ? undefined : publicLookup, allowHalfOpen: true, autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 800, noDelay: true, keepAlive: true });
  }
  function meterSocket(s, host) { const c = { s, site: siteOf(host), d: 0, u: 0 }; live.add(c); s.once('close', () => { flush(c); live.delete(c); }); }
  function onConnect(req, client, first) {
    client.on('error', () => client.destroy());
    const m = /^(?:\[([0-9a-f:.]+)\]|([^:[\]]+)):(\d{1,5})$/i.exec(req.url), p = m ? Number(m[3]) : 0;
    if (!m || p < 1 || p > 65535) return client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    const host = m[1] || m[2];
    let up; try { up = open(host, p); } catch (e) { return client.end('HTTP/1.1 403 Forbidden\r\n\r\n'); }
    meterSocket(up, host); client.setTimeout(0); client.setNoDelay(true);
    let ready = false;
    const t = setTimeout(() => up.destroy(fail('ETIMEDOUT')), 30000);
    up.once('connect', () => {
      ready = true; clearTimeout(t);
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (first.length) up.write(first);
      up.pipe(client); client.pipe(up);
    });
    up.on('error', () => { clearTimeout(t); if (!ready && client.writable) client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); else client.destroy(); });
    client.once('close', () => { clearTimeout(t); up.destroy(); });
    up.once('close', () => { if (ready && !client.writableEnded) client.end(); });
  }
  const HOP = ['proxy-connection', 'proxy-authorization', 'connection', 'keep-alive', 'te', 'trailer', 'upgrade'];
  function onRequest(req, res) {
    const plain = (code, body, type) => { res.writeHead(code, { 'content-type': type || 'text/plain', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(body); };
    if (req.url.startsWith('/')) {
      if (req.headers.host !== LOOPBACK + ':' + port || req.url.split('?')[0] !== '/proxy.pac') return plain(404, 'not found');
      return plain(200, pac(), 'application/x-ns-proxy-autoconfig');
    }
    let u; try { u = new URL(req.url); if (u.protocol !== 'http:') throw 0; } catch (e) { return plain(400, 'bad request'); }
    const headers = { ...req.headers, host: u.host }; for (const k of HOP) delete headers[k];
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const out = http.request({ method: req.method, path: u.pathname + u.search, headers, createConnection: () => { const s = open(host, Number(u.port) || 80); meterSocket(s, host); return s; } });
    out.on('response', (rs) => { const h = { ...rs.headers }; for (const k of HOP) delete h[k]; res.writeHead(rs.statusCode, h); rs.pipe(res); rs.on('error', () => res.destroy()); });
    out.on('error', () => (res.headersSent ? res.destroy() : plain(502, 'Addad: the site did not answer')));
    res.on('close', () => { if (!res.writableFinished) out.destroy(); });
    req.pipe(out);
  }
  function pac() {
    return `function FindProxyForURL(url, host) {
  if (isPlainHostName(host) || host.indexOf(':') >= 0 || /\\.(local|localhost|test|internal|lan|home)$/i.test(host)) return 'DIRECT';
  var ip = /^[0-9.]+$/.test(host) ? host : dnsResolve(host);
  if (ip && (isInNet(ip, '10.0.0.0', '255.0.0.0') || isInNet(ip, '172.16.0.0', '255.240.0.0') || isInNet(ip, '192.168.0.0', '255.255.0.0') || isInNet(ip, '127.0.0.0', '255.0.0.0') || isInNet(ip, '169.254.0.0', '255.255.0.0') || isInNet(ip, '100.64.0.0', '255.192.0.0'))) return 'DIRECT';
  return 'PROXY ${LOOPBACK}:${port}; DIRECT';
}
`;
  }
  const server = http.createServer(onRequest);
  server.on('connect', onConnect); server.on('clientError', (e, s) => s.destroy());

  /* --- الإجماليات --- */
  async function tick() {
    if (ticking) return; ticking = true;
    try {
      for (const c of live) flush(c);
      const iface = o.getIface();
      const cur = iface && await counter.read(iface), t = now(), boot = t - os.uptime() * 1000, last = data.last;
      totalOk = !!cur;
      if (cur) {
        const sameRun = last && last.run === runId, sameBoot = last && dayKey(last.t) === dayKey(t) && Math.abs(last.boot - boot) < 12e4;
        if (last && last.mac === iface.mac && (sameRun || sameBoot)) {
          const d = cur.map((n, i) => (n >= last.n[i] ? n - last.n[i] : sameRun ? n : 0)); add('total', d[0], d[1]);
        }
        if (!last || last.run !== runId) dirty = true;
        data.last = { mac: iface.mac, n: cur, t, boot, run: runId };
      }
      if (!o.manual && Date.now() - wanAt < 14000) return; // الراوتر كل 15 ثانية كفاية
      wanAt = Date.now();
      const ip = await o.getRouterIp(), w = ip && iface ? await wan.read(ip, iface.address) : null, t2 = now();
      homeOk = !!w;
      if (w) {
        if (homeLast && homeLast.ip === ip) { const s = (t2 - homeLast.t) / 1000; add('home', wanDelta(homeLast.n[0], w[0], s), wanDelta(homeLast.n[1], w[1], s)); }
        homeLast = { ip, n: w, t: t2 };
      }
    } finally { ticking = false; }
  }
  const runId = crypto.randomBytes(6).toString('hex');

  function track(on) {
    if (on) {
      if (!listening) throw fail('METER_PORT_BUSY');
      if (proxy.supported) proxy.on();
      active = proxy.supported; trackError = '';
    } else { if (proxy.supported) proxy.off(); active = false; trackError = ''; }
    data.track = !!on; save(true);
  }
  function range(from) {
    const r = { down: 0, up: 0, total: 0, home: null, sites: {} };
    for (const [k, d] of Object.entries(data.days)) {
      if (k < from) continue;
      const sites = Object.values(d.sites).reduce((a, n) => [a[0] + n[0], a[1] + n[1]], [0, 0]);
      const all = sum(d.total) >= sum(sites) ? d.total : sites; // عدّاد الكارت بيتقرا كل كام ثانية
      r.down += (all || [0, 0])[0]; r.up += (all || [0, 0])[1];
      if (d.home) r.home = (r.home || 0) + sum(d.home);
      for (const [s, n] of Object.entries(d.sites)) { const x = Object.hasOwn(r.sites, s) ? r.sites[s] : (r.sites[s] = [0, 0]); x[0] += n[0]; x[1] += n[1]; }
    }
    r.total = r.down + r.up;
    const list = Object.entries(r.sites).sort((a, b) => sum(b[1]) - sum(a[1]));
    r.measured = list.reduce((a, [, n]) => a + sum(n), 0); r.count = list.length;
    r.sites = list.slice(0, 200).map(([site, n]) => ({ site, down: n[0], up: n[1] }));
    return r;
  }
  function report() {
    for (const c of live) flush(c);
    const t = now(), cy = cycleOf(t, data.plan.day), start = dayKey(cy.start), wk = new Date(t); wk.setDate(wk.getDate() - 6);
    const days = []; for (const d = new Date(cy.start); dayKey(d) <= dayKey(t); d.setDate(d.getDate() + 1)) { const k = dayKey(d), r = data.days[k]; const s = r ? Object.values(r.sites).reduce((a, n) => a + sum(n), 0) : 0; days.push({ d: k, total: r ? Math.max(sum(r.total), s) : 0, home: r && r.home ? sum(r.home) : null }); }
    const before = data.plan.beforeCycle === start ? data.plan.before : 0;
    // الباقة على البيت كله: لو يوم مافيهوش رقم من الراوتر بناخد رقم الجهاز
    const used = days.reduce((a, x) => a + Math.max(x.total, x.home || 0), 0);
    return {
      since: data.since, today: range(dayKey(t)), week: range(dayKey(wk)), month: range(start), days,
      plan: { gb: data.plan.gb, day: data.plan.day, before, used: used + before * 2 ** 30, start, end: dayKey(cy.end), left: Math.round((new Date(cy.end) - new Date(cy.start.getFullYear(), cy.start.getMonth(), cy.start.getDate())) / 864e5) - days.length + 1 },
      track: { on: data.track, active, auto: proxy.supported, error: trackError, pac: pacUrl, open: live.size }, home: homeOk, computer: totalOk, saveError,
    };
  }
  return {
    report, tick, track, save, pac, address: () => server.address(),
    setPlan(b) {
      const gb = Number(b.gb), day = Number(b.day), before = Number(b.before || 0);
      if (!(gb >= 0 && gb <= 100000) || !Number.isInteger(day) || day < 1 || day > 31 || !(before >= 0 && before <= 100000)) throw fail('BAD_PLAN');
      data.plan = { gb, day, before, beforeCycle: dayKey(cycleOf(now(), day).start) };
      if (!save(true)) throw fail('SAVE_FAILED');
    },
    clear() { for (const c of live) flush(c); data.days = {}; data.since = now(); data.plan.before = 0; if (!save(true)) throw fail('SAVE_FAILED'); },
    async start() {
      load();
      await new Promise((ok) => { server.once('error', () => ok()); server.listen(port, LOOPBACK, () => { listening = true; ok(); }); });
      if (data.track) { try { track(true); } catch (e) { trackError = e.code || 'ERROR'; } }
      if (!o.manual) { tick(); timers = [setInterval(tick, 3000), setInterval(() => { for (const c of live) flush(c); save(); }, 20000)]; }
    },
    stop() {
      timers.forEach(clearInterval);
      for (const c of live) flush(c);
      if (active) { try { proxy.off(); } catch (e) { /* المتصفح هيكمّل مباشر */ } active = false; }
      save(true); counter.stop(); server.close(); for (const c of [...live]) c.s.destroy();
    },
  };
}

/* ---------- الموقع المحلي ---------- */
function createApp(options = {}) {
  const port = options.appPort || 7878, token = crypto.randomBytes(24).toString('hex'), hosts = [LOOPBACK + ':' + port, 'localhost:' + port];
  let gateway = null, asked = 0;
  const router = async () => { if (Date.now() - asked > 6e4) { asked = Date.now(); gateway = await findGateway(); } return gateway; };
  const meter = createMeter({ port: options.meterPort || 7899, file: options.usageFile || path.join(dataDir(), 'usage.json'), getIface: () => pickInterface(gateway), getRouterIp: router, ...options.meter });
  const api = {
    'GET /api/usage': () => meter.report(),
    'POST /api/usage/track': (b) => { meter.track(b.on === true); return meter.report(); },
    'POST /api/usage/plan': (b) => { meter.setPlan(b); return meter.report(); },
    'POST /api/usage/clear': () => { meter.clear(); return meter.report(); },
  };
  const send = (res, code, type, body, extra) => { res.writeHead(code, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra }); res.end(body); };
  const json = (res, code, o) => send(res, code, 'application/json', JSON.stringify(o));
  const okToken = (t) => { const a = Buffer.from(String(t || '')), b = Buffer.from(token); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const readBody = (req) => new Promise((ok, no) => {
    let s = ''; req.setEncoding('utf8'); req.on('error', no);
    req.on('data', (d) => { s += d; if (s.length > 4096) { no(fail('TOO_LARGE')); req.destroy(); } });
    req.on('end', () => { try { const o = JSON.parse(s || '{}'); ok(o && typeof o === 'object' ? o : {}); } catch (e) { no(fail('BAD_JSON')); } });
  });
  const server = http.createServer(async (req, res) => {
    if (!hosts.includes(req.headers.host)) return send(res, 403, 'text/plain', 'forbidden host');
    const p = req.url.split('?')[0];
    if (p.startsWith('/api/')) {
      const o = req.headers.origin, site = req.headers['sec-fetch-site'];
      if ((o && !hosts.some((x) => o === 'http://' + x)) || (site && site !== 'same-origin') || !okToken(req.headers['x-addad-token'])) return json(res, 403, { error: 'FORBIDDEN' });
      const fn = api[req.method + ' ' + p]; if (!fn) return json(res, 404, { error: 'NOT_FOUND' });
      try { return json(res, 200, fn(req.method === 'POST' ? await readBody(req) : {})); }
      catch (e) { return json(res, ['BAD_PLAN', 'BAD_JSON', 'TOO_LARGE'].includes(e.code) ? 400 : 502, { error: e.code || 'ERROR' }); }
    }
    if (req.method !== 'GET' || !['/', '/index.html'].includes(p)) return send(res, 404, 'text/plain', 'not found');
    fs.readFile(path.join(__dirname, 'index.html'), 'utf8', (e, html) => {
      if (e) return send(res, 500, 'text/plain', 'index.html is missing: keep it in the same folder as addad.js');
      const cfg = JSON.stringify({ token, version: VERSION }).replace(/"/g, '&quot;');
      send(res, 200, 'text/html', html.replace('<head>', () => '<head>\n<meta name="addad" content="' + cfg + '">'), { 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
    });
  });
  return {
    token, meter,
    start: async () => { await new Promise((ok, no) => { server.once('error', no); server.listen(port, LOOPBACK, ok); }); await router(); await meter.start(); },
    stop: () => { meter.stop(); server.close(); },
  };
}

async function main() {
  const appPort = Number(process.env.APP_PORT) || 7878, url = 'http://' + LOOPBACK + ':' + appPort;
  const open = () => { if (process.env.NO_OPEN) return; const [c, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]; execFile(c, a, { windowsHide: true }, () => {}); };
  const app = createApp({ appPort, meterPort: Number(process.env.METER_PORT) || 7899 });
  try { await app.start(); } catch (e) {
    if (e.code === 'EADDRINUSE') { console.log('Addad is already running: ' + url); open(); return setTimeout(() => process.exit(0), 1500); }
    console.error('Addad could not start: ' + (e.code || 'ERROR')); process.exit(1);
  }
  let closing = false;
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) { try { process.on(sig, () => { if (!closing) { closing = true; app.stop(); process.exit(0); } }); } catch (e) { /* مش موجودة على النظام ده */ } }
  console.log('Addad is counting. Keep this window open.\n' + url + '\nTo stop: Ctrl + C'); open();
}
module.exports = { createApp, createMeter, createCounter, createWan, siteOf, cycleOf, wanDelta, isLocalAddress, isPrivateIPv4 };
if (require.main === module) main();
