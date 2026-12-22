package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
)

const tours = 600000

// Le coffre : un seul fichier, chiffré en AES-256-GCM avec une clé tirée du mot de passe.
type Coffre struct {
	mu    sync.Mutex
	f     string
	cle   []byte
	sel   []byte
	clair []byte
}
type fichier struct {
	V, Tours            int
	Sel, Nonce, Donnees []byte
}

var errMdp = errors.New("Ce n’est pas le bon mot de passe.")
var errFerme = errors.New("Calque est verrouillé.")

func NouveauCoffre(dir string) *Coffre { return &Coffre{f: filepath.Join(dir, "calque.coffre")} }
func (c *Coffre) Existe() bool         { _, e := os.Stat(c.f); return e == nil }
func (c *Coffre) Ouvert() bool         { c.mu.Lock(); defer c.mu.Unlock(); return c.cle != nil }

func derive(mdp string, sel []byte, n int) []byte {
	k, _ := pbkdf2.Key(sha256.New, mdp, sel, n, 32)
	return k
}
func gcm(k []byte) cipher.AEAD { b, _ := aes.NewCipher(k); g, _ := cipher.NewGCM(b); return g }

func (c *Coffre) ecrire(clair, cle, sel []byte) error {
	n := make([]byte, 12)
	rand.Read(n)
	b, _ := json.Marshal(fichier{1, tours, sel, n, gcm(cle).Seal(nil, n, clair, []byte("calque-1"))})
	t := c.f + ".tmp"
	h, err := os.OpenFile(t, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	if _, err = h.Write(b); err == nil {
		err = h.Sync()
	}
	if e := h.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(t, c.f) // remplace d'un coup : jamais de fichier à moitié écrit
}
func (c *Coffre) Creer(mdp string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.Existe() {
		return errors.New("Un mot de passe existe déjà.")
	}
	sel := make([]byte, 16)
	rand.Read(sel)
	k, d := derive(mdp, sel, tours), []byte("{}")
	if err := c.ecrire(d, k, sel); err != nil {
		return err
	}
	c.cle, c.sel, c.clair = k, sel, d
	return nil
}
func (c *Coffre) dechiffrer(mdp string) (k, sel, clair []byte, err error) {
	b, err := os.ReadFile(c.f)
	if err != nil {
		return nil, nil, nil, errors.New("Le fichier des données est introuvable.")
	}
	var f fichier
	if json.Unmarshal(b, &f) != nil || f.Tours < 1 || f.Tours > 5000000 || len(f.Nonce) != 12 {
		return nil, nil, nil, errors.New("Le fichier des données est abîmé.")
	}
	k = derive(mdp, f.Sel, f.Tours)
	clair, err = gcm(k).Open(nil, f.Nonce, f.Donnees, []byte("calque-1"))
	if err != nil {
		return nil, nil, nil, errMdp
	}
	if f.Tours != tours {
		k = derive(mdp, f.Sel, tours)
	}
	return k, f.Sel, clair, nil
}
func (c *Coffre) Ouvrir(mdp string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	k, s, d, err := c.dechiffrer(mdp)
	if err != nil {
		return err
	}
	c.cle, c.sel, c.clair = k, s, d
	return nil
}
func (c *Coffre) Changer(ancien, mdp string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	_, _, d, err := c.dechiffrer(ancien)
	if err != nil {
		return err
	}
	sel := make([]byte, 16)
	rand.Read(sel)
	k := derive(mdp, sel, tours)
	if err := c.ecrire(d, k, sel); err != nil {
		return err
	}
	c.cle, c.sel, c.clair = k, sel, d
	return nil
}
func (c *Coffre) Fermer() {
	c.mu.Lock()
	defer c.mu.Unlock()
	clear(c.cle)
	clear(c.clair)
	c.cle, c.clair = nil, nil
}
func (c *Coffre) Lire() ([]byte, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.cle == nil {
		return nil, errFerme
	}
	return append([]byte{}, c.clair...), nil
}
func (c *Coffre) Ecrire(d []byte) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.cle == nil {
		return errFerme
	}
	if err := c.ecrire(d, c.cle, c.sel); err != nil {
		return err
	}
	c.clair = d
	return nil
}
func (c *Coffre) Effacer() error {
	c.Fermer()
	os.Remove(c.f + ".tmp")
	err := os.Remove(c.f)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
