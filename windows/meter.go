package main

// محرك العدّ. نفس منطق addad.js: إجمالي من كارت الشبكة، وكل موقع من بروكسي محلي مابيفكّش تشفير.

import (
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
)

type pair [2]int64

func (p pair) sum() int64 { return p[0] + p[1] }

type day struct {
	Total *pair           `json:"total,omitempty"`
	Home  *pair           `json:"home,omitempty"`
	Sites map[string]pair `json:"sites"`
	Apps  map[string]pair `json:"apps,omitempty"`
}
type plan struct {
	GB          float64 `json:"gb"`
	Day         int     `json:"day"`
	Before      float64 `json:"before"`
	BeforeCycle string  `json:"beforeCycle"`
}
type lastRead struct {
	Mac  string  `json:"mac"`
	N    pair    `json:"n"`
	T    int64   `json:"t"`
	Boot float64 `json:"boot"`
	Run  string  `json:"run"`
}
type store struct {
	V     int             `json:"v"`
	Since int64           `json:"since"`
	Track bool            `json:"track"`
	Plan  plan            `json:"plan"`
	Days  map[string]*day `json:"days"`
	Last  *lastRead       `json:"last"`
}

var errLocal = errors.New("LOCAL_ADDRESS")
var localNets = func() (out []netip.Prefix) {
	for _, s := range []string{"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16", "::/127", "fc00::/7", "fe80::/10"} {
		out = append(out, netip.MustParsePrefix(s))
	}
	return
}()

func isLocal(ip netip.Addr) bool {
	ip = ip.Unmap().WithZone("")
	for _, p := range localNets {
		if p.Contains(ip) {
			return true
		}
	}
	return !ip.IsValid()
}

//go:embed owners.json
var ownersJSON []byte
var owners = func() (o [][2]string) {
	if json.Unmarshal(ownersJSON, &o) != nil {
		panic("owners.json")
	}
	return
}()
var (
	instaCDN = regexp.MustCompile(`^(instagram|scontent[^.]*\.cdninstagram)\..*fbcdn\.net$`)
	hosted   = regexp.MustCompile(`(?:^|\.)([a-z0-9-]+\.(?:github\.io|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|netlify\.app|vercel\.app|blogspot\.com))$`)
	second   = regexp.MustCompile(`^(com|co|net|org|gov|edu|ac|mil|sch|or|ne|go|gob)$`)
	dayRe    = regexp.MustCompile(`^\d{4}-\d\d-\d\d$`)
)

func siteOf(host string) string {
	host = strings.TrimSuffix(strings.ToLower(host), ".")
	if net.ParseIP(host) != nil {
		return host
	}
	if instaCDN.MatchString(host) {
		return "instagram.com"
	}
	for _, o := range owners {
		if host == o[0] || strings.HasSuffix(host, "."+o[0]) {
			return o[1]
		}
	}
	if m := hosted.FindStringSubmatch(host); m != nil {
		return m[1]
	}
	p := strings.Split(host, ".")
	n := 2
	if len(p) > 2 && len(p[len(p)-1]) == 2 && second.MatchString(p[len(p)-2]) {
		n = 3
	}
	if len(p) > n {
		p = p[len(p)-n:]
	}
	return strings.Join(p, ".")
}

func dayKey(t time.Time) string { return t.Format("2006-01-02") }

// أول يوم في الباقة الحالية. يوم 31 في شهر أقصر = آخر يوم فيه
func cycleOf(now time.Time, d int) (time.Time, time.Time) {
	at := func(y int, m time.Month) time.Time {
		last := time.Date(y, m+1, 0, 12, 0, 0, 0, now.Location()).Day()
		return time.Date(y, m, min(d, last), 0, 0, 0, 0, now.Location())
	}
	s := at(now.Year(), now.Month())
	if s.After(now) {
		f := time.Date(now.Year(), now.Month()-1, 1, 0, 0, 0, 0, now.Location())
		s = at(f.Year(), f.Month())
	}
	f := time.Date(s.Year(), s.Month()+1, 1, 0, 0, 0, 0, now.Location())
	return s, at(f.Year(), f.Month())
}

