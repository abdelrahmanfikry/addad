/* بيوصّل القياسات من الصفحة للإضافة */
(() => {
  'use strict';
  if (globalThis.addadRelay) return; globalThis.addadRelay = true;
  const send = (m) => { try { chrome.runtime.sendMessage(m).catch(() => {}); } catch (e) { /* الإضافة اتحدّثت والصفحة قديمة */ } };
  // هل المستخدم منع الموقع ده يرفع من خطه؟ بنسأل أول ما الصفحة تفتح، ولو غيّر رأيه الإضافة بتقول
  const share = (r) => window.postMessage({ __addad: 'share', off: r.off === true, guard: r.guard === true, pops: r.pops === true, meet: r.meet || null }, location.origin === 'null' ? '*' : location.origin);
  try { chrome.runtime.sendMessage({ type: 'share' }).then((r) => { if (r && (r.off || r.guard || r.pops || (r.meet && (r.meet.cam || r.meet.seen || r.meet.mic)))) share(r); }, () => {}); chrome.runtime.onMessage.addListener((m) => { if (m && m.type === 'share') share(m); }); } catch (e) { /* صفحة قديمة */ }
  addEventListener('message', (e) => {
    const d = e.data; if (e.source !== window || !d || typeof d !== 'object') return;
    if (d.__addad === 'sizes' && Array.isArray(d.list)) send({ type: 'sizes', list: d.list.slice(0, 200) });
    if (d.__addad === 'live') send({ type: 'live', down: Number(d.down), up: Number(d.up), call: d.call === true });
    if (d.__addad === 'pop' && /^https?:/.test(String(d.url))) send({ type: 'pop', url: String(d.url).slice(0, 2000) });
    if (d.__addad === 'peer') send({ type: 'peer', cut: d.cut === true, n: Number(d.n), list: Array.isArray(d.list) ? d.list.slice(0, 20).map(String) : [] });
    if (d.__addad === 'media') send({ type: 'media', url: String(d.url), part: Number(d.part) });
  });
  // المتصفح نفسه بيقول الحجم الحقيقي للصفحة ولأي ملف السيرفر بتاعه سامح
  try {
    let list = [], t = 0;
    const flush = () => { t = 0; if (list.length) send({ type: 'exact', list: list.splice(0) }); };
    new PerformanceObserver((l) => {
      for (const p of l.getEntries()) if (p.transferSize > 0 && /^https?:/.test(p.name)) list.push([p.name, p.encodedBodySize]);
      if (!t && list.length) t = setTimeout(flush, 300);
    }).observe({ type: 'resource', buffered: true });
    addEventListener('load', () => setTimeout(() => { const n = performance.getEntriesByType('navigation')[0]; if (n && n.transferSize > 0) send({ type: 'exact', list: [[n.name, n.encodedBodySize]] }); }, 0));
    addEventListener('pagehide', flush);
  } catch (e) { /* متصفح قديم */ }
})();
