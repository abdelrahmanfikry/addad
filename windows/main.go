package main

// عدّاد: برنامج ملف واحد. بيفتح الموقع على 127.0.0.1 بس، ومابيبعتش أي حاجة برّه الجهاز.

import (
	"crypto/rand"
	"crypto/subtle"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"html"
	"io"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
)

const version = "1.1.0"

//go:embed index.html
var page string

type app struct {
	m     *meter
	port  string
	token string
	quit  func()
}

func (a *app) hosts() [2]string { return [2]string{"127.0.0.1:" + a.port, "localhost:" + a.port} }
func (a *app) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	hs := a.hosts()
	H := w.Header()
	H.Set("Cache-Control", "no-store")
	H.Set("X-Content-Type-Options", "nosniff")
	if r.Host != hs[0] && r.Host != hs[1] {
		http.Error(w, "forbidden host", 403)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/api/") {
		a.api(w, r, hs)
		return
	}
	if r.URL.Path == "/ping" {
		io.WriteString(w, "addad")
		return
	}
	if r.Method != "GET" || (r.URL.Path != "/" && r.URL.Path != "/index.html") {
		http.Error(w, "not found", 404)
		return
	}
	cfg, _ := json.Marshal(obj{"token": a.token, "version": version, "native": true})
	H.Set("Content-Type", "text/html; charset=utf-8")
	H.Set("Content-Security-Policy", "frame-ancestors 'none'")
	H.Set("X-Frame-Options", "DENY")
	H.Set("Referrer-Policy", "no-referrer")
	io.WriteString(w, strings.Replace(page, "<head>", "<head>\n<meta name=\"addad\" content=\""+html.EscapeString(string(cfg))+"\">", 1))
}
func (a *app) api(w http.ResponseWriter, r *http.Request, hs [2]string) {
	send := func(code int, v any) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(code)
		json.NewEncoder(w).Encode(v)
	}
	o, site := r.Header.Get("Origin"), r.Header.Get("Sec-Fetch-Site")
	if (o != "" && o != "http://"+hs[0] && o != "http://"+hs[1]) || (site != "" && site != "same-origin") || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Addad-Token")), []byte(a.token)) != 1 {
		send(403, obj{"error": "FORBIDDEN"})
		return
	}
	var b struct {
		On     bool `json:"on"`
		GB     any  `json:"gb"`
		Day    any  `json:"day"`
		Before any  `json:"before"`
	}
	if r.Method == "POST" {
		if json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&b) != nil {
			send(400, obj{"error": "BAD_JSON"})
			return
		}
	}
	var err error
	switch r.Method + " " + r.URL.Path {
	case "GET /api/usage":
	case "POST /api/usage/track":
		err = a.m.track(b.On)
	case "POST /api/usage/plan":
		err = a.m.setPlan(number(b.GB), number(b.Day), number(b.Before))
	case "POST /api/usage/clear":
		err = a.m.clear()
	case "POST /api/usage/autostart":
		err = setAutostart(b.On)
	case "POST /api/usage/windows":
		openBrowser("ms-settings:datausage")
	case "POST /api/usage/quit":
		send(200, obj{})
		go func() { time.Sleep(300 * time.Millisecond); a.quit() }()
		return
	default:
		send(404, obj{"error": "NOT_FOUND"})
		return
	}
	if err != nil {
		code := 502
		if err.Error() == "BAD_PLAN" {
			code = 400
		}
		send(code, obj{"error": err.Error()})
		return
	}
	rep := a.m.report()
	rep["app"] = obj{"autostart": autostartOn(), "canAutostart": canAutostart}
	send(200, rep)
}
func number(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case string:
		var f float64
		if json.Unmarshal([]byte(x), &f) == nil {
			return f
		}
	}
	return -1
}
func env(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
func running(port string) bool {
	c := &http.Client{Timeout: 2 * time.Second, Transport: &http.Transport{Proxy: nil}}
	r, err := c.Get("http://127.0.0.1:" + port + "/ping")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(r.Body, 10))
	return string(b) == "addad"
}

func main() {
	port, mport := env("APP_PORT", "7878"), env("METER_PORT", "7899")
	link := "http://127.0.0.1:" + port
	arg := ""
	if len(os.Args) > 1 {
		arg = os.Args[1]
	}
	if arg == "--restore" { // بيتنده بعد إعادة تشغيل الجهاز لو البرنامج ماتقفلش صح
		if !running(port) {
			systemProxyOff("http://127.0.0.1:" + mport + "/proxy.pac")
		}
		return
	}
	show := func() {
		if arg != "--quiet" && os.Getenv("NO_OPEN") == "" {
			openBrowser(link)
		}
	}
	l, err := net.Listen("tcp4", "127.0.0.1:"+port)
	if err != nil {
		if running(port) {
			show()
			return
		}
		alert("المنفذ " + port + " مشغول ببرنامج تاني، فالعدّاد مش قادر يشتغل.\n\nPort " + port + " is used by another program.")
		os.Exit(1)
	}
	t := make([]byte, 24)
	rand.Read(t)
	m := newMeter(filepath.Join(dataDir(), "usage.json"), "127.0.0.1:"+mport)
	var once sync.Once
	a := &app{m: m, port: port, token: hex.EncodeToString(t)}
	a.quit = func() { once.Do(func() { l.Close(); m.stop(); os.Exit(0) }) }
	m.start(false)
	watchShutdown(a.quit)
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	go func() { <-sig; a.quit() }()
	go func() { time.Sleep(200 * time.Millisecond); show() }()
	(&http.Server{Handler: a, ReadHeaderTimeout: 10 * time.Second}).Serve(l)
	select {}
}