// عدّاد الراوتر 32 بت: بيلف كل 4 جيجا، وبيرجع صفر مع الريستارت
func wanDelta(last, cur int64, seconds float64) int64 {
	if cur >= last {
		return cur - last
	}
	limit := int64(math.Max(1, seconds) * 125e6)
	if w := cur + 1<<32 - last; w >= 0 && w <= limit {
		return w
	}
	if cur <= limit {
		return cur
	}
	return 0
}

type liveConn struct {
	net.Conn
	site, app    string
	down, up     atomic.Int64
	seenD, seenU int64
	m            *meter
	once         sync.Once
}

func (c *liveConn) Read(b []byte) (int, error) {
	n, e := c.Conn.Read(b)
	c.down.Add(int64(n))
	return n, e
}
func (c *liveConn) Write(b []byte) (int, error) {
	n, e := c.Conn.Write(b)
	c.up.Add(int64(n))
	return n, e
}
func (c *liveConn) CloseWrite() error { return c.Conn.(*net.TCPConn).CloseWrite() }
func (c *liveConn) Close() error {
	e := c.Conn.Close()
	c.once.Do(func() { c.m.mu.Lock(); c.m.flush(c); delete(c.m.live, c); c.m.mu.Unlock() })
	return e
}

type nic struct {
	Mac   string
	IP    string
	Index int
	Name  string
}

type meter struct {
	mu         sync.Mutex
	file, addr string
	data       store
	live       map[*liveConn]bool
	dirty      bool
	saveErr    string
	trackErr   string
	listening  bool
	active     bool
	homeOK     bool
	totalOK    bool
	homeLast   *lastRead
	wanAt      time.Time
	run        string
	allowLocal bool
	now        func() time.Time
	nic        func() (*nic, string) // الكارت وعنوان الراوتر
	counter    func(*nic) (pair, bool)
	wan        func(router, from string) (pair, bool)
	proxyOn    func(pac string) error
	proxyOff   func(pac string) error
	auto       bool
	srv        *http.Server
	tr         *http.Transport
}

func newMeter(file, addr string) *meter {
	r := make([]byte, 6)
	rand.Read(r)
	m := &meter{file: file, addr: addr, live: map[*liveConn]bool{}, now: time.Now, run: hex.EncodeToString(r), nic: findNIC, counter: readCounter, proxyOn: systemProxyOn, proxyOff: systemProxyOff, auto: systemProxyAuto}
	w := &wanReader{}
	m.wan = w.read
	m.data = m.blank()
	m.tr = &http.Transport{DialContext: m.dial, DisableCompression: true, DisableKeepAlives: true, ResponseHeaderTimeout: 2 * time.Minute}
	return m
}
func (m *meter) blank() store {
	return store{V: 1, Since: m.now().UnixMilli(), Plan: plan{Day: 1}, Days: map[string]*day{}}
}
func (m *meter) pac() string { return "http://" + m.addr + "/proxy.pac" }

func (m *meter) load() {
	b, err := os.ReadFile(m.file)
	if err != nil {
		return
	}
	d := m.blank()
	if json.Unmarshal(b, &d) != nil || d.V != 1 || d.Days == nil {
		os.Rename(m.file, m.file+".damaged-"+strconv.FormatInt(m.now().UnixMilli(), 10))
		return
	}
	ok := func(p *pair) bool { return p == nil || (p[0] >= 0 && p[1] >= 0) }
	for k, x := range d.Days {
		if x == nil || !dayRe.MatchString(k) || !ok(x.Total) || !ok(x.Home) {
			delete(d.Days, k)
			continue
		}
		if x.Sites == nil {
			x.Sites = map[string]pair{}
		}
	}
	if d.Plan.Day < 1 || d.Plan.Day > 31 {
		d.Plan = plan{Day: 1}
	}
	m.data = d
}
func siteSum(d *day) (s pair) {
	for _, n := range d.Sites {
		s[0] += n[0]
		s[1] += n[1]
	}
	return
}

