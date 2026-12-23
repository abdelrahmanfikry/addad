package main

import (
	"encoding/binary"
	"errors"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var (
	iphlp   = syscall.NewLazyDLL("iphlpapi.dll")
	entry2  = iphlp.NewProc("GetIfEntry2")
	route   = iphlp.NewProc("GetBestRoute")
	k32     = syscall.NewLazyDLL("kernel32.dll")
	ticks   = k32.NewProc("GetTickCount64")
	adv     = syscall.NewLazyDLL("advapi32.dll")
	regSet  = adv.NewProc("RegSetValueExW")
	regDel  = adv.NewProc("RegDeleteValueW")
	inet    = syscall.NewLazyDLL("wininet.dll")
	inetSet = inet.NewProc("InternetSetOptionW")
	u32     = syscall.NewLazyDLL("user32.dll")
	shell   = syscall.NewLazyDLL("shell32.dll")
)

const (
	inetKey      = `Software\Microsoft\Windows\CurrentVersion\Internet Settings`
	runKey       = `Software\Microsoft\Windows\CurrentVersion\Run`
	onceKey      = `Software\Microsoft\Windows\CurrentVersion\RunOnce`
	canAutostart = true
)
const systemProxyAuto = true

func uptimeMS() float64 { r, _, _ := ticks.Call(); return float64(r) }

// MIB_IF_ROW2: الحجم 1352، والعدّادات 64 بت
func ifRow(index int) (b [1352]byte, ok bool) {
	binary.LittleEndian.PutUint32(b[8:], uint32(index))
	r, _, _ := entry2.Call(uintptr(unsafe.Pointer(&b[0])))
	return b, r == 0
}
func readCounter(n *nic) (p pair, ok bool) {
	b, ok := ifRow(n.Index)
	return pair{int64(binary.LittleEndian.Uint64(b[1208:])), int64(binary.LittleEndian.Uint64(b[1280:]))}, ok
}

// الكارت الحقيقي اللي عليه النت. لو VPN شغّال بناخد الكارت اللي تحته
func findNIC() (*nic, string) {
	var row [56]byte
	if r, _, _ := route.Call(uintptr(binary.LittleEndian.Uint32([]byte{8, 8, 8, 8})), 0, uintptr(unsafe.Pointer(&row[0]))); r == 0 {
		idx := int(binary.LittleEndian.Uint32(row[16:]))
		if b, ok := ifRow(idx); ok {
			if l := binary.LittleEndian.Uint32(b[1056:]); l >= 6 && l <= 32 {
				n := &nic{Mac: net.HardwareAddr(append([]byte{}, b[1060:1060+l]...)).String(), Index: idx}
				if c, err := net.Dial("udp4", "8.8.8.8:53"); err == nil { // مابيبعتش حاجة، بيعرف عنوان الجهاز بس
					n.IP = c.LocalAddr().(*net.UDPAddr).IP.String()
					c.Close()
				}
				gw := net.IP(row[12:16])
				if !gw.IsPrivate() {
					return n, ""
				}
				return n, gw.String()
			}
		}
	}
	list, _ := net.Interfaces()
	var spare *nic
	for _, i := range list {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 || len(i.HardwareAddr) == 0 {
			continue
		}
		as, _ := i.Addrs()
		for _, a := range as {
			ip, _, _ := net.ParseCIDR(a.String())
			if ip = ip.To4(); ip == nil || !ip.IsPrivate() {
				continue
			}
			n := &nic{i.HardwareAddr.String(), ip.String(), i.Index, i.Name}
			l := strings.ToLower(i.Name)
			if spare == nil && !strings.Contains(l, "vethernet") && !strings.Contains(l, "vmware") && !strings.Contains(l, "virtualbox") && !strings.Contains(l, "tailscale") && !strings.Contains(l, "zerotier") {
				spare = n
			}
		}
	}
	return spare, ""
}

func open(key string, access uint32) (h syscall.Handle, err error) {
	k, _ := syscall.UTF16PtrFromString(key)
	err = syscall.RegOpenKeyEx(syscall.HKEY_CURRENT_USER, k, 0, access, &h)
	return
}
func regGet(key, name string) (string, uint32) {
	h, err := open(key, syscall.KEY_READ)
	if err != nil {
		return "", 0
	}
	defer syscall.RegCloseKey(h)
	n, _ := syscall.UTF16PtrFromString(name)
	var typ uint32
	b := make([]byte, 4096)
	l := uint32(len(b))
	if syscall.RegQueryValueEx(h, n, nil, &typ, &b[0], &l) != nil {
		return "", 0
	}
	if typ == syscall.REG_DWORD && l >= 4 {
		return "", binary.LittleEndian.Uint32(b)
	}
	u := make([]uint16, l/2)
	for i := range u {
		u[i] = binary.LittleEndian.Uint16(b[i*2:])
	}
	return syscall.UTF16ToString(u), 0
}
func regPut(key, name, v string) error {
	kp, _ := syscall.UTF16PtrFromString(key)
	var h syscall.Handle
	create := adv.NewProc("RegCreateKeyExW")
	if r, _, _ := create.Call(uintptr(syscall.HKEY_CURRENT_USER), uintptr(unsafe.Pointer(kp)), 0, 0, 0, syscall.KEY_WRITE, 0, uintptr(unsafe.Pointer(&h)), 0); r != 0 {
		return errors.New("PROXY_SET_FAILED")
	}
	defer syscall.RegCloseKey(h)
	n, _ := syscall.UTF16PtrFromString(name)
	u, _ := syscall.UTF16FromString(v)
	if r, _, _ := regSet.Call(uintptr(h), uintptr(unsafe.Pointer(n)), 0, syscall.REG_SZ, uintptr(unsafe.Pointer(&u[0])), uintptr(len(u)*2)); r != 0 {
		return errors.New("PROXY_SET_FAILED")
	}
	return nil
}
func regRemove(key, name string) error {
	h, err := open(key, syscall.KEY_WRITE)
	if err != nil {
		return nil
	}
	defer syscall.RegCloseKey(h)
	n, _ := syscall.UTF16PtrFromString(name)
	if r, _, _ := regDel.Call(uintptr(h), uintptr(unsafe.Pointer(n))); r != 0 && r != uintptr(syscall.ERROR_FILE_NOT_FOUND) {
		return errors.New("PROXY_SET_FAILED")
	}
	return nil
}
func exeCommand(arg string) string { p, _ := os.Executable(); return `"` + p + `" ` + arg }

// بنقول للمتصفحات إن الإعداد اتغيّر، من غير ما تتقفل
func refreshProxy() { inetSet.Call(0, 39, 0, 0); inetSet.Call(0, 37, 0, 0) }

func systemProxyOn(pac string) error {
	cur, _ := regGet(inetKey, "AutoConfigURL")
	if _, on := regGet(inetKey, "ProxyEnable"); on != 0 || (cur != "" && !strings.HasPrefix(cur, pac)) {
		return errors.New("PROXY_EXISTS")
	}
	// لو الجهاز اتقفل فجأة، أول دخول بعده بيرجّع الإعداد لوحده
	regPut(onceKey, "AddadRestore", exeCommand("--restore"))
	if err := regPut(inetKey, "AutoConfigURL", pac+"?"+time.Now().Format("150405")); err != nil {
		return err
	}
	refreshProxy()
	return nil
}
func systemProxyOff(pac string) error {
	regRemove(onceKey, "AddadRestore")
	if cur, _ := regGet(inetKey, "AutoConfigURL"); cur == "" || !strings.HasPrefix(cur, pac) {
		return nil
	}
	err := regRemove(inetKey, "AutoConfigURL")
	refreshProxy()
	return err
}
func autostartOn() bool { v, _ := regGet(runKey, "Addad"); return v == exeCommand("--quiet") }
func setAutostart(on bool) error {
	if on {
		return regPut(runKey, "Addad", exeCommand("--quiet"))
	}
	return regRemove(runKey, "Addad")
}
func dataDir() string {
	if d := os.Getenv("APPDATA"); d != "" {
		return filepath.Join(d, "Addad")
	}
	h, _ := os.UserHomeDir()
	return filepath.Join(h, ".addad")
}
func openBrowser(u string) {
	o, _ := syscall.UTF16PtrFromString("open")
	p, _ := syscall.UTF16PtrFromString(u)
	shell.NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(o)), uintptr(unsafe.Pointer(p)), 0, 0, 1)
}
func alert(s string) {
	t, _ := syscall.UTF16PtrFromString(s)
	c, _ := syscall.UTF16PtrFromString("Addad")
	u32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), 0x30)
}

