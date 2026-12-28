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
    if (!any) return;
    for (const [id, n] of now) { const l = last.get(id) || [0, 0]; pass(Math.max(0, n[0] - l[0]), Math.max(0, n[1] - l[1]), 'call'); last.set(id, n); }
  }
  function tick() {
    for (const [pc, last] of calls) { if (pc.connectionState === 'closed') calls.delete(pc); else read(pc, last).catch(() => {}); }
    if (!calls.size) { clearInterval(poll); poll = 0; }
  }
  /* المستخدم منع الموقع ده يرفع من خطه: الاتصالات الشغّالة بتتقفل، والجديدة بتتعمل من غير طريق توصل بيه لحد، فالصفحة مابتقعش */
  addEventListener('message', (e) => { const d = e.data; if (e.source !== window || !d || d.__addad !== 'share') return; shareOff = d.off === true; if (shareOff) for (const [pc, last] of calls) read(pc, last).catch(() => {}).then(() => quiet(() => pc.close())); });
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
