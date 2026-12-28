/* مكان الإعلان الفاضي بيختفي: بنسأل الإضافة عن أسامي العناصر اللي في الصفحة، وهي بترد باللي في القايمة. الصفحة نفسها مابتعرفش */
(() => {
  'use strict';
  if (globalThis.addadHide) return; globalThis.addadHide = true;
  const seen = new Set(); let fresh = [], timer = 0, watch = null;
  const ask = (m) => { try { return chrome.runtime.sendMessage(m).catch(() => null); } catch (e) { if (watch) watch.disconnect(); return Promise.resolve(null); } };
  const send = () => { timer = 0; while (fresh.length) ask({ type: 'names', list: fresh.splice(0, 2000) }); };
  /* الإخفاء بيحصل هنا قبل ما الصفحة تترسم، من غير ما نستنى رد. الإضافة بعدها بتثبّته أو بتلغيه */
  let list = null, sheet = null; const quick = (n) => { if (list && list.has(n)) { try { sheet.insertRule(n + '{display:none!important}'); } catch (e) { /* اسم غريب */ } } };
  const early = () => { if (list || !globalThis.addadNames) return; try { sheet = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; list = new Set(globalThis.addadNames.split(' ')); globalThis.addadNames = ''; } catch (e) { list = null; } };
  const undo = (bad) => { if (!sheet) return; if (!bad) { sheet.replaceSync(''); list = null; return; } for (const x of bad) list.delete(x); for (let i = sheet.cssRules.length - 1; i >= 0; i--) if (bad.includes(sheet.cssRules[i].selectorText)) sheet.deleteRule(i); };
  const add = (n) => { if (!seen.has(n)) { seen.add(n); fresh.push(n); quick(n); } };
  const read = (e) => { if (typeof e.id === 'string' && e.id) add('#' + e.id); if (e.classList) for (const c of e.classList) add('.' + c); };
  const scan = (root) => { read(root); for (const e of root.querySelectorAll('[id],[class]')) read(e); if (fresh.length && !timer) timer = setTimeout(send, 60); };
  const look = () => { if (watch) return;
    watch = new MutationObserver((l) => { for (const m of l) { if (m.type === 'attributes') read(m.target); else for (const n of m.addedNodes) if (n.nodeType === 1) scan(n); } if (fresh.length && !timer) timer = setTimeout(send, 60); });
    watch.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id'] }); if (document.documentElement) scan(document.documentElement);
  };
  const rest = () => { if (watch) { watch.disconnect(); watch = null; } seen.clear(); fresh = []; undo(); };
  const start = () => ask({ type: 'hide' }).then((r) => { if (!r) return; if (!r.on || !r.names) return rest(); undo(r.bad || []); look(); });
  /* نافذة اتمنعت: سطر صغير بيقول، وفيه «افتحها» لو كنت عايزها */
  let note = null, gone = 0; const popped = (url) => {
    if (window !== top) return; if (note) note.remove(); clearTimeout(gone); const host = document.createElement('div'), root = host.attachShadow({ mode: 'closed' }), F = '600 15px/1.6 "Segoe UI",Tahoma,sans-serif'; host.style.cssText = 'all:initial!important;position:fixed!important;z-index:2147483647!important;bottom:16px!important;right:16px!important;max-width:calc(100vw - 32px)!important';
    const box = document.createElement('div'); box.style.cssText = 'direction:rtl;display:flex;align-items:center;gap:12px;background:#0d2240;color:#fff;border-radius:12px;padding:8px 16px;box-shadow:0 6px 24px #0007;font:' + F; let name = ''; try { name = new URL(url).hostname; } catch (e) { return; }
    const s = document.createElement('span'), b = document.createElement('button'); s.style.overflowWrap = 'anywhere'; s.textContent = 'منعنا نافذة: ' + name; b.textContent = 'افتحها'; b.style.cssText = 'all:unset;cursor:pointer;padding:8px 12px;border:1.5px solid #ffffff80;border-radius:8px;font:' + F;
    b.onclick = (e) => { if (!e.isTrusted) return; host.remove(); ask({ type: 'open', url }); }; box.append(s, b); root.append(box); (document.fullscreenElement && !/^(VIDEO|IFRAME)$/.test(document.fullscreenElement.tagName) ? document.fullscreenElement : document.documentElement).append(host); note = host; gone = setTimeout(() => host.remove(), 7000);
  };
  chrome.runtime.onMessage.addListener((m) => { if (m && m.type === 'pop') return popped(String(m.url)); if (!m || m.type !== 'hide') return; if (m.on) start(); else rest(); });
  try { chrome.storage.local.get('quick').then((x) => { const q = x.quick; if (q && q.on && !q.ok.some((s) => location.hostname === s || location.hostname.endsWith('.' + s))) { early(); look(); } start(); }, start); } catch (e) { /* الإضافة اتحدّثت */ }
})();
