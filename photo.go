package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

func cheminTesseract(extras string) string {
	p := filepath.Join(extras, "tesseract", "tesseract"+exe())
	if _, e := os.Stat(p); e == nil {
		return p
	}
	if runtime.GOOS != "windows" {
		p, _ = exec.LookPath("tesseract")
		return p
	}
	return ""
}

// La photo passe directement en mémoire : elle n'est jamais écrite sur le disque.
func lirePhoto(ctx context.Context, extras, psm string, image io.Reader) (string, error) {
	if psm != "3" && psm != "6" && psm != "11" {
		psm = "4"
	}
	t := cheminTesseract(extras)
	if t == "" {
		return "", errors.New("La lecture des photos n’est pas installée. Réinstallez Calque.")
	}
	ctx, fin := context.WithTimeout(ctx, 4*time.Minute)
	defer fin()
	arg := []string{"stdin", "stdout", "-l", "fra", "--psm", psm, "tsv"}
	if d := filepath.Join(extras, "tesseract", "tessdata"); existe(d) {
		arg = append([]string{"--tessdata-dir", d}, arg...)
	}
	c := exec.CommandContext(ctx, t, arg...)
	discret(c)
	var out, err2 bytes.Buffer
	c.Stdin, c.Stdout, c.Stderr = image, &out, &err2
	if err := c.Run(); err != nil {
		return "", errors.New("Cette image n’a pas pu être lue.")
	}
	return out.String(), nil
}
func existe(p string) bool { _, e := os.Stat(p); return e == nil }
func exe() string {
	if runtime.GOOS == "windows" {
		return ".exe"
	}
	return ""
}
