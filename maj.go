package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const depot = "https://github.com/hichamAbd/Calque/releases/"

type Maj struct {
	Version            int
	Notes, URL, Sha256 string
}

var errReseau = errors.New("Pas de connexion pour le moment. Réessayez plus tard.")

func verifierMaj(ctx context.Context) (*Maj, error) {
	ctx, f := context.WithTimeout(ctx, 20*time.Second)
	defer f()
	r, _ := http.NewRequestWithContext(ctx, "GET", depot+"latest/download/version.json", nil)
	rep, err := http.DefaultClient.Do(r)
	if err != nil {
		return nil, errReseau
	}
	defer rep.Body.Close()
	var m Maj
	if rep.StatusCode != 200 || json.NewDecoder(io.LimitReader(rep.Body, 1<<20)).Decode(&m) != nil {
		return nil, errReseau
	}
	return &m, nil
}
func installerMaj(ctx context.Context) error {
	m, err := verifierMaj(ctx)
	if err != nil {
		return err
	}
	if m.Version <= Version || !strings.HasPrefix(m.URL, depot) {
		return errors.New("Vous avez déjà la dernière version.")
	}
	r, _ := http.NewRequestWithContext(ctx, "GET", m.URL, nil)
	rep, err := http.DefaultClient.Do(r)
	if err != nil || rep.StatusCode != 200 {
		return errReseau
	}
	defer rep.Body.Close()
	d, err := os.MkdirTemp("", "calque")
	if err != nil {
		return err
	}
	p := filepath.Join(d, "Calque-Setup.exe")
	h, err := os.Create(p)
	if err != nil {
		return err
	}
	s := sha256.New()
	_, err = io.Copy(io.MultiWriter(h, s), rep.Body)
	h.Close()
	if err != nil {
		return errReseau
	}
	if hex.EncodeToString(s.Sum(nil)) != m.Sha256 {
		os.Remove(p)
		return errors.New("Le fichier reçu ne correspond pas. Rien n’a été installé.")
	}
	return exec.Command(p, "/SILENT").Start()
}
