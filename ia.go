package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"time"
)

//go:embed modele.json
var modeleJSON []byte

type Modele struct {
	Nom, Fichier, URL, Sha256, Source, Conditions string
	Taille                                        int64
}
type Demande struct {
	Sys  string      `json:"sys"`
	Msg  string      `json:"msg"`
	Ex   [][2]string `json:"ex"`
	Max  int         `json:"max"`
	Temp float64     `json:"temp"`
}
type IA struct {
	mu       sync.Mutex
	une      sync.Mutex // une question à la fois
	mod      Modele
	dir      string
	extras   string
	recu     int64
	etape    string // "", "telecharge", "verifie"
	erreur   string
	stop     context.CancelFunc
	proc     *exec.Cmd
	mort     chan struct{}
	url, cle string
	usage    time.Time
	occupe   bool
}

func NouvelleIA(dir, extras string) *IA {
	i := &IA{dir: filepath.Join(dir, "ia"), extras: extras}
	json.Unmarshal(modeleJSON, &i.mod)
	if t := os.Getenv("CALQUE_MODELE"); t != "" { // pour les essais
		json.Unmarshal([]byte(t), &i.mod)
	}
	return i
}
func (i *IA) f() string { return filepath.Join(i.dir, i.mod.Fichier) }
func (i *IA) Etat() map[string]any {
	i.mu.Lock()
	defer i.mu.Unlock()
	inst := existe(i.f())
	recu := i.recu
	if !inst && i.etape == "" {
		if s, e := os.Stat(i.f() + ".part"); e == nil {
			recu = s.Size()
		}
	}
	tot, lib := memoire()
	return map[string]any{"nom": i.mod.Nom, "taille": i.mod.Taille, "source": i.mod.Source, "conditions": i.mod.Conditions, "installee": inst, "etape": i.etape, "recu": recu, "erreur": i.erreur, "active": i.proc != nil, "ram": tot, "libre": lib, "disque": disqueLibre(filepath.Dir(i.dir))}
}
func (i *IA) Telecharge() bool { i.mu.Lock(); defer i.mu.Unlock(); return i.etape != "" }

func (i *IA) Installer() error {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.etape != "" || existe(i.f()) {
		return nil
	}
	os.MkdirAll(i.dir, 0o700)
	var deja int64
	if s, e := os.Stat(i.f() + ".part"); e == nil {
		deja = s.Size()
	}
	if l := disqueLibre(i.dir); l > 0 && l < i.mod.Taille-deja+(500<<20) {
		return errors.New("Il n’y a pas assez de place sur le disque pour l’IA.")
	}
	ctx, c := context.WithCancel(context.Background())
	i.stop, i.etape, i.erreur = c, "telecharge", ""
	go func() {
		var err error
		for n := 0; n < 6; n++ { // une coupure : on reprend où on en était
			if err = i.charger(ctx); err == nil || ctx.Err() != nil || errors.Is(err, errAbime) {
				break
			}
			log.Println("téléchargement :", err)
			select {
			case <-ctx.Done():
			case <-time.After(time.Duration(2+n*4) * time.Second):
			}
		}
		i.mu.Lock()
		defer i.mu.Unlock()
		i.etape = ""
		if err != nil && ctx.Err() == nil {
			i.erreur = "Le téléchargement s’est arrêté. Vérifiez la connexion, puis reprenez : ce qui est déjà reçu est gardé."
			if errors.Is(err, errAbime) {
				i.erreur = "Le fichier reçu était abîmé. Il a été supprimé, relancez le téléchargement."
			}
		}
	}()
	return nil
}

var errAbime = errors.New("fichier abîmé")

func (i *IA) charger(ctx context.Context) error {
	p := i.f() + ".part"
	h, err := os.OpenFile(p, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return err
	}
	defer h.Close()
	s := sha256.New()
	i.poser("verifie")
	deja, err := copier(ctx, s, h, nil)
	if err != nil {
		return err
	}
	i.poser("telecharge")
	i.mu.Lock()
	i.recu = deja
	i.mu.Unlock()
	if deja < i.mod.Taille {
		r, _ := http.NewRequestWithContext(ctx, "GET", i.mod.URL, nil)
		r.Header.Set("User-Agent", "Calque")
		if deja > 0 {
			r.Header.Set("Range", fmt.Sprintf("bytes=%d-", deja))
		}
		c := http.Client{Transport: &http.Transport{Proxy: http.ProxyFromEnvironment, ResponseHeaderTimeout: 40 * time.Second, TLSHandshakeTimeout: 20 * time.Second}}
		rep, err := c.Do(r)
		if err != nil {
			return err
		}
		defer rep.Body.Close()
		if deja > 0 && rep.StatusCode == 200 { // reprise refusée : on recommence
			h.Truncate(0)
			h.Seek(0, 0)
			s.Reset()
			i.mu.Lock()
			i.recu = 0
			i.mu.Unlock()
		} else if rep.StatusCode/100 != 2 {
			return fmt.Errorf("réponse %d", rep.StatusCode)
		}
		if _, err := copier(ctx, io.MultiWriter(h, s), rep.Body, i); err != nil {
			return err
		}
	}
	if hex.EncodeToString(s.Sum(nil)) != i.mod.Sha256 {
		if st, _ := h.Stat(); st.Size() < i.mod.Taille {
			return io.ErrUnexpectedEOF
		}
		h.Close()
		os.Remove(p)
		return errAbime
	}
	h.Close()
	return os.Rename(p, i.f())
}
func (i *IA) poser(e string) { i.mu.Lock(); i.etape = e; i.mu.Unlock() }

