/* «شيل إعلان بإيدك»: تختار العنصر، فيختفي ويفضل مختفي في الموقع ده */
(() => {
  'use strict';
  if (globalThis.addadPick) { globalThis.addadPick(); return; }
  const F = '600 16px/1.6 "Segoe UI",Tahoma,sans-serif', mk = (t, css, text) => { const e = document.createElement(t); e.style.cssText = css; if (text) e.textContent = text; return e; };
  const host = mk('div', 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;display:block!important'), root = host.attachShadow({ mode: 'closed' });
  const cover = mk('div', 'position:fixed;inset:0;cursor:crosshair;touch-action:none'), frame = mk('div', 'position:fixed;box-sizing:border-box;border:3px solid #d3262f;background:#d3262f40;border-radius:4px;pointer-events:none;display:none');
  const bar = mk('div', 'position:fixed;bottom:16px;left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100vw - 32px);box-sizing:border-box;direction:rtl;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;background:#0d2240;color:#fff;border-radius:14px;padding:12px 16px;box-shadow:0 8px 30px #0008;font:' + F), say = mk('span', 'padding:0 6px', 'اضغط على الإعلان اللي عايز تشيله');
  const btn = (text, main, f) => { const b = mk('button', 'all:unset;box-sizing:border-box;min-height:44px;padding:8px 16px;border-radius:10px;cursor:pointer;border:1.5px solid ' + (main ? '#d3262f;background:#d3262f' : '#ffffff80') + ';font:' + F, text); b.onclick = (e) => { if (e.isTrusted) f(); }; return b; };
  const st = document.createElement('style'); st.textContent = 'button:focus-visible{outline:3px solid #8fc6fb;outline-offset:2px}button[hidden]{display:none!important}'; root.append(st, cover, frame, bar);
  let cur = null, path = [], fixed = false; const stable = (x) => /^[A-Za-z_-][\w-]*$/.test(x) && !/\d{3,}|[0-9a-f]{8,}/i.test(x) && x.length < 50, one = (s) => { try { return document.querySelectorAll(s).length === 1; } catch (e) { return false; } };
  const draw = () => { if (!cur) { frame.style.display = 'none'; return; } const r = cur.getBoundingClientRect(); Object.assign(frame.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }); };
  const at = (x, y) => { host.style.setProperty('pointer-events', 'none', 'important'); cover.style.pointerEvents = 'none'; const e = document.elementFromPoint(x, y); cover.style.pointerEvents = ''; host.style.removeProperty('pointer-events'); return e && e !== host && e !== document.body && e !== document.documentElement ? e : null; };
  function name(e) {
    if (e.id && stable(e.id) && one('#' + CSS.escape(e.id))) return '#' + CSS.escape(e.id);
    const tag = e.localName, cls = [...e.classList].filter(stable).slice(0, 4).map((c) => '.' + CSS.escape(c)).join('');
    if (tag === 'iframe' || tag === 'img') { try { const u = new URL(e.src), s = tag + '[src*="' + CSS.escape(u.hostname) + '"]'; if (u.hostname && u.hostname !== location.hostname && one(s)) return s; } catch (x) { /* مالوش عنوان */ } }
    if (cls && one(tag + cls)) return tag + cls;
    const l = []; for (let x = e; x && x !== document.body && x !== document.documentElement && l.length < 12; x = x.parentElement) { if (x !== e && x.id && stable(x.id) && one('#' + CSS.escape(x.id))) { l.unshift('#' + CSS.escape(x.id)); return l.join(' > '); } const same = x.parentElement ? [...x.parentElement.children].filter((y) => y.localName === x.localName) : [x]; l.unshift(x.localName + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(x) + 1) + ')' : '')); }
    return 'body > ' + l.join(' > ');
  }
  const end = () => { host.remove(); removeEventListener('keydown', key, true); removeEventListener('scroll', draw, true); globalThis.addadPick = null; }, key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); end(); } };
  const big = btn('أكبر', false, () => { const p = cur && cur.parentElement; if (p && p !== document.body && p !== document.documentElement) { path.push(cur); cur = p; draw(); } }), small = btn('أصغر', false, () => { if (path.length) { cur = path.pop(); draw(); } }), del = btn('شيله', true, () => {
    if (!cur) return; const sel = name(cur); try { if (!document.querySelector(sel)) throw new Error('none'); chrome.runtime.sendMessage({ type: 'gone', sel }).catch(() => {}); } catch (e) { say.textContent = 'ماعرفناش نشيل ده. اختار حاجة أكبر.'; return; }
    cur = null; path = []; fixed = false; draw(); show(); say.textContent = 'اتشال. اضغط على إعلان تاني، أو «خلصت».'; });
  const done = btn('خلصت', false, end), show = () => { big.hidden = small.hidden = del.hidden = !fixed; if (fixed) say.textContent = 'الأحمر هيختفي. مظبوط؟'; }; bar.append(say, del, big, small, done); show();
  cover.onpointermove = (e) => { if (fixed || e.pointerType === 'touch') return; cur = at(e.clientX, e.clientY); draw(); };
  cover.onclick = (e) => { if (!e.isTrusted) return; const x = at(e.clientX, e.clientY); if (!x) return; cur = x; path = []; fixed = true; draw(); show(); };
  addEventListener('keydown', key, true); addEventListener('scroll', draw, true); document.documentElement.append(host); globalThis.addadPick = end;
})();
