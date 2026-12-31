// Ninja Saga, the new game: one program that serves the page, keeps the players and decides the fights.
package main

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"
)

type Game struct {
	root    string // the folder newgame
	repo    string
	content *Content
	players *Players
	mu      sync.Mutex
	battles map[string]*Battle // by player
	making  map[string]*sync.Mutex
	makeMu  sync.Mutex
	slots   chan struct{}
}

func home() string { // the folder newgame, wherever the program is started
	exe, _ := os.Executable()
	wd, _ := os.Getwd()
	for _, d := range []string{filepath.Dir(exe), wd, filepath.Dir(wd), filepath.Join(wd, "newgame")} {
		if _, e := os.Stat(filepath.Join(d, "content", "base", "jutsu.json")); e == nil {
			return d
		}
	}
	return wd
}

func main() {
	root := flag.String("dir", home(), "the folder newgame")
	port := flag.Int("port", 8100, "port")
	save := flag.String("save", "", "folder of the saved players")
	content := flag.String("content", "", "folder of the content")
	open := flag.Bool("open", false, "open the game in the browser")
	flag.Parse()
	if *save == "" {
		*save = filepath.Join(*root, "save")
	}
	if *content == "" {
		*content = filepath.Join(*root, "content")
	}
	g, err := NewGame(*root, *content, *save)
	if err != nil {
		log.Fatal("The game cannot start: ", err)
	}
	addr := fmt.Sprintf("127.0.0.1:%d", *port) // only this PC can reach it: there is no password on the admin page
	l, err := net.Listen("tcp", addr)
	url := "http://" + addr
	if err != nil {
		if *open && alive(url) { // already running: just show it
			show(url)
			return
		}
		log.Fatal(err)
	}
	fmt.Println("Ninja Saga is running: " + url + "\nClose this window to stop it.")
	if *open {
		show(url)
	}
	s := &http.Server{Handler: g.handler(), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(s.Serve(l))
}
func alive(url string) bool {
	c := http.Client{Timeout: 2 * time.Second}
	r, err := c.Get(url + "/api/hello")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	return r.StatusCode == 200
}
func show(url string) {
	if runtime.GOOS == "windows" {
		_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	}
}

func NewGame(root, content, save string) (*Game, error) {
	repo := filepath.Dir(root)
	c, err := LoadContent(content, filepath.Join(repo, "mods"))
	if err != nil {
		return nil, err
	}
	old := filepath.Join(repo, "KodaAsset", "server", "characters.json")
	if _, e := os.Stat(old); e != nil {
		old = filepath.Join(repo, "save", "start.json")
	}
	p, err := LoadPlayers(save, old, c)
	if err != nil {
		return nil, err
	}
	return &Game{root: root, repo: repo, content: c, players: p, battles: map[string]*Battle{}, making: map[string]*sync.Mutex{}, slots: make(chan struct{}, 2)}, nil
}

func reply(w http.ResponseWriter, v any, err error) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	if err != nil {
		w.WriteHeader(400)
		v = map[string]string{"error": err.Error()}
	}
	_ = json.NewEncoder(w).Encode(v)
}

type ask struct {
	Player, Kind, ID, Name, Hair, Action, Event, Scene string
	Gender, Target                                     int
	Enemies                                            []string
	Row                                                Row
	Settings                                           *Settings
	Data                                               *Player
	Colours                                            []string
}

