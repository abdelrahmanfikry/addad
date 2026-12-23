package main

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func tm(t *testing.T) *meter {
	m := newMeter(filepath.Join(t.TempDir(), "x", "usage.json"), "127.0.0.1:0")
	m.nic = func() (*nic, string) { return &nic{Mac: "aa", IP: "127.0.0.1"}, "" }
	m.counter = func(*nic) (pair, bool) { return pair{}, false }
	m.proxyOn, m.proxyOff = func(string) error { return nil }, func(string) error { return nil }
	m.allowLocal = true
	return m
}
func ask(t *testing.T, addr, target string) (net.Conn, string) {
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	io.WriteString(c, "CONNECT "+target+" HTTP/1.1\r\nHost: "+target+"\r\n\r\n")
	b := make([]byte, 0, 200)
	one := make([]byte, 1)
	for !bytes.HasSuffix(b, []byte("\r\n\r\n")) {
		if _, e := c.Read(one); e != nil {
			break
		}
		b = append(b, one[0])
	}
	return c, string(b)
}
func TestExactBytes(t *testing.T) {
	down, up := make([]byte, 7654321), make([]byte, 1234567)
	rand.Read(down)
	rand.Read(up)
	l, _ := net.Listen("tcp", "127.0.0.1:0")
	go func() {
		for {
			c, e := l.Accept()
			if e != nil {
				return
			}
			go func() { io.Copy(io.Discard, c); c.Write(down); c.Close() }()
		}
	}()
	m := tm(t)
	m.start(true)
	for i := 0; i < 5; i++ {
		c, h := ask(t, m.addr, l.Addr().String())
		if !strings.Contains(h, "200") {
			t.Fatal(h)
		}
		c.Write(up)
		c.(*net.TCPConn).CloseWrite()
		got, _ := io.ReadAll(c)
		if !bytes.Equal(got, down) {
			t.Fatal("bytes differ")
		}
	}
	time.Sleep(100 * time.Millisecond)
	m.report()
	m.mu.Lock()
	d := m.data.Days[dayKey(time.Now())]
	m.mu.Unlock()
	if d.Sites["127.0.0.1"] != (pair{5 * 7654321, 5 * 1234567}) || d.Apps["test"] != d.Sites["127.0.0.1"] {
		t.Fatal(d)
	}
	m.stop()
}
func TestBlocksLocal(t *testing.T) {
	m := tm(t)
	m.allowLocal = false
	m.start(true)
	for _, x := range []string{"127.0.0.1:80", "192.168.1.1:443", "[::1]:80", "[::ffff:192.168.1.1]:80", "localhost:80", "[::ffff:c0a8:101]:80"} {
		if _, h := ask(t, m.addr, x); strings.Contains(h, " 200 ") {
			t.Fatal(x, h)
		}
	}
	for x, want := range map[string]bool{"8.8.8.8": false, "2606:4700::1111": false, "172.32.0.1": false, "172.31.0.1": true, "fe80::1%eth0": true} {
		if isLocal(netip.MustParseAddr(x)) != want {
			t.Fatal(x)
		}
	}
	m.stop()
}
func TestHTTP(t *testing.T) {
	l, _ := net.Listen("tcp", "127.0.0.1:0")
	go http.Serve(l, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		io.WriteString(w, r.URL.String()+string(b)+r.Header.Get("Proxy-Connection"))
	}))
	m := tm(t)
	m.start(true)
	c, _ := net.Dial("tcp", m.addr)
	io.WriteString(c, "POST http://"+l.Addr().String()+"/a?b=1 HTTP/1.1\r\nHost: x\r\nProxy-Connection: k\r\nContent-Length: 2\r\nConnection: close\r\n\r\nhi")
	b, _ := io.ReadAll(c)
	if !strings.HasSuffix(string(b), "/a?b=1hi") && !strings.Contains(string(b), "/a?b=1hi") {
		t.Fatal(string(b))
	}
	m.stop()
}
func TestSites(t *testing.T) {
	for a, b := range map[string]string{"rr3---sn-abc.googlevideo.com": "youtube.com", "scontent.fcai1-2.fna.fbcdn.net": "facebook.com", "instagram.fcai1-2.fna.fbcdn.net": "instagram.com", "www.bbc.co.uk": "bbc.co.uk", "my.te.eg": "te.eg", "notfbcdn.net": "notfbcdn.net", "a.github.io": "a.github.io", "1.1.1.1": "1.1.1.1", "youtubei.googleapis.com": "youtube.com"} {
		if siteOf(a) != b {
			t.Fatal(a, siteOf(a))
		}
	}
}
func TestCycle(t *testing.T) {
	f := func(y, mo, d, day int) string {
		a, b := cycleOf(time.Date(y, time.Month(mo), d, 12, 0, 0, 0, time.Local), day)
		return dayKey(a) + " " + dayKey(b)
	}
	for _, x := range [][2]string{{f(2026, 12, 23, 1), "2026-12-01 2027-01-01"}, {f(2026, 12, 23, 25), "2026-11-25 2026-12-25"}, {f(2027, 2, 28, 31), "2027-02-28 2027-03-31"}, {f(2027, 3, 30, 31), "2027-02-28 2027-03-31"}, {f(2028, 2, 29, 30), "2028-02-29 2028-03-30"}} {
		if x[0] != x[1] {
			t.Fatal(x)
		}
	}
	for i := 0; i < 800; i++ {
		for _, d := range []int{1, 15, 29, 30, 31} {
			n := time.Date(2026, 1, 1+i, 13, 0, 0, 0, time.Local)
			a, b := cycleOf(n, d)
			c, _ := cycleOf(b, d)
			if a.After(n) || !n.Before(b) || !c.Equal(b) {
				t.Fatal(n, d)
			}
		}
	}
	if wanDelta(100, 350, 15) != 250 || wanDelta(1<<32-100, 50, 15) != 150 || wanDelta(1e9, 5000, 15) != 5000 {
		t.Fatal("wan")
	}
}
func TestTotals(t *testing.T) {
	now := time.Date(2026, 12, 23, 23, 59, 0, 0, time.Local)
	n := pair{1000, 100}
	set := func(m *meter) *meter {
		m.now = func() time.Time { return now }
		m.counter = func(*nic) (pair, bool) { return n, true }
		return m
	}
	m := set(tm(t))
	total := func(k string) int64 { return m.report()[k].(obj)["total"].(int64) }
	want := func(k string, v int64) {
		t.Helper()
		if total(k) != v {
			t.Fatal(k, total(k), v)
		}
	}
	m.start(true)
	m.tick(true)
	want("today", 0)
	n = pair{6000, 300}
	m.tick(true)
	want("today", 5200)
	n = pair{40, 10}
	m.tick(true)
	want("today", 5250)
	m.stop()
	n = pair{140, 10}
	m2 := set(tm(t))
	m2.file = m.file
	m = m2
	m.start(true)
	m.tick(true)
	want("today", 5350)
	now = now.Add(2 * time.Minute)
	n = pair{240, 10}
	m.tick(true)
	want("today", 100)
	want("month", 5450)
	if e := m.setPlan(140, 1, 2); e != nil || m.report()["plan"].(obj)["used"].(float64) != 5450+2*(1<<30) || m.report()["plan"].(obj)["left"].(int) != 8 {
		t.Fatal(e, m.report()["plan"])
	}
	now = time.Date(2027, 1, 2, 1, 0, 0, 0, time.Local)
	if m.report()["plan"].(obj)["used"].(float64) != 0 || m.setPlan(1, 32, 0) == nil {
		t.Fatal("plan")
	}
	now = time.Date(2027, 6, 1, 1, 0, 0, 0, time.Local)
	m.save(true)
	want("week", 0)
	if len(m.data.Days["2026-12-23"].Sites) != 0 || m.data.Days["2026-12-23"].Total.sum() != 5350 {
		t.Fatal("prune")
	}
	m.stop()
}
func TestDamagedFile(t *testing.T) {
	m := tm(t)
	os.MkdirAll(filepath.Dir(m.file), 0o755)
	os.WriteFile(m.file, []byte("{bad"), 0o644)
	m.load()
	if g, _ := filepath.Glob(m.file + ".damaged*"); len(g) != 1 {
		t.Fatal(g)
	}
	if _, e := json.Marshal(m.report()); e != nil {
		t.Fatal(e)
	}
}
