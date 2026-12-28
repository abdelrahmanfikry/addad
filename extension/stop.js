(async () => {
  'use strict';
  const $ = (x) => document.getElementById(x), r = await chrome.runtime.sendMessage({ type: 'stopped' }).catch(() => null), w = $('w'), add = (...l) => w.append(...l.map((x) => { if (typeof x === 'string') return x; const b = document.createElement('bdi'); b.textContent = x.b; return b; }));
  $('back').onclick = () => (history.length > 1 ? history.go(-1) : window.close()); setTimeout(() => $('back').focus(), 50);
  if (!r || !r.url) { w.textContent = 'اقفل التاب دي.'; $('go').hidden = true; return; }
  const host = new URL(r.url).hostname;
  if (r.like) { $('t').textContent = 'خد بالك، ده مش الموقع الأصلي'; add('إنت داخل على ', { b: host }, '، واسمه شبه ', { b: r.like }, ' بس مش هو.'); $('real').hidden = false; $('real').href = 'https://' + r.like + '/'; $('real').textContent = 'افتح ' + r.like; } else add({ b: host }, ' موجود في قايمة مواقع النصب.');
  $('go').onclick = (e) => { if (e.isTrusted) chrome.runtime.sendMessage({ type: 'stopGo' }).catch(() => {}); };
})();