type wndClass struct {
	Size, Style                        uint32
	Proc                               uintptr
	ClsExtra, WndExtra                 int32
	Instance, Icon, Cursor, Background uintptr
	Menu, Name                         *uint16
	IconSm                             uintptr
}

// نافذة مخفية عشان ويندوز يبلّغنا قبل ما الجهاز يقفل، فنحفظ ونرجّع البروكسي
func watchShutdown(quit func()) {
	go func() {
		runtime.LockOSThread()
		def := u32.NewProc("DefWindowProcW")
		name, _ := syscall.UTF16PtrFromString("AddadHidden")
		wc := wndClass{Name: name, Proc: syscall.NewCallback(func(h, msg, w, l uintptr) uintptr {
			if msg == 0x0016 && w != 0 { // WM_ENDSESSION
				quit()
				return 0
			}
			r, _, _ := def.Call(h, msg, w, l)
			return r
		})}
		wc.Size = uint32(unsafe.Sizeof(wc))
		u32.NewProc("RegisterClassExW").Call(uintptr(unsafe.Pointer(&wc)))
		u32.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(name)), 0, 0, 0, 0, 0, 0, 0, 0, 0)
		var msg [64]byte
		get, disp := u32.NewProc("GetMessageW"), u32.NewProc("DispatchMessageW")
		for {
			if r, _, _ := get.Call(uintptr(unsafe.Pointer(&msg[0])), 0, 0, 0); int32(r) <= 0 {
				return
			}
			disp.Call(uintptr(unsafe.Pointer(&msg[0])))
		}
	}()
}

