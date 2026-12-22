// Calque : comprendre et comparer ses comptes rendus de radiologie, hors ligne.
// Ce programme sert l'écran de l'appli sur la machine elle-même (127.0.0.1),
// garde les données chiffrées et fait tourner l'IA et la lecture des photos.
package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const Version = 4

//go:embed ui
var uiFS embed.FS

type App struct {
	dir, extras string
	jeton       string
	port        int
	coffre      *Coffre
	ia          *IA
	mu          sync.Mutex
	fenetres    int
	vuUne       bool
	fermee      time.Time
	fin         chan struct{}
	finUne      sync.Once
}

func hasard() string { b := make([]byte, 24); rand.Read(b); return hex.EncodeToString(b) }

func (a *App) quitter() { a.finUne.Do(func() { close(a.fin) }) }

func repondre(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	json.NewEncoder(w).Encode(v)
}
func erreur(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(map[string]string{"erreur": msg})
}

const csp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

func (a *App) garde(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hote := fmt.Sprintf("127.0.0.1:%d", a.port)
		if r.Host != hote { // une autre page web ne peut pas se faire passer pour l'appli
			http.Error(w, "refusé", 403)
			return
		}
		if o := r.Header.Get("Origin"); o != "" && o != "http://"+hote {
			http.Error(w, "refusé", 403)
			return
		}
		H := w.Header()
		H.Set("Content-Security-Policy", csp)
		H.Set("X-Content-Type-Options", "nosniff")
		H.Set("Referrer-Policy", "no-referrer")
		H.Set("Cache-Control", "no-store")
		H.Set("Cross-Origin-Opener-Policy", "same-origin") // permet de lire les pages sur plusieurs cœurs
		H.Set("Cross-Origin-Embedder-Policy", "require-corp")
		H.Set("Cross-Origin-Resource-Policy", "same-origin")
		if t := r.URL.Query().Get("cle"); t != "" && r.URL.Path == "/" {
			if subtle.ConstantTimeCompare([]byte(t), []byte(a.jeton)) == 1 {
				http.SetCookie(w, &http.Cookie{Name: "calque", Value: a.jeton, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
				http.Redirect(w, r, "/", http.StatusSeeOther)
				return
			}
		}
		c, err := r.Cookie("calque")
		if err != nil || subtle.ConstantTimeCompare([]byte(c.Value), []byte(a.jeton)) != 1 {
			http.Error(w, "Ouvrez Calque depuis son icône.", 403)
			return
		}
		h.ServeHTTP(w, r)
	})
}

func lire(r *http.Request, v any) error {
	return json.NewDecoder(io.LimitReader(r.Body, 40<<20)).Decode(v)
}

