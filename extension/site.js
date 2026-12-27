/* الموقع العام يسأل، والإضافة ترد. بيشتغل على صفحة عدّاد بس */
(() => {
  'use strict';
  if (globalThis.addadSite) return; globalThis.addadSite = true;
  const reply = (m) => window.postMessage({ __addadExt: 1, ...m }, location.origin);
  const hello = () => reply({ hello: chrome.runtime.getManifest().version });
  addEventListener('message', async (e) => {
    const d = e.data; if (e.source !== window || !d || d.__addadAsk !== 1) return;
    if (!chrome.runtime || !chrome.runtime.id) return; // نسخة قديمة بعد التحديث: الجديدة هي اللي ترد
    if (d.hello) return hello();
    try { reply({ id: d.id, ...await chrome.runtime.sendMessage({ type: 'site', what: String(d.what || ''), body: d.body }) }); }
    catch (x) { reply({ id: d.id, error: 'EXT_GONE' }); }
  });
  hello();
})();