func (g *Game) handler() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /api/hello", func(w http.ResponseWriter, r *http.Request) { reply(w, map[string]bool{"ok": true}, nil) })
	m.HandleFunc("GET /api/content", func(w http.ResponseWriter, r *http.Request) {
		g.content.Refresh()
		g.content.mu.RLock()
		b, v := g.content.packed, g.content.version
		g.content.mu.RUnlock()
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Version", fmt.Sprint(v))
		if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			w.Header().Set("Content-Encoding", "gzip")
			z, _ := gzip.NewWriterLevel(w, gzip.BestSpeed)
			_, _ = z.Write(b)
			_ = z.Close()
			return
		}
		_, _ = w.Write(b)
	})
	m.HandleFunc("GET /api/hair", func(w http.ResponseWriter, r *http.Request) { v, e := g.ownHair(); reply(w, v, e) })
	m.HandleFunc("GET /api/mods", func(w http.ResponseWriter, r *http.Request) {
		o := []string{}
		l, _ := os.ReadDir(filepath.Join(g.root, "web", "mods"))
		for _, f := range l {
			if strings.HasSuffix(f.Name(), ".js") {
				o = append(o, f.Name())
			}
		}
		reply(w, o, nil)
	})
	m.HandleFunc("GET /api/changed", func(w http.ResponseWriter, r *http.Request) { reply(w, g.content.Changed(), nil) })
	m.HandleFunc("GET /api/players", func(w http.ResponseWriter, r *http.Request) {
		g.mu.Lock()
		defer g.mu.Unlock()
		reply(w, g.players.All, nil)
	})
	m.HandleFunc("POST /api/{do}", func(w http.ResponseWriter, r *http.Request) {
		// a page of another site cannot set this header, so it cannot play or change anything here
		if r.Header.Get("X-Game") != "1" {
			http.Error(w, "no", 403)
			return
		}
		var a ask
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<20)).Decode(&a); err != nil {
			reply(w, nil, errors.New("the request cannot be read: "+err.Error()))
			return
		}
		v, err := g.do(r.PathValue("do"), &a)
		reply(w, v, err)
	})
	m.HandleFunc("GET /assets/", g.asset)
	files := http.FileServer(http.Dir(filepath.Join(g.root, "web")))
	m.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// only under its own name: this stops other sites that point their name to this PC
		if h, _, _ := net.SplitHostPort(r.Host); h != "127.0.0.1" && h != "localhost" {
			http.Error(w, "no", 403)
			return
		}
		m.ServeHTTP(w, r)
	})
}

func (g *Game) do(what string, a *ask) (any, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	c := g.content
	switch what { // the administrator
	case "change":
		return Row{"ok": true}, c.Change(a.Kind, a.ID, a.Row, false)
	case "restore":
		return Row{"ok": true}, c.Change(a.Kind, a.ID, nil, true)
	case "settings":
		if a.Settings == nil {
			return nil, errors.New("no settings")
		}
		return Row{"ok": true}, c.SetSettings(*a.Settings)
	}
	c.mu.RLock()
	defer c.mu.RUnlock()
	if what == "create" {
		return g.players.Create(c, a.Name, a.Gender, a.Hair)
	}
	p := g.players.All[a.Player]
	if p == nil {
		return nil, errors.New("choose a character first")
	}
	before, _ := json.Marshal(p)
	out, err := g.play(what, a, p, c)
	if err != nil && g.players.All[p.ID] == p { // nothing half done
		x := &Player{}
		if json.Unmarshal(before, x) == nil {
			x.fill()
			*p = *x
		}
	}
	return out, err
}

var colour = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
var sceneForm = regexp.MustCompile(`^[\w-]{1,40}$`)

func (g *Game) play(what string, a *ask, p *Player, c *Content) (any, error) {
	busy := g.battles[p.ID] != nil && !g.battles[p.ID].Over
	switch what {
	case "buy":
		return p, g.players.Buy(c, p, a.Kind, a.ID)
	case "wear":
		if busy {
			return nil, errors.New("not during a fight")
		}
		return p, g.players.Wear(c, p, a.Kind, a.ID)
	case "colours":
		if len(a.Colours) != 3 {
			return nil, errors.New("three colours are needed")
		}
		for _, x := range a.Colours {
			if !colour.MatchString(x) {
				return nil, errors.New("this is not a colour")
			}
		}
		p.HairColor, p.HairColor2, p.Skin = a.Colours[0], a.Colours[1], a.Colours[2]
		return p, g.players.save()
	case "fight":
		if a.Scene == "" {
			a.Scene = "arena"
		}
		if a.Event != "" {
			e, ok := c.Events[a.Event]
			day := time.Now().Format("2006-01-02")
			if !ok || !e.On || e.From != "" && day < e.From || e.Until != "" && day > e.Until {
				return nil, errors.New("this event is not open")
			}
			n := p.Events[e.ID]
			if n >= len(e.Fights) {
				return nil, errors.New("you have already finished this event")
			}
			a.Enemies = []string{e.Fights[n]}
			if e.Scene != "" {
				a.Scene = e.Scene
			}
		}
		if !sceneForm.MatchString(a.Scene) {
			return nil, errors.New("unknown place")
		}
		b, err := NewBattle(c, p, a.Enemies, a.Scene, a.Event, time.Now().UnixNano())
		if err != nil {
			return nil, err
		}
		g.battles[p.ID] = b
		return b, nil
	case "act":
		b := g.battles[p.ID]
		if b == nil {
			return nil, errors.New("there is no fight")
		}
		l, err := b.Act(a.Action, a.ID, a.Target)
		if err != nil {
			return nil, err
		}
		out := Row{"log": l, "battle": b}
		if b.Over {
			delete(g.battles, p.ID)
			r, err := g.players.Finish(c, p, b)
			if err != nil {
				return nil, err
			}
			out["reward"], out["player"] = r, p
		}
		return out, nil
	case "player": // the administrator changes a player
		if a.Data == nil {
			return nil, errors.New("no data")
		}
		n, err := goodName(a.Data.Name)
		if err = first(err, between(float64(a.Data.Level), 1, float64(c.settings.MaxLevel), "level"), between(float64(a.Data.Gold), 0, 1e12, "gold"), between(float64(a.Data.Token), 0, 1e12, "tokens"), between(float64(a.Data.XP), 0, 1e12, "xp")); err != nil {
			return nil, err
		}
		p.Name, p.Level, p.Gold, p.Token, p.XP = n, a.Data.Level, a.Data.Gold, a.Data.Token, a.Data.XP
		return p, g.players.save()
	case "give": // the administrator gives something, or everything of a kind
		ids := []string{a.ID}
		if a.ID == "*" {
			ids = sortedKeys(c.Gear[a.Kind])
			if a.Kind == "jutsu" {
				ids = sortedKeys(c.Jutsu)
			}
		}
		for _, id := range ids {
			x, gear := c.Gear[a.Kind][id]
			_, jutsu := c.Jutsu[id]
			if !gear && !(a.Kind == "jutsu" && jutsu) {
				return nil, errors.New("there is no such thing")
			}
			if (a.Kind == "clothes" || a.Kind == "hair") && !x.fits(p.Gender) {
				if a.ID != "*" {
					return nil, errors.New("this does not fit the character")
				}
				continue
			}
			if !slices.Contains(p.Owned[a.Kind], id) {
				p.Owned[a.Kind] = append(p.Owned[a.Kind], id)
			}
		}
		return p, g.players.save()
	case "forget": // delete a character; players.json.bak still has it until the next save
		delete(g.players.All, p.ID)
		delete(g.battles, p.ID)
		return Row{"ok": true}, g.players.save()
	}
	return nil, errors.New("unknown request")
}

