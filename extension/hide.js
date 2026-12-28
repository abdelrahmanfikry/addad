/* مكان الإعلان الفاضي بيختفي: بنسأل الإضافة عن أسامي العناصر اللي في الصفحة، وهي بترد باللي في القايمة. الصفحة نفسها مابتعرفش */
(() => {
  'use strict';
  if (globalThis.addadHide) return; globalThis.addadHide = true;
  const seen = new Set(); let fresh = [], timer = 0, watch = null;
  const ask = (m) => { try { return chrome.runtime.sendMessage(m).catch(() => null); } catch (e) { if (watch) watch.disconnect(); return Promise.resolve(null); } };
  const send = () => { timer = 0; while (fresh.length) ask({ type: 'names', list: fresh.splice(0, 2000) }); };
  const add = (n) => { if (!seen.has(n)) { seen.add(n); fresh.push(n); } };
  const read = (e) => { if (typeof e.id === 'string' && e.id) add('#' + e.id); if (e.classList) for (const c of e.classList) add('.' + c); };
  const scan = (root) => { read(root); for (const e of root.querySelectorAll('[id],[class]')) read(e); if (fresh.length && !timer) timer = setTimeout(send, 60); };
  const start = () => ask({ type: 'hide' }).then((r) => {
    if (!r || !r.on || watch) return; if (!r.names) return;
    watch = new MutationObserver((l) => { for (const m of l) { if (m.type === 'attributes') read(m.target); else for (const n of m.addedNodes) if (n.nodeType === 1) scan(n); } if (fresh.length && !timer) timer = setTimeout(send, 60); });
    watch.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id'] }); if (document.documentElement) scan(document.documentElement);
  });
  chrome.runtime.onMessage.addListener((m) => { if (!m || m.type !== 'hide') return; if (m.on) start(); else if (watch) { watch.disconnect(); watch = null; seen.clear(); } });
  start();
})();
