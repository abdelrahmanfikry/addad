/* بيطلب من الإضافة تخفي الإعلانات الخاصة بالموقع ده. الإخفاء العام بيعمله المتصفح نفسه من ads/hide.css، من غير مرور على عناصر الصفحة */
(() => {
  'use strict';
  if (globalThis.addadHide) return; globalThis.addadHide = true;
  const ask = (m) => { try { return chrome.runtime.sendMessage(m).catch(() => null); } catch (e) { return Promise.resolve(null); } };
  /* نافذة اتمنعت: سطر صغير بيقول، وفيه «افتحها» لو كنت عايزها */
  let note = null, gone = 0; const popped = (url) => {
    if (window !== top) return; if (note) note.remove(); clearTimeout(gone); const host = document.createElement('div'), root = host.attachShadow({ mode: 'closed' }), F = '600 15px/1.6 "Segoe UI",Tahoma,sans-serif'; host.style.cssText = 'all:initial!important;position:fixed!important;z-index:2147483647!important;bottom:16px!important;right:16px!important;max-width:calc(100vw - 32px)!important';
    const box = document.createElement('div'); box.style.cssText = 'direction:rtl;display:flex;align-items:center;gap:12px;background:#0d2240;color:#fff;border-radius:12px;padding:8px 16px;box-shadow:0 6px 24px #0007;font:' + F; let name = ''; try { name = new URL(url).hostname; } catch (e) { return; }
    const s = document.createElement('span'), b = document.createElement('button'); s.style.overflowWrap = 'anywhere'; s.textContent = 'منعنا نافذة: ' + name; b.textContent = 'افتحها'; b.style.cssText = 'all:unset;cursor:pointer;padding:8px 12px;border:1.5px solid #ffffff80;border-radius:8px;font:' + F;
    b.onclick = (e) => { if (!e.isTrusted) return; host.remove(); ask({ type: 'open', url }); }; box.append(s, b); root.append(box); (document.fullscreenElement && !/^(VIDEO|IFRAME)$/.test(document.fullscreenElement.tagName) ? document.fullscreenElement : document.documentElement).append(host); note = host; gone = setTimeout(() => host.remove(), 7000);
  };
  chrome.runtime.onMessage.addListener((m) => { if (m && m.type === 'pop') return popped(String(m.url)); });
  /* باسورد في صفحة مش مشفّرة: أي حد على نفس الشبكة يقدر يقراه. شبكة البيت مستثناة عشان صفحة الراوتر */
  const home = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[|[^.]+$)|\.(local|lan|home|test)$/.test(location.hostname); let told = false;
  if (!home) addEventListener('focusin', async (e) => {
    const f = e.target; if (told || !e.isTrusted || !(f instanceof HTMLInputElement) || f.type !== 'password' || (location.protocol === 'https:' && !(f.form && /^http:/.test(f.form.action)))) return; told = true; if (await ask({ type: 'pass' }) !== true) return;
    const host = document.createElement('div'), root = host.attachShadow({ mode: 'closed' }), F = '"Segoe UI",Tahoma,sans-serif', c = document.createElement('div'), h = document.createElement('b'), p = document.createElement('div'), b = document.createElement('button'); host.style.cssText = 'all:initial!important;position:fixed!important;z-index:2147483647!important;top:16px!important;right:16px!important;width:min(380px,calc(100vw - 32px))!important'; c.setAttribute('role', 'alert');
    c.style.cssText = 'direction:rtl;background:#0d2240;color:#fff;border:2px solid #e0343f;border-radius:14px;padding:14px 16px;box-shadow:0 10px 34px #0008;font:400 16px/1.6 ' + F; h.style.cssText = 'display:block;font:700 17px/1.5 ' + F; b.style.cssText = 'all:unset;box-sizing:border-box;margin-top:10px;min-height:44px;padding:8px 18px;border:1.5px solid #ffffff80;border-radius:10px;cursor:pointer;font:600 15px/1.6 ' + F;
    h.textContent = 'ماتكتبش الباسورد هنا'; p.textContent = 'الصفحة دي مش مشفّرة، فأي حد على نفس الشبكة يقدر يشوف اللي بتكتبه.'; b.textContent = 'فهمت'; b.onclick = (x) => { if (x.isTrusted) host.remove(); }; c.append(h, p, b); root.append(c); document.documentElement.append(host);
  }, true);
  ask({ type: 'hide' });
})();
