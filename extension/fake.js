/* هل الاسم ده متعمل عشان يتلخبط مع موقع معروف؟ بيرجّع الموقع الأصلي، أو نص فاضي */
const BRANDS = ['facebook.com', 'google.com', 'instagram.com', 'whatsapp.com', 'messenger.com', 'paypal.com', 'amazon.com', 'microsoft.com', 'outlook.com', 'apple.com', 'icloud.com', 'netflix.com', 'youtube.com', 'twitter.com', 'linkedin.com', 'github.com', 'telegram.org', 'tiktok.com', 'snapchat.com', 'binance.com', 'coinbase.com', 'metamask.io', 'discord.com', 'roblox.com', 'steampowered.com', 'steamcommunity.com', 'epicgames.com', 'spotify.com', 'dropbox.com', 'yahoo.com', 'aliexpress.com', 'booking.com', 'airbnb.com', 'vodafone.com.eg', 'etisalat.eg', 'instapay.eg', 'fawry.com', 'paymob.com', 'banquemisr.com', 'nbe.com.eg', 'cibeg.com', 'alexbank.com', 'alrajhibank.com.sa', 'jumia.com.eg', 'dhl.com', 'fedex.com', 'aramex.com', 'egyptpost.org', 'claude.ai', 'chatgpt.com', 'openai.com'];
const TWO = /\.(com|co|org|net|gov|edu|ac)\.[a-z]{2}$/, baseOf = (h) => h.split('.').slice(TWO.test(h) ? -3 : -2).join('.');
const NAMES = new Map(BRANDS.map((b) => [baseOf(b).split('.')[0], b]));
const LURE = /^(login|logon|signin|verify|verification|secure|security|account|accounts|support|update|confirm|bonus|gift|gifts|free|wallet|recovery|unlock|help|service|billing|pay|payment|reward|rewards|auth|2fa)$/;
const plain = (s) => s.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/0/g, 'o').replace(/[1!|]/g, 'l').replace(/3/g, 'e').replace(/5/g, 's').replace(/4/g, 'a').replace(/8/g, 'b');
const LOOKS = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', һ: 'h', ո: 'n', ν: 'v', ο: 'o', α: 'a', ρ: 'p', к: 'k', т: 't', м: 'm', в: 'b', н: 'h', ı: 'i', ł: 'l', ɡ: 'g', ḷ: 'l', ọ: 'o', ạ: 'a', ẹ: 'e' };
/* xn-- لحروفها الأصلية (RFC 3492) */
function puny(s) {
  const d = s.lastIndexOf('-'), out = d > 0 ? [...s.slice(0, d)] : []; let n = 128, i = 0, bias = 72;
  for (let k = d > 0 ? d + 1 : 0; k < s.length;) {
    const was = i; for (let w = 1, t = 36; ; t += 36) { const c = s.charCodeAt(k++), v = c < 58 ? c - 22 : c - 97; if (!(v >= 0 && v < 36)) return ''; i += v * w; const m = t <= bias ? 1 : t >= bias + 26 ? 26 : t - bias; if (v < m) break; w *= 36 - m; }
    let x = i - was; x = was === 0 ? Math.floor(x / 700) : x >> 1; x += Math.floor(x / (out.length + 1)); let y = 0; for (; x > 455; y += 36) x = Math.floor(x / 35); bias = y + Math.floor(36 * x / (x + 38)); n += Math.floor(i / (out.length + 1)); i %= out.length + 1; if (n > 0x10ffff) return ''; out.splice(i++, 0, String.fromCodePoint(n));
  }
  return out.join('');
}
/* حرف ناقص، أو مكرر، أو اتنين متبدلين */
function slip(a, b) {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  return a.length < b.length ? a.slice(i) === b.slice(i + 1) : a.slice(i + 1) === b.slice(i) && a[i] === a[i - 1];
}
function lookalike(host) {
  const base = baseOf(host), raw = base.split('.')[0], sub = host.slice(0, -base.length - 1); if (BRANDS.some((b) => baseOf(b) === base)) return '';
  for (const b of BRANDS) if (sub && ('.' + sub + '.').includes('.' + b + '.')) return b; // facebook.com.حاجة.xyz
  let l = raw; if (raw.startsWith('xn--')) { const u = puny(raw.slice(4)); if (!u) return ''; const f = [...u.normalize('NFD')].filter((c) => !/\p{M}/u.test(c)).map((c) => LOOKS[c] || c).join(''); return /^[a-z0-9-]+$/.test(f) && NAMES.get(plain(f)) || ''; }
  if (NAMES.has(l) || /^(cloud|opena)$/.test(l)) return ''; // نفس الاسم بامتداد تاني: غالبًا فرع رسمي
  const p = plain(l); if (p !== l && NAMES.has(p)) return NAMES.get(p);
  for (const [n, b] of NAMES) if (n.length >= 6 && slip(l, n)) return b;
  const parts = l.split('-'); if (parts.length > 1) { const hit = parts.map((x) => NAMES.get(x) || NAMES.get(plain(x))).find(Boolean); if (hit && hit !== 'booking.com' && parts.some((x) => LURE.test(x))) return hit; }
  return '';
}
