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
  /* قناة بيانات من غير صوت ولا صورة ولا مايك = موقع بيوزّع ملفاته عن طريق الزوار، مش مكالمة */
  let mic = false, guard = false, cutAt = 0; const plain = (pc) => { try { return !mic && pc.getTransceivers().length === 0; } catch (e) { return false; } }, met = new Set();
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
  function tick() {
    for (const [pc, last] of calls) { if (pc.connectionState === 'closed') calls.delete(pc); else read(pc, last).catch(() => {}); }
    if (!calls.size) { clearInterval(poll); poll = 0; }
  }
  /* المستخدم منع الموقع ده يرفع من خطه: الاتصالات الشغّالة بتتقفل، والجديدة بتتعمل من غير طريق توصل بيه لحد، فالصفحة مابتقعش */
  addEventListener('message', (e) => { const d = e.data; if (e.source !== window || !d || d.__addad !== 'share') return; shareOff = d.off === true; guard = d.guard === true; pops = d.pops === true; if (shareOff || guard) for (const [pc, last] of calls) if (pc.connectionState !== 'closed' && (shareOff || plain(pc))) read(pc, last).catch(() => {}).then(() => { if (!shareOff) cut(); quiet(() => pc.close()); }); });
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
