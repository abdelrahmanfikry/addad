/* بيقيس حجم الردود اللي السيرفر ماقالش حجمها، واللي وقفت في النص. عدد بايتات وعنوان بس، ومابيقراش المحتوى ولا بيغيّره. */
(() => {
  'use strict';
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
  // فيديو متحمّل بلينك مباشر: بيتحمّل منه جزء بس، فبنقيس الجزء اللي نزل فعلًا
  document.addEventListener('progress', (e) => quiet(() => {
    const v = e.target; if (!(v instanceof HTMLMediaElement) || !/^https?:/.test(v.currentSrc) || !(v.duration > 0) || v.duration === Infinity) return;
    let t = 0; for (let i = 0; i < v.buffered.length; i++) t += v.buffered.end(i) - v.buffered.start(i);
    window.postMessage({ __addad: 'media', url: v.currentSrc, part: Math.min(1, t / v.duration) }, location.origin === 'null' ? '*' : location.origin);
  }), true);
  addEventListener('pagehide', send);
})();