// أكبر رقم من الاتنين: عدّاد الكارت بيتقرا كل كام ثانية
func dayTotal(d *day) pair {
	s := siteSum(d)
	if d.Total != nil && d.Total.sum() >= s.sum() {
		return *d.Total
	}
	return s
}
func (m *meter) save(force bool) bool {
	if !m.dirty && !force {
		return true
	}
	keys := make([]string, 0, len(m.data.Days))
	for k := range m.data.Days {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for i, k := range keys {
		if i < len(keys)-400 {
			delete(m.data.Days, k)
		} else if d := m.data.Days[k]; k < dayKey(m.now().AddDate(0, 0, -62)) && len(d.Sites) > 0 {
			t := dayTotal(d) // بعد شهرين بيفضل إجمالي اليوم بس
			d.Total, d.Sites, d.Apps = &t, map[string]pair{}, nil
		}
	}
	b, err := json.Marshal(m.data)
	if err == nil {
		err = os.MkdirAll(filepath.Dir(m.file), 0o700)
	}
	if err == nil {
		err = os.WriteFile(m.file+".tmp", b, 0o600)
	}
	if err == nil {
		err = os.Rename(m.file+".tmp", m.file)
	}
	if err != nil {
		m.saveErr = "SAVE_FAILED"
		return false
	}
	m.dirty, m.saveErr = false, ""
	return true
}
func (m *meter) add(kind string, down, up int64, site string) {
	if down <= 0 && up <= 0 {
		return
	}
	k := dayKey(m.now())
	d := m.data.Days[k]
	if d == nil {
		d = &day{Sites: map[string]pair{}}
		m.data.Days[k] = d
	}
	m.dirty = true
	switch kind {
	case "site":
		p, had := d.Sites[site]
		if !had && len(d.Sites) >= 2000 {
			return
		}
		d.Sites[site] = pair{p[0] + down, p[1] + up}
	case "app":
		if d.Apps == nil {
			d.Apps = map[string]pair{}
		}
		p := d.Apps[site]
		d.Apps[site] = pair{p[0] + down, p[1] + up}
	case "total":
		if d.Total == nil {
			d.Total = &pair{}
		}
		d.Total[0] += down
		d.Total[1] += up
	case "home":
		if d.Home == nil {
			d.Home = &pair{}
		}
		d.Home[0] += down
		d.Home[1] += up
	}
}
func (m *meter) flush(c *liveConn) {
	d, u := c.down.Load(), c.up.Load()
	m.add("site", d-c.seenD, u-c.seenU, c.site)
	m.add("app", d-c.seenD, u-c.seenU, c.app)
	c.seenD, c.seenU = d, u
}
func (m *meter) flushAll() {
	for c := range m.live {
		m.flush(c)
	}
}

type appKey struct{}

// مين البرنامج اللي فتح الاتصال ده
func withApp(r *http.Request) context.Context {
	_, p, _ := net.SplitHostPort(r.RemoteAddr)
	n, _ := strconv.Atoi(p)
	return context.WithValue(r.Context(), appKey{}, appOfPort(n))
}

/* --- البروكسي: للنت بس، فمفيش صفحة تستعمله عشان توصل لشبكة البيت --- */
func (m *meter) dial(ctx context.Context, network, addr string) (net.Conn, error) {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	d := net.Dialer{Timeout: 30 * time.Second, FallbackDelay: 800 * time.Millisecond, KeepAlive: 30 * time.Second}
	if !m.allowLocal {
		// بيتفحص العنوان الحقيقي وقت الاتصال نفسه
		d.Control = func(_, a string, _ syscall.RawConn) error {
			ap, err := netip.ParseAddrPort(a)
			if err != nil || isLocal(ap.Addr()) {
				return errLocal
			}
			return nil
		}
	}
	c, err := d.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, err
	}
	app, _ := ctx.Value(appKey{}).(string)
	l := &liveConn{Conn: c, site: siteOf(host), app: app, m: m}
	m.mu.Lock()
	m.live[l] = true
	m.mu.Unlock()
	return l, nil
}