// hairstyles made in the studio
func (g *Game) ownHair() (Row, error) {
	o := Row{}
	l, _ := filepath.Glob(filepath.Join(g.repo, "mods", "hair", "*.json"))
	for _, f := range l {
		var r Row
		if readJSON(f, &r) == nil {
			o[strings.TrimSuffix(filepath.Base(f), ".json")] = r
		}
	}
	return o, nil
}

var assetPath = regexp.MustCompile(`^/assets/([a-z]+)/([\w-]+)\.(json|mp3)$`)

// asset sends a converted picture. One that is not converted yet is made now, from the Flash file.
func (g *Game) asset(w http.ResponseWriter, r *http.Request) {
	m := assetPath.FindStringSubmatch(r.URL.Path)
	if m == nil {
		http.NotFound(w, r)
		return
	}
	file := filepath.Join(g.root, "assets", m[1], m[2]+"."+m[3])
	if m[3] == "json" {
		file += ".gz"
	}
	if _, err := os.Stat(file); err != nil {
		if err = g.convert(m[1], m[2], file); err != nil {
			log.Println("cannot convert", m[1]+"/"+m[2]+":", err)
			http.NotFound(w, r)
			return
		}
	}
	w.Header().Set("Cache-Control", "no-cache")
	if m[3] == "json" {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Content-Encoding", "gzip")
	}
	http.ServeFile(w, r, file)
}
func (g *Game) convert(folder, name, file string) error {
	g.makeMu.Lock()
	k := g.making[folder+"/"+name]
	if k == nil {
		k = &sync.Mutex{}
		g.making[folder+"/"+name] = k
	}
	g.makeMu.Unlock()
	k.Lock() // the same picture is made once, even if it is asked for twice
	defer k.Unlock()
	if _, err := os.Stat(file); err == nil {
		return nil
	}
	g.slots <- struct{}{}
	defer func() { <-g.slots }()
	node := "node"
	if own := filepath.Join(g.repo, "node", "node.exe"); exists(own) {
		node = own
	}
	args := []string{filepath.Join(g.root, "convert", "convert.js"), "one", folder + "/" + name}
	if folder == "scenes" {
		args = args[:1]
		args = append(args, "scenes")
	}
	var e bytes.Buffer
	c := exec.Command(node, args...)
	c.Stderr = &e
	if err := c.Run(); err != nil {
		return fmt.Errorf("%w %.300s", err, e.String())
	}
	if !exists(file) {
		return errors.New("nothing was made")
	}
	return nil
}
func exists(f string) bool { _, e := os.Stat(f); return e == nil }
