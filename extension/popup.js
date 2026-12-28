'use strict';
/* نافذة الأيقونة: أهم الأرقام من غير ما تفتح الموقع. كل نص بيتحط textContent */
const ADDAD = 'https://abdelrahmanfikry.github.io/addad/', ROUTERLY = 'https://abdelrahmanfikry.github.io/routerly/';
let note = '';
const ask = (what, body) => chrome.runtime.sendMessage({ type: 'popup', what, body }).then((r) => { if (!r || r.error) throw new Error(r ? r.error : 'DOWN'); return r.data; }).catch((e) => { if (e.message !== 'LOCKED') throw e; note = 'الإعدادات مقفولة برقم سري. افتحها من موقع عدّاد.'; });
const size = (b) => { const [n, u] = b >= 2 ** 30 ? [b / 2 ** 30, 'جيجا'] : b >= 2 ** 20 ? [b / 2 ** 20, 'ميجا'] : [b / 1024, 'كيلو']; return n.toLocaleString('en-US', { maximumFractionDigits: n < 10 && u !== 'كيلو' ? 2 : 0 }) + ' ' + u; };
function el(tag, o = {}, ...kids) { const e = document.createElement(tag); for (const [k, v] of Object.entries(o)) k === 'on' ? e.addEventListener('click', v) : (e[k] = v); e.append(...kids.filter((x) => x !== null && x !== false)); return e; }
const mbs = (n) => (n >= 1000 ? n / 1000 + ' جيجا' : n + ' ميجا');
async function draw() {
  const root = document.getElementById('root');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }), s1 = await ask('one', { url: (tab && tab.url) || '' }), u = await ask(''), n = await ask('net', {}), p = u.plan, z = u.trip, left = p.gb ? p.gb * 2 ** 30 - p.used : 0, wk = n.list.filter((x) => x.to > Date.now() - 7 * 864e5).length + (n.cur ? 1 : 0);
    root.replaceChildren(...[
      u.notes.length > 0 && el('div', { id: 'notes' }, ...u.notes.slice(0, 5).map((x) => el('div', { className: 'c n', role: 'alert' }, el('div', { className: 't' }, el('b', { textContent: x.title }), el('button', { className: 'x', textContent: '×', ariaLabel: 'اقفل التنبيه', on: () => ask('seen', { id: x.id }).then(draw) })), el('div', { textContent: x.text }), el('div', { className: 'm', textContent: new Date(x.t).toLocaleString('ar-EG-u-nu-latn', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) }))), u.notes.length > 1 && el('button', { className: 'o', id: 'allx', textContent: 'اقفل كل التنبيهات (' + u.notes.length + ')', on: () => ask('seen', { id: 'all' }).then(draw) })),
      note && el('div', { className: 'c b', role: 'alert', textContent: note }),
      el('div', { className: 'c' }, el('div', { className: 't' }, el('b', { textContent: z ? 'من آخر تصفير' : 'النهارده' }), el('span', { className: u.track.on ? 'g' : 'b', textContent: u.track.on ? 'بيعدّ' : 'واقف' })), el('div', { className: 'big', textContent: size(z ? z.total : u.today.total) }),
        z && el('div', { className: 'm', textContent: 'من ' + new Date(z.t).toLocaleString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' · النهارده كله ' + size(u.today.total) }),
        p.gb > 0 && el('div', { className: 'm', textContent: left >= 0 ? 'فاضل ' + size(left) + ' من الباقة' : 'زايد عن الباقة ' + size(-left) }),
        (z || u.today).sites.length > 0 && el('ul', {}, ...(z || u.today).sites.slice(0, 3).map((s) => el('li', {}, el('span', { textContent: s.site, dir: 'ltr' }), el('b', { textContent: size(s.down + s.up) })))),
        el('button', { id: 'zero', className: 'o', style: 'margin-top:10px;width:100%', textContent: 'صفّر', on: () => ask('reset', {}).then(draw) })),
      s1.site && el('div', { className: 'c', id: 'here' }, el('div', { className: 't' }, el('b', { textContent: s1.site, dir: 'ltr' }), el('b', { textContent: size(s1.used) })), el('div', { className: 'm', textContent: 'الموقع المفتوح، النهارده' + (s1.time >= 60 ? ' · ' + (s1.time >= 3600 ? Math.floor(s1.time / 3600) + ' ساعة و' : '') + Math.floor(s1.time / 60) % 60 + ' دقيقة' : '') }),
        el('label', { className: 't', style: 'align-items:center;margin-top:8px' }, el('span', { textContent: 'حد في اليوم' }), (() => {
          const now = s1.limit ? s1.limit.mb : 0, s = el('select', { id: 'lim' }, ...[...new Set([0, 200, 500, 1000, 2000, 5000, now])].sort((a, b) => a - b).map((v) => el('option', { value: v, textContent: v ? mbs(v) + (s1.used >= v * 2 ** 20 ? ' (عدّيته)' : '') : 'من غير', disabled: v > 0 && v !== now && s1.used >= v * 2 ** 20 }))); s.value = now;
          s.addEventListener('change', () => ask('limit', { site: s1.site, mb: Number(s.value) }).then(() => { s.blur(); draw(); })); return s; })())),
      el('div', { className: 'c' }, el('div', { className: 't' }, el('b', { textContent: 'خط النت' }), el('span', { className: n.cur ? 'b' : n.on ? 'g' : 'm', textContent: n.cur ? 'واقع دلوقتي' : n.on ? 'شغّال' : 'مش متراقب' })),
        el('div', { className: 't', style: 'align-items:center;margin-top:6px' }, el('span', { className: 'm', textContent: n.on || wk ? 'انقطاعات آخر 7 أيام: ' + wk : 'سجّل الانقطاعات أوتوماتيك' }), el('button', { className: n.on ? 'o' : '', id: 'net', textContent: n.on ? 'وقّف' : 'راقب', on: () => ask('net', { on: !n.on, address: n.host }).then(draw) }))),
      el('div', { className: 'c t', style: 'align-items:center' }, el('div', {}, el('b', { textContent: 'نت الموبايل' }), el('div', { className: 'm', textContent: u.opts.hot ? 'الصور والفيديو ممنوعين' : 'أقصى توفير بضغطة' })), el('button', { id: 'hot', className: u.opts.hot ? 'o' : '', textContent: u.opts.hot ? 'رجّع العادي' : 'شغّل', on: () => ask('hot', { on: !u.opts.hot }).then(draw) })),
      el('label', { className: 'c t', style: 'align-items:center' }, el('b', { textContent: 'أقصى جودة ليوتيوب' }), (() => { const s = el('select', { id: 'q' }, ...[['', 'من غير حد'], ['hd1080', '1080p'], ['hd720', '720p'], ['large', '480p'], ['medium', '360p']].map(([value, textContent]) => el('option', { value, textContent }))); s.value = u.opts.quality; s.addEventListener('change', () => ask('quality', { q: s.value }).then(draw)); return s; })()),
      !u.track.on && el('div', { className: 'a' }, el('button', { id: 'go', textContent: 'العدّ واقف. شغّله', on: () => ask('track', { on: true }).then(draw) })),
      el('div', { className: 'a' }, el('button', { id: 'open', textContent: 'افتح عدّاد', on: () => { chrome.tabs.create({ url: ADDAD }); close(); } }), el('button', { className: 'o', textContent: 'افتح Routerly', on: () => { chrome.tabs.create({ url: ROUTERLY }); close(); } }))].filter(Boolean));
  } catch (e) { root.replaceChildren(el('div', { className: 'c', textContent: 'الإضافة مابتردش. اضغط ⟳ عليها في صفحة الإضافات.' })); }
}
draw(); setInterval(() => { if (document.activeElement.tagName !== 'SELECT') draw(); }, 4000);
