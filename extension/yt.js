/* يوتيوب بيبعت مع بيانات الفيديو قايمة إعلانات: بنشيلها قبل ما المشغّل يقراها، والفيديو نفسه مابيتلمسش */
(() => {
  'use strict';
  const ADS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];
  const cut = (o) => { try { for (const x of Array.isArray(o) ? o.slice(0, 20) : [o]) if (x && typeof x === 'object') { for (const k of ADS) if (k in x) delete x[k]; if (x.playerResponse && typeof x.playerResponse === 'object') cut(x.playerResponse); } } catch (e) { /* الفيديو أهم */ } return o; };
  try { let v = window.ytInitialPlayerResponse; Object.defineProperty(window, 'ytInitialPlayerResponse', { configurable: true, enumerable: true, get: () => v, set: (x) => { v = cut(x); } }); if (v) cut(v); } catch (e) { /* متعرّفة قبلنا */ }
  const p = JSON.parse; JSON.parse = function parse() { return cut(p.apply(this, arguments)); };
  const j = Response.prototype.json; Response.prototype.json = function json() { return j.apply(this, arguments).then(cut); };
})();