var (
	tcpTable = iphlp.NewProc("GetExtendedTcpTable")
	imgName  = k32.NewProc("QueryFullProcessImageNameW")
	appNames = map[string]string{"brave": "Brave", "chrome": "Chrome", "msedge": "Edge", "msedgewebview2": "Edge WebView", "firefox": "Firefox", "opera": "Opera", "discord": "Discord", "spotify": "Spotify", "whatsapp": "WhatsApp", "telegram": "Telegram", "steam": "Steam", "steamwebhelper": "Steam", "claude": "Claude", "code": "VS Code", "ms-teams": "Teams", "onedrive": "OneDrive", "svchost": "Windows", "pycharm64": "PyCharm", "docker desktop": "Docker"}
)

// رقم المنفذ ← البرنامج صاحبه. متاح لليوزر العادي من غير صلاحية أدمن
func appOfPort(port int) string {
	size := uint32(64 << 10)
	for try := 0; try < 4; try++ {
		b := make([]byte, size)
		r, _, _ := tcpTable.Call(uintptr(unsafe.Pointer(&b[0])), uintptr(unsafe.Pointer(&size)), 0, syscall.AF_INET, 4, 0)
		if r == 122 { // الجدول كبر
			size += 16 << 10
			continue
		}
		if r != 0 {
			break
		}
		n := int(binary.LittleEndian.Uint32(b))
		for i := 0; i < n && 4+(i+1)*24 <= len(b); i++ {
			e := b[4+i*24:]
			if int(binary.BigEndian.Uint16(e[8:])) == port {
				if pid := binary.LittleEndian.Uint32(e[20:]); pid != uint32(os.Getpid()) {
					return appOfPID(pid)
				}
			}
		}
		break
	}
	return "?"
}
func appOfPID(pid uint32) string {
	h, err := syscall.OpenProcess(0x1000, false, pid)
	if err != nil {
		return "?"
	}
	defer syscall.CloseHandle(h)
	var u [1024]uint16
	n := uint32(len(u))
	if r, _, _ := imgName.Call(uintptr(h), 0, uintptr(unsafe.Pointer(&u[0])), uintptr(unsafe.Pointer(&n))); r == 0 {
		return "?"
	}
	p := syscall.UTF16ToString(u[:n])
	s := strings.TrimSuffix(strings.TrimSuffix(p[strings.LastIndexByte(p, '\\')+1:], ".exe"), ".EXE")
	if f := appNames[strings.ToLower(s)]; f != "" {
		return f
	}
	return s
}
