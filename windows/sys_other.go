//go:build !windows

package main

import (
	"encoding/hex"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
)

const systemProxyAuto = false
const canAutostart = false

func uptimeMS() float64 {
	b, _ := os.ReadFile("/proc/uptime")
	f, _ := strconv.ParseFloat(strings.Fields(string(b) + " 0")[0], 64)
	return f * 1000
}
func readCounter(n *nic) (p pair, ok bool) {
	for i, k := range []string{"rx", "tx"} {
		b, err := os.ReadFile("/sys/class/net/" + n.Name + "/statistics/" + k + "_bytes")
		if err != nil {
			return p, false
		}
		p[i], _ = strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64)
	}
	return p, true
}
func findNIC() (*nic, string) {
	b, _ := os.ReadFile("/proc/net/route")
	for _, l := range strings.Split(string(b), "\n") {
		f := strings.Fields(l)
		if len(f) < 3 || f[1] != "00000000" {
			continue
		}
		g, _ := hex.DecodeString(f[2])
		i, err := net.InterfaceByName(f[0])
		if err != nil || len(g) != 4 {
			continue
		}
		as, _ := i.Addrs()
		for _, a := range as {
			if ip, _, _ := net.ParseCIDR(a.String()); ip.To4() != nil {
				return &nic{i.HardwareAddr.String(), ip.String(), i.Index, i.Name}, net.IPv4(g[3], g[2], g[1], g[0]).String()
			}
		}
	}
	return nil, ""
}
func systemProxyOn(string) error  { return nil }
func systemProxyOff(string) error { return nil }
func autostartOn() bool           { return false }
func setAutostart(bool) error     { return nil }
func appOfPort(int) string        { return "test" }
func watchShutdown(func())        {}
func alert(s string)              { fmt.Fprintln(os.Stderr, s) }
func openBrowser(u string)        { exec.Command("xdg-open", u).Start() }
func dataDir() string             { h, _ := os.UserHomeDir(); return filepath.Join(h, ".addad") }