func (a *App) routes() http.Handler {
	m := http.NewServeMux()
	sub, _ := fs.Sub(uiFS, "ui")
	fichiers := http.FileServer(http.FS(sub))
	lecture := http.StripPrefix("/lecture/", http.FileServer(http.Dir(filepath.Join(a.extras, "lecture"))))
	m.Handle("GET /lecture/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, ".mjs") {
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		}
		lecture.ServeHTTP(w, r)
	}))
	m.Handle("GET /", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, ".mjs") {
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		}
		fichiers.ServeHTTP(w, r)
	}))
	m.HandleFunc("GET /api/etat", func(w http.ResponseWriter, r *http.Request) {
		repondre(w, map[string]any{"version": Version, "coffre": a.coffre.Existe(), "ouvert": a.coffre.Ouvert(), "ia": a.ia.Etat(), "photos": existe(filepath.Join(a.extras, "lecture", "texte.onnx"))})
	})
	// Tant que cette connexion vit, la fenêtre est ouverte.
	m.HandleFunc("GET /api/vivant", func(w http.ResponseWriter, r *http.Request) {
		a.mu.Lock()
		a.fenetres++
		a.vuUne = true
		a.mu.Unlock()
		defer func() { a.mu.Lock(); a.fenetres--; a.fermee = time.Now(); a.mu.Unlock() }()
		w.Header().Set("Content-Type", "text/event-stream")
		f, _ := w.(http.Flusher)
		for {
			fmt.Fprint(w, ": ici\n\n")
			f.Flush()
			select {
			case <-r.Context().Done():
				return
			case <-a.fin:
				return
			case <-time.After(20 * time.Second):
			}
		}
	})
	type mdp struct{ Mdp, Ancien string }
	m.HandleFunc("POST /api/creer", func(w http.ResponseWriter, r *http.Request) {
		var q mdp
		if lire(r, &q) != nil || len([]rune(q.Mdp)) < 8 {
			erreur(w, 400, "Il faut au moins 8 caractères.")
			return
		}
		if err := a.coffre.Creer(q.Mdp); err != nil {
			erreur(w, 409, err.Error())
			return
		}
		repondre(w, true)
	})
	m.HandleFunc("POST /api/ouvrir", func(w http.ResponseWriter, r *http.Request) {
		var q mdp
		lire(r, &q)
		if err := a.coffre.Ouvrir(q.Mdp); err != nil {
			erreur(w, 401, err.Error())
			return
		}
		repondre(w, true)
	})
	m.HandleFunc("POST /api/fermer", func(w http.ResponseWriter, r *http.Request) { a.coffre.Fermer(); a.ia.Arreter(); repondre(w, true) })
	m.HandleFunc("POST /api/mdp", func(w http.ResponseWriter, r *http.Request) {
		var q mdp
		if lire(r, &q) != nil || len([]rune(q.Mdp)) < 8 {
			erreur(w, 400, "Il faut au moins 8 caractères.")
			return
		}
		if err := a.coffre.Changer(q.Ancien, q.Mdp); err != nil {
			erreur(w, 401, err.Error())
			return
		}
		repondre(w, true)
	})
	m.HandleFunc("POST /api/effacer", func(w http.ResponseWriter, r *http.Request) {
		if err := a.coffre.Effacer(); err != nil {
			erreur(w, 500, "Impossible d’effacer : "+err.Error())
			return
		}
		repondre(w, true)
	})
	m.HandleFunc("GET /api/donnees", func(w http.ResponseWriter, r *http.Request) {
		d, err := a.coffre.Lire()
		if err != nil {
			erreur(w, 401, err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Write(d)
	})
	m.HandleFunc("PUT /api/donnees", func(w http.ResponseWriter, r *http.Request) {
		d, err := io.ReadAll(io.LimitReader(r.Body, 60<<20))
		if err != nil || !json.Valid(d) {
			erreur(w, 400, "Données illisibles.")
			return
		}
		if err := a.coffre.Ecrire(d); err != nil {
			erreur(w, 500, "Enregistrement impossible : "+err.Error())
			return
		}
		repondre(w, true)
	})
	m.HandleFunc("POST /api/ia", func(w http.ResponseWriter, r *http.Request) {
		if !a.coffre.Ouvert() {
			erreur(w, 401, "Calque est verrouillé.")
			return
		}
		var q Demande
		if lire(r, &q) != nil {
			erreur(w, 400, "Demande illisible.")
			return
		}
		t, err := a.ia.Demander(r.Context(), q)
		if err != nil {
			erreur(w, 503, err.Error())
			return
		}
		repondre(w, map[string]string{"texte": t})
	})
	m.HandleFunc("POST /api/ia/installer", func(w http.ResponseWriter, r *http.Request) {
		if err := a.ia.Installer(); err != nil {
			erreur(w, 409, err.Error())
			return
		}
		repondre(w, true)
	})
	m.HandleFunc("POST /api/ia/pause", func(w http.ResponseWriter, r *http.Request) { a.ia.Pause(); repondre(w, true) })
	m.HandleFunc("POST /api/ia/supprimer", func(w http.ResponseWriter, r *http.Request) { a.ia.Supprimer(); repondre(w, true) })
	m.HandleFunc("POST /api/maj/verifier", func(w http.ResponseWriter, r *http.Request) {
		v, err := verifierMaj(r.Context())
		if err != nil {
			erreur(w, 502, err.Error())
			return
		}
		repondre(w, map[string]any{"version": v.Version, "notes": v.Notes, "nouvelle": v.Version > Version})
	})
	m.HandleFunc("POST /api/maj/installer", func(w http.ResponseWriter, r *http.Request) {
		if err := installerMaj(r.Context()); err != nil {
			erreur(w, 502, err.Error())
			return
		}
		repondre(w, true)
		go func() { time.Sleep(700 * time.Millisecond); a.quitter() }()
	})
	return a.garde(m)
}

type instance struct {
	Port int
	Cle  string
}

// Déjà ouvert ? On rouvre simplement la fenêtre.
func dejaOuvert(f string) string {
	b, err := os.ReadFile(f)
	if err != nil {
		return ""
	}
	var i instance
	if json.Unmarshal(b, &i) != nil {
		return ""
	}
	r, _ := http.NewRequest("GET", fmt.Sprintf("http://127.0.0.1:%d/api/etat", i.Port), nil)
	r.AddCookie(&http.Cookie{Name: "calque", Value: i.Cle})
	c := http.Client{Timeout: 1500 * time.Millisecond, Transport: &http.Transport{Proxy: nil}}
	rep, err := c.Do(r)
	if err != nil {
		return ""
	}
	rep.Body.Close()
	if rep.StatusCode != 200 {
		return ""
	}
	return fmt.Sprintf("http://127.0.0.1:%d/?cle=%s", i.Port, i.Cle)
}

func main() {
	sansFenetre := flag.Bool("sans-fenetre", false, "pour les essais")
	flag.Parse()
	dir := dossierDonnees()
	os.MkdirAll(dir, 0o700)
	if f, err := os.OpenFile(filepath.Join(dir, "journal.txt"), os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600); err == nil && !*sansFenetre {
		log.SetOutput(f) // seulement des erreurs techniques, jamais de texte médical
	}
	fi := filepath.Join(dir, "instance.json")
	if u := dejaOuvert(fi); u != "" {
		ouvrirFenetre(u, dir)
		return
	}
	extras := os.Getenv("CALQUE_EXTRAS")
	if extras == "" {
		if x, err := os.Executable(); err == nil {
			extras = filepath.Join(filepath.Dir(x), "moteurs")
		}
	}
	a := &App{dir: dir, extras: extras, jeton: hasard(), coffre: NouveauCoffre(dir), fin: make(chan struct{})}
	a.ia = NouvelleIA(dir, extras)
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		message("Calque n’a pas pu démarrer : " + err.Error())
		return
	}
	a.port = l.Addr().(*net.TCPAddr).Port
	b, _ := json.Marshal(instance{a.port, a.jeton})
	os.WriteFile(fi, b, 0o600)
	defer os.Remove(fi)
	srv := &http.Server{Handler: a.routes(), ReadHeaderTimeout: 10 * time.Second, ErrorLog: log.New(io.Discard, "", 0)}
	go srv.Serve(l)
	u := fmt.Sprintf("http://127.0.0.1:%d/?cle=%s", a.port, a.jeton)
	if *sansFenetre {
		fmt.Println(u)
	} else if err := ouvrirFenetre(u, dir); err != nil {
		message("Calque n’a pas trouvé de navigateur pour s’afficher. Il lui faut Microsoft Edge ou Google Chrome.")
		return
	}
	debut := time.Now()
	t := time.NewTicker(time.Second)
	defer t.Stop()
boucle:
	for {
		select {
		case <-a.fin:
			break boucle
		case <-t.C:
			a.ia.Repos()
			a.mu.Lock()
			fini := a.fenetres == 0 && (a.vuUne && time.Since(a.fermee) > 6*time.Second || !a.vuUne && time.Since(debut) > 3*time.Minute)
			a.mu.Unlock()
			if fini && !*sansFenetre && !a.ia.Telecharge() {
				break boucle
			}
		}
	}
	a.ia.Pause()
	a.ia.Arreter()
	a.coffre.Fermer()
	ctx, c := context.WithTimeout(context.Background(), 2*time.Second)
	defer c()
	srv.Shutdown(ctx)
}
