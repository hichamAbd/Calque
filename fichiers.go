package main

import (
	"os"
	"runtime"
)

func existe(p string) bool { _, e := os.Stat(p); return e == nil }
func exe() string {
	if runtime.GOOS == "windows" {
		return ".exe"
	}
	return ""
}