var hop = []string{"Proxy-Connection", "Proxy-Authorization", "Connection", "Keep-Alive", "Te", "Trailer", "Upgrade"}

func (m *meter) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodConnect {
		m.connect(w, r)
		return
	}
	if !r.URL.IsAbs() {
		if r.Host != m.addr || r.URL.Path != "/proxy.pac" {
			http.Error(w, "not found", 404)
			return
		}
		w.Header().Set("Content-Type", "application/x-ns-proxy-autoconfig")
		w.Header().Set("Cache-Control", "no-store")
		io.WriteString(w, pacText(m.addr))
		return
	}
	if r.URL.Scheme != "http" {
		http.Error(w, "bad request", 400)
		return
	}
	out := r.Clone(withApp(r))
	out.RequestURI = ""
	for _, h := range hop {
		out.Header.Del(h)
	}
	if r.ContentLength == 0 {
		out.Body = nil
	}
	if _, ok := out.Header["User-Agent"]; !ok {
		out.Header.Set("User-Agent", "")
	}
	rs, err := m.tr.RoundTrip(out)
	if err != nil {
		http.Error(w, "Addad: the site did not answer", 502)
		return
	}
	defer rs.Body.Close()
	for _, h := range hop {
		rs.Header.Del(h)
	}
	for k, v := range rs.Header {
		w.Header()[k] = v
	}
	w.WriteHeader(rs.StatusCode)
	fl, _ := w.(http.Flusher)
	buf := make([]byte, 32<<10)
	for {
		n, e := rs.Body.Read(buf)
		if n > 0 {
			if _, we := w.Write(buf[:n]); we != nil {
				return
			}
			if fl != nil {
				fl.Flush()
			}
		}
		if e != nil {
			if e != io.EOF {
				panic(http.ErrAbortHandler)
			}
			return
		}
	}
}
func (m *meter) connect(w http.ResponseWriter, r *http.Request) {
	host, port, err := net.SplitHostPort(r.Host)
	if p, e := strconv.Atoi(port); err != nil || e != nil || host == "" || p < 1 || p > 65535 {
		http.Error(w, "bad request", 400)
		return
	}
	up, err := m.dial(withApp(r), "tcp", r.Host)
	if err != nil {
		code := 502
		if errors.Is(err, errLocal) {
			code = 403
		}
		http.Error(w, "Addad: could not connect", code)
		return
	}
	defer up.Close()
	client, rw, err := w.(http.Hijacker).Hijack()
	if err != nil {
		return
	}
	defer client.Close()
	client.SetDeadline(time.Time{})
	if _, err = client.Write([]byte("HTTP/1.1 200 Connection Established\r\n\r\n")); err != nil {
		return
	}
	done := make(chan bool, 2)
	go func() {
		_, e := io.Copy(up, rw.Reader)
		if e == nil {
			e = up.(*liveConn).CloseWrite()
		}
		done <- e == nil
	}()
	go func() {
		_, e := io.Copy(client, up)
		if e == nil {
			if t, ok := client.(*net.TCPConn); ok {
				e = t.CloseWrite()
			}
		}
		done <- e == nil
	}()
	if <-done {
		<-done
	}
}

func pacText(addr string) string {
	return `function FindProxyForURL(url, host) {
  if (isPlainHostName(host) || host.indexOf(':') >= 0 || /\.(local|localhost|test|internal|lan|home)$/i.test(host)) return 'DIRECT';
  var ip = /^[0-9.]+$/.test(host) ? host : dnsResolve(host);
  if (ip && (isInNet(ip, '10.0.0.0', '255.0.0.0') || isInNet(ip, '172.16.0.0', '255.240.0.0') || isInNet(ip, '192.168.0.0', '255.255.0.0') || isInNet(ip, '127.0.0.0', '255.0.0.0') || isInNet(ip, '169.254.0.0', '255.255.0.0') || isInNet(ip, '100.64.0.0', '255.192.0.0'))) return 'DIRECT';
  return 'PROXY ` + addr + `; DIRECT';
}
`
}