func copier(ctx context.Context, w io.Writer, r io.Reader, i *IA) (int64, error) {
	b := make([]byte, 1<<20)
	var n int64
	for {
		if ctx.Err() != nil {
			return n, ctx.Err()
		}
		k, err := r.Read(b)
		if k > 0 {
			if _, e := w.Write(b[:k]); e != nil {
				return n, e
			}
			n += int64(k)
			if i != nil {
				i.mu.Lock()
				i.recu += int64(k)
				i.mu.Unlock()
			}
		}
		if err == io.EOF {
			return n, nil
		}
		if err != nil {
			return n, err
		}
	}
}
func (i *IA) Pause() {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.stop != nil {
		i.stop()
	}
}
func (i *IA) Supprimer() {
	i.Pause()
	i.Arreter()
	time.Sleep(300 * time.Millisecond)
	os.Remove(i.f())
	os.Remove(i.f() + ".part")
}

func (i *IA) demarrer(ctx context.Context) error {
	i.mu.Lock()
	if i.proc != nil {
		i.usage = time.Now()
		i.mu.Unlock()
		return nil
	}
	i.mu.Unlock()
	if !existe(i.f()) {
		return errors.New("L’IA n’est pas encore installée.")
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	port := l.Addr().(*net.TCPAddr).Port
	l.Close()
	cle := hasard()
	c := exec.Command(filepath.Join(i.extras, "llama", "llama-server"+exe()),
		"-m", i.f(), "-c", "3072", "-np", "1", "-b", "256", "-ub", "256", "--jinja", "--offline", "--reasoning", "off", "--no-ui", "--cache-ram", "0", "--no-repack",
		"--host", "127.0.0.1", "--port", fmt.Sprint(port))
	c.Env = append(os.Environ(), "LLAMA_API_KEY="+cle)
	discret(c)
	if err := c.Start(); err != nil {
		log.Println("ia :", err)
		return errors.New("L’IA n’a pas pu démarrer. Réinstallez Calque.")
	}
	attacher(c)
	mort := make(chan struct{})
	go func() {
		c.Wait()
		i.mu.Lock()
		if i.proc == c {
			i.proc = nil
		}
		i.mu.Unlock()
		close(mort)
	}()
	i.mu.Lock()
	i.proc, i.mort, i.url, i.cle, i.usage = c, mort, fmt.Sprintf("http://127.0.0.1:%d", port), cle, time.Now()
	i.mu.Unlock()
	limite := time.After(5 * time.Minute)
	for {
		if r, e := local.Get(i.url + "/health"); e == nil {
			r.Body.Close()
			if r.StatusCode == 200 {
				return nil
			}
		}
		select {
		case <-mort:
			return errors.New("L’IA s’est arrêtée au démarrage, sans doute par manque de mémoire. Fermez les autres programmes, puis réessayez.")
		case <-ctx.Done():
			return ctx.Err()
		case <-limite:
			i.Arreter()
			return errors.New("L’IA met trop de temps à démarrer. Fermez les autres programmes, puis réessayez.")
		case <-time.After(400 * time.Millisecond):
		}
	}
}

var local = http.Client{Transport: &http.Transport{Proxy: nil}}

func (i *IA) Demander(ctx context.Context, d Demande) (string, error) {
	i.une.Lock()
	defer i.une.Unlock()
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	i.mu.Lock()
	i.occupe = true
	i.mu.Unlock()
	defer func() { i.mu.Lock(); i.occupe = false; i.usage = time.Now(); i.mu.Unlock() }()
	if err := i.demarrer(ctx); err != nil {
		return "", err
	}
	msg := []map[string]string{{"role": "system", "content": d.Sys}}
	for _, e := range d.Ex {
		msg = append(msg, map[string]string{"role": "user", "content": e[0]}, map[string]string{"role": "assistant", "content": e[1]})
	}
	msg = append(msg, map[string]string{"role": "user", "content": d.Msg})
	b, _ := json.Marshal(map[string]any{
		"messages":    msg,
		"temperature": d.Temp, "max_tokens": min(max(d.Max, 50), 800),
		"chat_template_kwargs": map[string]bool{"enable_thinking": false},
	})
	ctx, fin := context.WithTimeout(ctx, 12*time.Minute)
	defer fin()
	r, _ := http.NewRequestWithContext(ctx, "POST", i.url+"/v1/chat/completions", bytes.NewReader(b))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Authorization", "Bearer "+i.cle)
	rep, err := local.Do(r)
	if err != nil {
		return "", errors.New("L’IA s’est interrompue.")
	}
	defer rep.Body.Close()
	var v struct {
		Choices []struct{ Message struct{ Content string } }
	}
	if rep.StatusCode != 200 || json.NewDecoder(rep.Body).Decode(&v) != nil || len(v.Choices) == 0 {
		log.Println("ia : réponse", rep.StatusCode)
		return "", errors.New("L’IA n’a pas su répondre.")
	}
	return v.Choices[0].Message.Content, nil
}
func (i *IA) Arreter() {
	i.mu.Lock()
	c, m := i.proc, i.mort
	i.proc = nil
	i.mu.Unlock()
	if c != nil {
		c.Process.Kill()
		<-m
	}
}

// Rend la mémoire au PC quand l'IA ne sert plus depuis 3 minutes.
func (i *IA) Repos() {
	i.mu.Lock()
	oui := i.proc != nil && !i.occupe && time.Since(i.usage) > 3*time.Minute
	i.mu.Unlock()
	if oui {
		i.Arreter()
	}
}
