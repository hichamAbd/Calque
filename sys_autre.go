//go:build !windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
)

func dossierDonnees() string {
	if d := os.Getenv("CALQUE_DONNEES"); d != "" {
		return d
	}
	h, _ := os.UserHomeDir()
	return filepath.Join(h, ".calque")
}
func discret(*exec.Cmd)               {}
func attacher(*exec.Cmd)              {}
func message(s string)                { println(s) }
func memoire() (int64, int64)         { return 8 << 30, 5 << 30 }
func disqueLibre(string) int64        { return 0 }
func ouvrirFenetre(u, _ string) error { println(u); return nil }