/* --- الإجماليات --- */
func (m *meter) tick(manual bool) {
	n, router := m.nic()
	var cur pair
	ok := false
	if n != nil {
		cur, ok = m.counter(n)
	}
	m.mu.Lock()
	t := m.now()
	m.flushAll()
	m.totalOK = ok
	if ok {
		last, boot := m.data.Last, float64(t.UnixMilli())-uptimeMS()
		same := last != nil && last.Run == m.run
		sameBoot := last != nil && dayKey(time.UnixMilli(last.T)) == dayKey(t) && math.Abs(last.Boot-boot) < 12e4
		if last != nil && last.Mac == n.Mac && (same || sameBoot) {
			var d pair
			for i := range d {
				if cur[i] >= last.N[i] {
					d[i] = cur[i] - last.N[i]
				} else if same {
					d[i] = cur[i]
				}
			}
			m.add("total", d[0], d[1], "")
		}
		if !same {
			m.dirty = true
		}
		m.data.Last = &lastRead{Mac: n.Mac, N: cur, T: t.UnixMilli(), Boot: boot, Run: m.run}
	}
	ask := manual || time.Since(m.wanAt) > 14*time.Second // الراوتر كل 15 ثانية كفاية
	if ask {
		m.wanAt = time.Now()
	}
	m.mu.Unlock()
	if !ask {
		return
	}
	var w pair
	ok = false
	if n != nil && router != "" {
		w, ok = m.wan(router, n.IP)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.homeOK = ok
	if ok {
		t = m.now()
		if h := m.homeLast; h != nil && h.Mac == router {
			s := float64(t.UnixMilli()-h.T) / 1000
			m.add("home", wanDelta(h.N[0], w[0], s), wanDelta(h.N[1], w[1], s), "")
		}
		m.homeLast = &lastRead{Mac: router, N: w, T: t.UnixMilli()}
	}
}

func (m *meter) track(on bool) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if on {
		if !m.listening {
			return errors.New("METER_PORT_BUSY")
		}
		if err := m.proxyOn(m.pac()); err != nil {
			return err
		}
	} else if err := m.proxyOff(m.pac()); err != nil {
		return err
	}
	m.active, m.trackErr, m.data.Track = on, "", on
	m.save(true)
	return nil
}
func (m *meter) setPlan(gb, day, before float64) error {
	if !(gb >= 0 && gb <= 100000) || day != math.Trunc(day) || day < 1 || day > 31 || !(before >= 0 && before <= 100000) {
		return errors.New("BAD_PLAN")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	s, _ := cycleOf(m.now(), int(day))
	m.data.Plan = plan{gb, int(day), before, dayKey(s)}
	if !m.save(true) {
		return errors.New("SAVE_FAILED")
	}
	return nil
}
func (m *meter) clear() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.flushAll()
	m.data.Days, m.data.Since, m.data.Plan.Before = map[string]*day{}, m.now().UnixMilli(), 0
	if !m.save(true) {
		return errors.New("SAVE_FAILED")
	}
	return nil
}

type obj = map[string]any

type row struct {
	Site string `json:"site"`
	Down int64  `json:"down"`
	Up   int64  `json:"up"`
}

func ranked(m map[string]pair) []row {
	list := make([]row, 0, len(m))
	for s, n := range m {
		list = append(list, row{s, n[0], n[1]})
	}
	sort.Slice(list, func(i, j int) bool {
		a, b := list[i].Down+list[i].Up, list[j].Down+list[j].Up
		return a > b || a == b && list[i].Site < list[j].Site
	})
	return list
}

