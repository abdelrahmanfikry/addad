/* بيقيس حجم الردود اللي السيرفر ماقالش حجمها، واللي وقفت في النص. عدد بايتات وعنوان بس، ومابيقراش المحتوى ولا بيغيّره. */
(() => {
  'use strict';
  if (/readers\.get\(this\)/.test(Function.prototype.toString.call(ReadableStreamDefaultReader.prototype.read))) return; // القياس موجود من قبل التحديث
  const sizes = new Map(); let timer = 0;
  const send = () => { timer = 0; if (!sizes.size) return; const list = [...sizes].slice(0, 200); sizes.clear(); window.postMessage({ __addad: 'sizes', list }, location.origin === 'null' ? '*' : location.origin); };
  const add = (url, n) => { if (!url || !(n > 0) || !/^https?:/.test(url)) return; sizes.set(url, (sizes.get(url) || 0) + n); if (!timer) timer = setTimeout(send, 1000); };
  const streams = new WeakMap(), readers = new WeakMap();
  const quiet = (f) => { try { f(); } catch (e) { /* الصفحة أهم من العدّ */ } };
  quiet(() => {
    const R = Response.prototype, d = Object.getOwnPropertyDescriptor(R, 'body');
    Object.defineProperty(R, 'body', { ...d, get() { const b = d.get.call(this); if (b) quiet(() => streams.set(b, this.url)); return b; } });
    for (const k of ['arrayBuffer', 'blob', 'text', 'json', 'bytes']) {
      const f = R[k]; if (!f) continue;
      R[k] = { [k]() { const p = f.apply(this, arguments), u = this.url; p.then((v) => quiet(() => add(u, k === 'arrayBuffer' || k === 'bytes' ? v.byteLength : k === 'blob' ? v.size : k === 'text' ? v.length : 0)), () => {}); return p; } }[k];
    }
    const g = ReadableStream.prototype.getReader;
    ReadableStream.prototype.getReader = function getReader() { const r = g.apply(this, arguments), u = streams.get(this); if (u) readers.set(r, u); return r; };
    for (const C of [ReadableStreamDefaultReader, window.ReadableStreamBYOBReader]) {
      if (!C) continue; const f = C.prototype.read;
      C.prototype.read = function read() { const p = f.apply(this, arguments), u = readers.get(this); if (u) p.then((x) => { if (x.value) add(u, x.value.byteLength); }, () => {}); return p; };
    }
  });
  quiet(() => {
    const s = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function send() { let last = 0; const on = (e) => { add(this.responseURL, e.loaded - last); last = e.loaded; }; this.addEventListener('progress', on); return s.apply(this, arguments); };
  });
  // الميتنج والمكالمات (WebRTC): المتصفح نفسه عنده عدّاد لكل اتصال، فبناخد الفرق كل 3 ثواني
  const sums = { call: [0, 0], chat: [0, 0], file: [0, 0] }; let liveTimer = 0;
  const live = () => { liveTimer = 0; for (const k in sums) { const [down, up] = sums[k]; if (down > 0 || up > 0) window.postMessage({ __addad: 'live', down, up, call: k === 'call' }, location.origin === 'null' ? '*' : location.origin); sums[k] = [0, 0]; } };
  const pass = (d, u, k) => { sums[k][0] += d; sums[k][1] += u; if (!liveTimer) liveTimer = setTimeout(live, 1000); };
  const calls = new Map(); let poll = 0, shareOff = false;
  async function read(pc, last) {
    const now = new Map(); let any = false;
    for (const x of (await pc.getStats()).values()) if (x.type === 'transport') { any = true; now.set(x.id, [x.bytesReceived || 0, x.bytesSent || 0]); }
    if (!any) return; if (plain(pc)) quiet(() => meet(pc));
    for (const [id, n] of now) { const l = last.get(id) || [0, 0]; pass(Math.max(0, n[0] - l[0]), Math.max(0, n[1] - l[1]), 'call'); last.set(id, n); }
  }
  // ميتنج أودو بيفتح الاتصال قبل ما يطلب المايك، فمايتحسبش موقع بيوزّع ملفاته
  const inOdoo = () => !!(window.odoo && typeof window.odoo === 'object') && /^\/(odoo|web|discuss|meet|chat)(\/|$|\?)/.test(location.pathname);
  /* قناة بيانات من غير صوت ولا صورة ولا مايك = موقع بيوزّع ملفاته عن طريق الزوار، مش مكالمة */
  let mic = false, guard = false, cutAt = 0; const plain = (pc) => { try { return !mic && !inOdoo() && pc.getTransceivers().length === 0; } catch (e) { return false; } }, met = new Set();
  const post = (m) => window.postMessage({ __addad: 'peer', ...m }, location.origin === 'null' ? '*' : location.origin);
  // عناوين الناس بتتغطّى هنا قبل ما تخرج: بنعدّهم، ومابنحفظش عنوان حد كامل
  const mask = (a) => (a.includes(':') ? a.split(':').slice(0, 2).join(':') + ':…' : a.split('.').slice(0, 2).join('.') + '.x.x');
  async function meet(pc) {
    const s = await pc.getStats(), old = met.size; for (const x of s.values()) if (x.type === 'candidate-pair' && x.state === 'succeeded' && (x.nominated || x.bytesSent > 0)) { const r = s.get(x.remoteCandidateId), a = r && (r.address || r.ip); if (r) met.add(a || 'id:' + r.id); }
    if (met.size !== old) post({ n: met.size, list: [...new Set([...met].filter((a) => /^[\d.]+$|^[\da-f:]+$/i.test(a)).map(mask))].slice(0, 20) });
  }
  const cut = () => { if (Date.now() - cutAt > 5000) { cutAt = Date.now(); post({ cut: true }); } };
  quiet(() => { const M = window.MediaDevices && MediaDevices.prototype; for (const k of ['getUserMedia', 'getDisplayMedia']) { const f = M && M[k]; if (f) M[k] = { [k]() { mic = true; return f.apply(this, arguments); } }[k]; } });
  quiet(() => { const P = RTCPeerConnection.prototype, f = P.setLocalDescription; P.setLocalDescription = function setLocalDescription() { if (guard && !shareOff && plain(this)) quiet(() => { this.setConfiguration({ ...this.getConfiguration(), iceServers: [], iceTransportPolicy: 'relay' }); cut(); }); return f.apply(this, arguments); }; });
  /* الوضع القوي: نافذة بتفتح لوحدها على موقع تاني بتتوقف، وبنقول للمستخدم عشان لو كان عايزها. تسجيل الدخول والدفع والمشاركة مسموحين */
  let pops = false; const FINE = ['google.com', 'youtube.com', 'facebook.com', 'apple.com', 'microsoftonline.com', 'microsoft.com', 'live.com', 'github.com', 'paypal.com', 'stripe.com', 'twitter.com', 'x.com', 'linkedin.com', 'whatsapp.com', 'wa.me', 't.me', 'telegram.me', 'telegram.org', 'instagram.com', 'amazon.com', 'paymob.com', 'fawry.com'];
  const under = (h, d) => h === d || h.endsWith('.' + d), base = (h) => { const p = h.split('.'); return p.slice(p.length > 2 && p[p.length - 1].length === 2 && p[p.length - 2].length <= 3 ? -3 : -2).join('.'); };
  const stray = (u) => { if (!pops) return ''; try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) && base(x.hostname) !== base(location.hostname) && !FINE.some((d) => under(x.hostname, d)) ? x.href : ''; } catch (e) { return ''; } };
  const stop = (u) => window.postMessage({ __addad: 'pop', url: u }, location.origin === 'null' ? '*' : location.origin);
  quiet(() => {
    const f = window.open; window.open = function open(u) { const x = u ? stray(String(u)) : ''; if (!x) return f.apply(this, arguments); stop(x); return { closed: false, opener: null, location: { href: x }, document: { write() {}, close() {} }, close() {}, focus() {}, blur() {}, postMessage() {} }; };
    const A = HTMLAnchorElement.prototype, c = HTMLElement.prototype.click; A.click = function click() { const x = this.target && this.target !== '_self' && !this.hasAttribute('download') ? stray(this.href) : ''; if (x) return stop(x); return c.call(this); };
  });
  /* جودة الميتنج: المكالمة بتفضل شغّالة بالكاميرا والمايك، بس بحجم أقل.
     cam = صورتك اللي بتتبعت، seen = صور الناس اللي بتوصلك، mic = الصوت في الاتجاهين */
  let meeting = { cam: '', seen: '', mic: '' };
  const CAM = { mid: { h: 360, fps: 15, bps: 300e3 }, low: { h: 180, fps: 10, bps: 100e3 } }, SHOW = { mid: { fps: 10, bps: 800e3 }, low: { fps: 5, bps: 400e3 } }, was = new WeakMap();
  const KEYS = ['maxBitrate', 'maxFramerate', 'scaleResolutionDownBy'], same = (a, b) => KEYS.every((k) => a[k] === b[k]), only = (e) => Object.fromEntries(KEYS.map((k) => [k, e[k]]));
  async function ease(pc) {
    for (const s of pc.getSenders()) {
      const t = s.track; if (!t || t.kind !== 'video') continue;
      const c = t.getSettings(), lim = (c.displaySurface ? SHOW : CAM)[meeting.cam], w = was.get(s); if (!lim && !w) continue;
      const p = s.getParameters(), E = p.encodings || []; if (!E.length) continue;
      const base = E.map((e, i) => (w && w.ours[i] && same(only(e), w.ours[i]) ? w.base[i] : only(e))), one = E.length === 1;
      const ours = base.map((b) => (!lim ? b : { maxBitrate: Math.min(b.maxBitrate || Infinity, lim.bps), maxFramerate: Math.min(b.maxFramerate || Infinity, lim.fps), scaleResolutionDownBy: one && lim.h && c.height ? Math.max(b.scaleResolutionDownBy || 1, Math.min(c.height, c.width || c.height) / lim.h) : b.scaleResolutionDownBy }));
      if (E.every((e, i) => same(only(e), ours[i]))) continue;
      E.forEach((e, i) => { for (const k of KEYS) if (ours[i][k] === undefined) delete e[k]; else e[k] = ours[i][k]; });
      try { await s.setParameters(p); if (lim) was.set(s, { base, ours: s.getParameters().encodings.map(only) }); else was.delete(s); } catch (e) { /* الصفحة بتغيّرها دلوقتي، هنجرّب بعد 3 ثواني */ }
    }
  }
  // الاتفاق اللي بين الجهازين (SDP): الطرف التاني بيقرا منه أقصى حجم يبعتهولنا، من غير ما يركّب حاجة
  const OPUS = 'maxaveragebitrate=16000;usedtx=1';
  const tune = (sdp, theirs) => {
    if (!meeting.mic && (theirs || !meeting.seen)) return sdp; let v = 0;
    return sdp.split(/(?=^m=)/m).map((part) => {
      if (part.startsWith('m=audio') && meeting.mic) { const m = part.match(/^a=rtpmap:(\d+) opus\//im); if (!m) return part; const f = new RegExp('^a=fmtp:' + m[1] + ' (.*?)(\r?)$', 'm'); return f.test(part) ? part.replace(f, (_, a, r) => `a=fmtp:${m[1]} ${a.split(';').filter((x) => !/^\s*(maxaveragebitrate|usedtx)=/.test(x)).join(';')};${OPUS}${r}`) : part.replace(m[0], (x) => x).replace(/^(a=rtpmap:\d+ opus\/.*?)(\r?\n)/im, (_, a, r) => `${a}${r}a=fmtp:${m[1]} ${OPUS}${r}`); }
      if (theirs || !part.startsWith('m=video') || !meeting.seen) return part;
      const cam = v++ === 0; if (meeting.seen === 'off' && cam) return part.replace(/^a=sendrecv/m, 'a=sendonly').replace(/^a=recvonly/m, 'a=inactive');
      return part.replace(/^b=(AS|TIAS):.*\r?\n/gm, '').replace(/^(c=.*?)(\r?\n)/m, (_, a, r) => `${a}${r}b=AS:${cam ? 100 : 400}${r}`);
    }).join('');
  };
  quiet(() => {
    const P = RTCPeerConnection.prototype, kept = new WeakMap();
    for (const k of ['localDescription', 'currentLocalDescription', 'pendingLocalDescription']) {
      const d = Object.getOwnPropertyDescriptor(P, k); if (!d || !d.get) continue;
      Object.defineProperty(P, k, { ...d, get() {
        const x = d.get.call(this); if (!x || !x.sdp || (!meeting.seen && !meeting.mic)) return x;
        try { const key = meeting.seen + '|' + meeting.mic + '|' + x.sdp, o = kept.get(this); if (o && o.key === key) return o.x; const y = new RTCSessionDescription({ type: x.type, sdp: tune(x.sdp, false) }); kept.set(this, { key, x: y }); return y; } catch (e) { return x; }
      } });
    }
    const f = P.setRemoteDescription; P.setRemoteDescription = function setRemoteDescription(d, ...a) { let x = d; if (meeting.mic && d && d.sdp) quiet(() => { x = { type: d.type, sdp: tune(d.sdp, true) }; }); return f.call(this, x, ...a); };
  });
  // أودو لما الميتنج يبقى على سيرفر: بنستعمل زرار «ماتنزّلش صورته» بتاع أودو نفسه
  let muted = null;
  const server = () => quiet(() => {
    const r = inOdoo() && window.odoo.__WOWL_DEBUG__ && window.odoo.__WOWL_DEBUG__.root, S = r && r.env.services['discuss.rtc'], sfu = S && S.network && S.network.sfu; if (!sfu || typeof sfu.updateDownload !== 'function') return;
    if (muted !== sfu) { if (meeting.seen !== 'off') return; muted = sfu; const f = sfu.updateDownload; sfu.updateDownload = function updateDownload(id, st) { return f.call(this, id, meeting.seen === 'off' && st && st.camera ? { ...st, camera: false } : st); }; }
    if (sfu._consumers instanceof Map) for (const [id, c] of sfu._consumers) if (c && c.camera && meeting.seen === 'off' && !c.camera.paused) sfu.updateDownload(id, { camera: false });
  });
  const again = () => { for (const pc of calls.keys()) if (pc.connectionState === 'connected' && pc.signalingState === 'stable') quiet(() => pc.dispatchEvent(new Event('negotiationneeded'))); };
  const meetSet = (m) => {
    const n = { cam: '', seen: '', mic: '', ...m }, redo = n.seen !== meeting.seen || n.mic !== meeting.mic, back = meeting.seen === 'off' && n.seen !== 'off'; meeting = n;
    if (back && muted) quiet(() => { for (const [id, c] of muted._consumers) if (c && c.camera && c.camera.paused) muted.updateDownload(id, { camera: true }); });
    if (redo) again(); for (const pc of calls.keys()) ease(pc).catch(() => {}); server();
  };
  function tick() {
    for (const [pc, last] of calls) { if (pc.connectionState === 'closed') calls.delete(pc); else { read(pc, last).catch(() => {}); ease(pc).catch(() => {}); } } if (meeting.seen === 'off') server();
    if (!calls.size) { clearInterval(poll); poll = 0; }
  }
  /* المستخدم منع الموقع ده يرفع من خطه: الاتصالات الشغّالة بتتقفل، والجديدة بتتعمل من غير طريق توصل بيه لحد، فالصفحة مابتقعش */
  addEventListener('message', (e) => { const d = e.data; if (e.source !== window || !d || d.__addad !== 'share') return; shareOff = d.off === true; guard = d.guard === true; pops = d.pops === true; if (d.meet && typeof d.meet === 'object') meetSet(d.meet); if (shareOff || guard) for (const [pc, last] of calls) if (pc.connectionState !== 'closed' && (shareOff || plain(pc))) read(pc, last).catch(() => {}).then(() => { if (!shareOff) cut(); quiet(() => pc.close()); }); });
  const noRoute = (o) => (shareOff ? { ...(o && typeof o === 'object' ? o : {}), iceServers: [], iceTransportPolicy: 'relay' } : o);
  const watch = (name, seen) => quiet(() => { const C = window[name]; if (C) window[name] = new Proxy(C, { construct(t, a, n) { const o = Reflect.construct(t, name === 'RTCPeerConnection' && shareOff ? [noRoute(a[0]), ...a.slice(1)] : a, n); quiet(() => seen(o)); return o; } }); });
  const call = (pc) => { calls.set(pc, new Map()); if (!poll) poll = setInterval(tick, 3000); };
  watch('RTCPeerConnection', call);
  if (window.webkitRTCPeerConnection) quiet(() => { window.webkitRTCPeerConnection = window.RTCPeerConnection; });
  // رسايل الشات المباشرة (WebSocket)
  const len = (x) => (typeof x === 'string' ? x.length : x ? x.byteLength || x.size || 0 : 0);
  watch('WebSocket', (ws) => ws.addEventListener('message', (e) => pass(len(e.data), 0, 'chat')));
  quiet(() => { const s = WebSocket.prototype.send; WebSocket.prototype.send = function send(x) { quiet(() => pass(0, len(x), 'chat')); return s.apply(this, arguments); }; });
  // رفع الملفات: المتصفح مابيقولش للإضافة حجم الملف المرفوع، فبنقيسه من هنا. النص والبيانات العادية الإضافة بتشوفهم لوحدها
  // ممنوع مستمع على xhr.upload: بيخلّي المتصفح يبعت طلب إذن زيادة وممكن يعطّل الرفع
  const files = (b) => { if (b instanceof Blob) return b.size; let n = 0; if (b instanceof FormData) for (const v of b.values()) if (v instanceof Blob) n += v.size; return n; };
  quiet(() => {
    const s = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function send(b) { quiet(() => { const n = files(b); if (n) this.addEventListener('load', () => pass(0, n, 'file'), { once: true }); }); return s.apply(this, arguments); };
    const f = window.fetch;
    window.fetch = function fetch(u, o) { let n = 0; quiet(() => { n = files(o && o.body); }); const p = f.apply(this, arguments); if (n) p.then(() => pass(0, n, 'file'), () => {}); return p; };
  });
  // فيديو متحمّل بلينك مباشر: بيتحمّل منه جزء بس، فبنقيس الجزء اللي نزل فعلًا
  document.addEventListener('progress', (e) => quiet(() => {
    const v = e.target; if (!(v instanceof HTMLMediaElement) || !/^https?:/.test(v.currentSrc) || !(v.duration > 0) || v.duration === Infinity) return;
    let t = 0; for (let i = 0; i < v.buffered.length; i++) t += v.buffered.end(i) - v.buffered.start(i);
    window.postMessage({ __addad: 'media', url: v.currentSrc, part: Math.min(1, t / v.duration) }, location.origin === 'null' ? '*' : location.origin);
  }), true);
  addEventListener('pagehide', () => { send(); live(); });
})();
