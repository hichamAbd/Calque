package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

var (
	k32     = syscall.NewLazyDLL("kernel32.dll")
	u32     = syscall.NewLazyDLL("user32.dll")
	travail uintptr
)

func dossierDonnees() string {
	if d := os.Getenv("CALQUE_DONNEES"); d != "" {
		return d
	}
	return filepath.Join(os.Getenv("LOCALAPPDATA"), "Calque")
}
func discret(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}
func message(s string) {
	t, _ := syscall.UTF16PtrFromString(s)
	n, _ := syscall.UTF16PtrFromString("Calque")
	u32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(n)), 0x30)
}

// L'IA s'arrête avec Calque, même si Calque est fermé de force.
func attacher(c *exec.Cmd) {
	if travail == 0 {
		travail, _, _ = k32.NewProc("CreateJobObjectW").Call(0, 0)
		var info [144]byte // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, 64 bits
		*(*uint32)(unsafe.Pointer(&info[16])) = 0x2000
		k32.NewProc("SetInformationJobObject").Call(travail, 9, uintptr(unsafe.Pointer(&info[0])), 144)
	}
	if h, err := syscall.OpenProcess(0x0101, false, uint32(c.Process.Pid)); err == nil {
		k32.NewProc("AssignProcessToJobObject").Call(travail, uintptr(h))
		syscall.CloseHandle(h)
	}
}
func memoire() (total, libre int64) {
	var m struct {
		n, charge uint32
		v         [7]uint64
	}
	m.n = uint32(unsafe.Sizeof(m))
	k32.NewProc("GlobalMemoryStatusEx").Call(uintptr(unsafe.Pointer(&m)))
	return int64(m.v[0]), int64(m.v[1])
}
func disqueLibre(d string) int64 {
	p, _ := syscall.UTF16PtrFromString(d)
	var l uint64
	k32.NewProc("GetDiskFreeSpaceExW").Call(uintptr(unsafe.Pointer(p)), uintptr(unsafe.Pointer(&l)), 0, 0)
	return int64(l)
}

// Edge ou Chrome, dans une fenêtre à part : ni onglets, ni historique, ni extensions.
// Le faux proxy l'empêche de joindre autre chose que Calque.
func ouvrirFenetre(u, dir string) error {
	pf, px, la := os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)"), os.Getenv("LOCALAPPDATA")
	for _, s := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
		for _, b := range []string{px, pf, la} {
			p := filepath.Join(b, s)
			if b == "" || !existe(p) {
				continue
			}
			c := exec.Command(p, "--app="+u, "--user-data-dir="+filepath.Join(dir, "fenetre"), "--window-size=1240,860",
				"--proxy-server=http://127.0.0.1:9", "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-extensions",
				"--disable-background-networking", "--disable-component-update", "--disable-default-apps", "--disable-background-mode",
				"--disable-features=Translate,msEdgeSidebarV2,msHubApps,msEdgeTranslate,OptimizationHints,MediaRouter")
			if err := c.Start(); err == nil {
				return nil
			}
		}
	}
	return errors.New("aucun navigateur")
}