func (m *meter) rangeOf(from string) obj {
	var all, measured pair
	var home *int64
	sites, apps := map[string]pair{}, map[string]pair{}
	for k, d := range m.data.Days {
		if k < from {
			continue
		}
		t := dayTotal(d)
		all[0] += t[0]
		all[1] += t[1]
		if d.Home != nil {
			if home == nil {
				home = new(int64)
			}
			*home += d.Home.sum()
		}
		for s, n := range d.Apps {
			p := apps[s]
			apps[s] = pair{p[0] + n[0], p[1] + n[1]}
		}
		for s, n := range d.Sites {
			p := sites[s]
			sites[s] = pair{p[0] + n[0], p[1] + n[1]}
			measured[0] += n[0]
			measured[1] += n[1]
		}
	}
	list := ranked(sites)
	n := len(list)
	if n > 200 {
		list = list[:200]
	}
	return obj{"down": all[0], "up": all[1], "total": all.sum(), "home": home, "measured": measured.sum(), "count": n, "sites": list, "apps": ranked(apps)}
}
func (m *meter) report() obj {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.flushAll()
	t := m.now()
	p := m.data.Plan
	start, end := cycleOf(t, p.Day)
	sk := dayKey(start)
	days := []obj{}
	used := float64(0)
	for d := start; dayKey(d) <= dayKey(t); d = d.AddDate(0, 0, 1) {
		var total int64
		var home any
		h := int64(0)
		if x := m.data.Days[dayKey(d)]; x != nil {
			total = dayTotal(x).sum()
			if x.Home != nil {
				h = x.Home.sum()
				home = h
			}
		}
		used += float64(max(total, h)) // الباقة على البيت كله لو الراوتر بيبعت رقمه
		days = append(days, obj{"d": dayKey(d), "total": total, "home": home})
	}
	before := 0.0
	if p.BeforeCycle == sk {
		before = p.Before
	}
	left := 0
	for d := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, t.Location()); d.Before(end); d = d.AddDate(0, 0, 1) {
		left++
	}
	return obj{"since": m.data.Since, "today": m.rangeOf(dayKey(t)), "week": m.rangeOf(dayKey(t.AddDate(0, 0, -6))), "month": m.rangeOf(sk), "days": days,
		"plan":  obj{"gb": p.GB, "day": p.Day, "before": before, "used": used + before*(1<<30), "start": sk, "end": dayKey(end), "left": left},
		"track": obj{"on": m.data.Track, "active": m.active, "auto": m.auto, "error": m.trackErr, "pac": m.pac(), "open": len(m.live)}, "home": m.homeOK, "computer": m.totalOK, "saveError": m.saveErr}
}

func (m *meter) start(manual bool) {
	m.load()
	l, err := net.Listen("tcp4", m.addr)
	if err == nil {
		m.addr = l.Addr().String()
		m.listening = true
		m.srv = &http.Server{Handler: m, ReadHeaderTimeout: 30 * time.Second}
		go m.srv.Serve(l)
	}
	if m.data.Track {
		if e := m.track(true); e != nil {
			m.trackErr = e.Error()
		}
	}
	if manual {
		return
	}
	go func() {
		for i := 0; ; i++ {
			m.tick(false)
			if i%7 == 6 {
				m.mu.Lock()
				m.flushAll()
				m.save(false)
				m.mu.Unlock()
			}
			time.Sleep(3 * time.Second)
		}
	}()
}
func (m *meter) stop() {
	m.mu.Lock()
	m.flushAll()
	if m.active {
		m.proxyOff(m.pac())
		m.active = false
	}
	m.save(true)
	m.mu.Unlock()
	if m.srv != nil {
		m.srv.Close()
	}
}

/* --- UPnP: بنسأل راوتر البيت بس، وأي رد من جهاز تاني بيتهمل --- */
type wanReader struct {
	ip, url, typ string
	next         time.Time
	ssdp         string
}

var (
	locRe  = regexp.MustCompile(`(?im)^location:\s*(\S+)`)
	svcRe  = regexp.MustCompile(`(?is)<service>.*?</service>`)
	ctlRe  = regexp.MustCompile(`(?i)<controlURL>\s*([^<]+?)\s*<`)
	typRe  = regexp.MustCompile(`(?i)<serviceType>\s*([\w:.-]+)\s*<`)
	cntRe  = regexp.MustCompile(`(?i)<(?:\w+:)?NewTotalBytes(?:Received|Sent)[^>]*>\s*(\d+)\s*<`)
	lanWeb = &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
)

func fetchLAN(rq *http.Request) (string, error) {
	rs, err := lanWeb.Do(rq)
	if err != nil {
		return "", err
	}
	defer rs.Body.Close()
	b, err := io.ReadAll(io.LimitReader(rs.Body, 262144))
	if rs.StatusCode != 200 {
		err = fmt.Errorf("http %d", rs.StatusCode)
	}
	return string(b), err
}
func (w *wanReader) discover(ip, from string) string {
	c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.ParseIP(from)})
	if err != nil {
		return ""
	}
	defer c.Close()
	group := w.ssdp
	if group == "" {
		group = "239.255.255.250:1900"
	}
	ga, _ := net.ResolveUDPAddr("udp4", group)
	ra := &net.UDPAddr{IP: net.ParseIP(ip), Port: ga.Port}
	for _, st := range []string{"urn:schemas-upnp-org:device:InternetGatewayDevice:1", "urn:schemas-upnp-org:device:InternetGatewayDevice:2", "urn:schemas-upnp-org:service:WANCommonInterfaceConfig:1"} {
		q := []byte("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: " + st + "\r\n\r\n")
		c.WriteToUDP(q, ga)
		c.WriteToUDP(q, ra)
	}
	c.SetReadDeadline(time.Now().Add(3500 * time.Millisecond))
	b := make([]byte, 4096)
	for {
		n, a, err := c.ReadFromUDP(b)
		if err != nil {
			return ""
		}
		if m := locRe.FindSubmatch(b[:n]); m != nil && a.IP.String() == ip {
			return string(m[1])
		}
	}
}
func (w *wanReader) ask(action string) (int64, error) {
	x := `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:` + action + ` xmlns:u="` + w.typ + `"/></s:Body></s:Envelope>`
	rq, err := http.NewRequest("POST", w.url, strings.NewReader(x))
	if err != nil {
		return 0, err
	}
	rq.Header.Set("Content-Type", `text/xml; charset="utf-8"`)
	rq.Header.Set("SOAPAction", `"`+w.typ+"#"+action+`"`)
	s, err := fetchLAN(rq)
	if err != nil {
		return 0, err
	}
	m := cntRe.FindStringSubmatch(s)
	if m == nil {
		return 0, errors.New("NO_COUNTER")
	}
	return strconv.ParseInt(m[1], 10, 64)
}
func (w *wanReader) find(ip, from string) bool {
	loc, err := url.Parse(w.discover(ip, from))
	if err != nil || loc.Scheme != "http" || loc.Hostname() != ip {
		return false
	}
	rq, _ := http.NewRequest("GET", loc.String(), nil)
	s, err := fetchLAN(rq)
	if err != nil {
		return false
	}
	for _, v := range svcRe.FindAllString(s, -1) {
		c, t := ctlRe.FindStringSubmatch(v), typRe.FindStringSubmatch(v)
		if c == nil || t == nil || !strings.Contains(strings.ToLower(t[1]), "wancommoninterfaceconfig") {
			continue
		}
		u, err := loc.Parse(c[1])
		if err != nil || u.Scheme != "http" || u.Hostname() != ip {
			return false
		}
		w.ip, w.url, w.typ = ip, u.String(), t[1]
		return true
	}
	return false
}
func (w *wanReader) read(ip, from string) (p pair, ok bool) {
	if w.url != "" && w.ip != ip {
		w.url, w.next = "", time.Time{}
	}
	if w.url == "" {
		if time.Now().Before(w.next) {
			return
		}
		w.next = time.Now().Add(5 * time.Minute)
		if !w.find(ip, from) {
			return
		}
	}
	var e1, e2 error
	p[0], e1 = w.ask("GetTotalBytesReceived")
	p[1], e2 = w.ask("GetTotalBytesSent")
	if e1 != nil || e2 != nil {
		w.url = ""
		return pair{}, false
	}
	return p, p.sum() > 0
}
