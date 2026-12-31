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
	"strconv"
	"strings"
	"sync"
	"time"
)

// Session is a fight of a player, and what it is for
type Session struct {
	fight   *Fight
	enemies []string
	scene   string
	event   string
	quest   *Quest
}

type Game struct {
	root    string // the folder newgame
	repo    string
	content *Content
	players *Players
	mu      sync.Mutex
	rules   *rules
	battles map[string]*Session // by player
	quests  map[string]*Quest   // the mission a player is on
	making  map[string]*sync.Mutex
	makeMu  sync.Mutex
	slots   chan struct{}
}

func home() string { // the folder newgame, wherever the program is started
	exe, _ := os.Executable()
	wd, _ := os.Getwd()
	for _, d := range []string{filepath.Dir(exe), wd, filepath.Dir(wd), filepath.Join(wd, "newgame")} {
		if _, e := os.Stat(filepath.Join(d, "content", "rules", "library.gz")); e == nil {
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
	r, err := loadRules(filepath.Join(root, "content", "rules"), filepath.Join(repo, "KodaAsset", "web", "cdn", "swf", "latest", "swf"))
	if err != nil {
		return nil, err
	}
	c, err := LoadContent(content, repo, r)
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
	return &Game{root: root, repo: repo, content: c, players: p, rules: r, battles: map[string]*Session{}, quests: map[string]*Quest{}, making: map[string]*sync.Mutex{}, slots: make(chan struct{}, 2)}, nil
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
	Points                                             *Points
	X, Y                                               float64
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
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<20)).Decode(&a); err != nil {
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
	case "hairstyle":
		return g.saveHair(a)
	case "hairaway":
		return Row{"ok": true}, g.dropHair(a.ID)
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

// quest tells the page what comes next in a mission
func (g *Game) quest(c *Content, p *Player, q *Quest) (any, error) {
	out := Row{"mission": q.id, "file": q.file, "info": q.info}
	switch {
	case q.battle: // before the end of the mission: a fight is always shown
		f := q.f
		b := g.battles[p.ID]
		if b == nil || b.quest != q {
			b = &Session{fight: f, enemies: q.enemies, quest: q}
			g.battles[p.ID] = b
			out["begins"] = true
		}
		out["fight"] = Row{"scene": q.bg, "steps": f.steps, "who": f.looks(), "used": f.used}
		if q.stage != nil {
			out["stage"] = q.stage
		}
		if f.over != "" { // it ended without a turn of the player
			delete(g.battles, p.ID)
			r, err := g.players.Finish(c, p, b)
			if err != nil {
				return nil, err
			}
			out["over"], out["reward"], out["player"] = f.over, r, p
		}
	case q.stage != nil && q.over == "":
		out["stage"] = q.stage
	default:
		delete(g.quests, p.ID)
		delete(g.battles, p.ID)
		out["end"], out["why"] = q.over, q.why
		if q.over == "done" {
			r, err := g.players.Complete(c, p, q)
			if err != nil {
				return nil, err
			}
			out["reward"], out["player"] = r, p
		}
	}
	return out, nil
}

var colour = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
var sceneForm = regexp.MustCompile(`^[\w-]{1,40}$`)

func (g *Game) play(what string, a *ask, p *Player, c *Content) (any, error) {
	busy := g.battles[p.ID] != nil && g.battles[p.ID].fight.over == ""
	switch what {
	case "buy":
		return p, g.players.Buy(c, p, a.Kind, a.ID)
	case "wear":
		if busy {
			return nil, errors.New("not during a fight")
		}
		return p, g.players.Wear(c, p, a.Kind, a.ID)
	case "points":
		if busy {
			return nil, errors.New("not during a fight")
		}
		if a.Points == nil {
			return nil, errors.New("no points")
		}
		return p, g.players.Spend(p, *a.Points)
	case "leave": // the page was closed or the player gives up
		delete(g.battles, p.ID)
		delete(g.quests, p.ID)
		return Row{"ok": true}, nil
	case "mission":
		m, ok := c.missions[a.ID]
		if !ok {
			return nil, errors.New("there is no such mission")
		}
		if err := p.may(c, Row2(m)); err != nil {
			return nil, err
		}
		delete(g.battles, p.ID)
		q, err := g.rules.mission(p.ninja(c), Row2(m), c.mode(), time.Now().UnixNano())
		if err != nil {
			log.Println("mission", a.ID, err)
			return nil, fmt.Errorf("this mission cannot start: %w", err)
		}
		g.quests[p.ID] = q
		return g.quest(c, p, q)
	case "go": // how the stage of a mission has ended
		q := g.quests[p.ID]
		if q == nil {
			return nil, errors.New("there is no mission")
		}
		if err := q.go_(a.Action, a.ID, a.Target, a.X, a.Y); err != nil {
			if q.stage != nil {
				return nil, err
			}
			delete(g.quests, p.ID)
			delete(g.battles, p.ID)
			log.Println("mission", q.id, a.Action, err)
			return nil, fmt.Errorf("this mission cannot go on: %w", err)
		}
		return g.quest(c, p, q)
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
		delete(g.quests, p.ID)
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
			a.Enemies = strings.Split(e.Fights[n], "+")
			if e.Scene != "" {
				a.Scene = e.Scene
			}
		}
		if !sceneForm.MatchString(a.Scene) {
			return nil, errors.New("unknown place")
		}
		if len(a.Enemies) < 1 || len(a.Enemies) > 3 {
			return nil, errors.New("choose one to three enemies")
		}
		for _, id := range a.Enemies {
			if _, ok := c.row("enemies", id); !ok {
				return nil, errors.New("there is no such enemy")
			}
		}
		f, err := g.rules.fight(p.ninja(c), a.Enemies, c.mode(), time.Now().UnixNano())
		if err != nil {
			log.Println("fight", a.Enemies, err)
			return nil, fmt.Errorf("this fight cannot start: %w", err)
		}
		g.battles[p.ID] = &Session{fight: f, enemies: a.Enemies, scene: a.Scene, event: a.Event}
		return Row{"scene": a.Scene, "steps": f.steps, "who": f.looks()}, nil
	case "act":
		b := g.battles[p.ID]
		if b == nil {
			return nil, errors.New("there is no fight")
		}
		steps, err := b.fight.act(a.Action, a.ID, a.Target)
		if err != nil {
			if !b.fight.turn { // the fight itself broke: it cannot go on, and nothing is lost
				delete(g.battles, p.ID)
				delete(g.quests, p.ID)
				log.Println("fight", b.enemies, a.Action, a.ID, err)
				return nil, fmt.Errorf("this fight cannot go on: %w", err)
			}
			return nil, err
		}
		out := Row{"steps": steps, "who": b.fight.looks(), "used": b.fight.used}
		if b.quest != nil && b.fight.over == "" && b.quest.stage != nil { // somebody speaks in the middle of the fight
			out["stage"] = b.quest.stage
		}
		if b.fight.over != "" {
			delete(g.battles, p.ID)
			r, err := g.players.Finish(c, p, b)
			if err != nil {
				return nil, err
			}
			out["over"], out["reward"], out["player"] = b.fight.over, r, p
		}
		return out, nil
	case "player": // the administrator changes a player
		if a.Data == nil {
			return nil, errors.New("no data")
		}
		n, err := goodName(a.Data.Name)
		if err = first(err, between(float64(a.Data.Level), 1, float64(c.settings.MaxLevel), "level"), between(float64(a.Data.Gold), 0, 1e12, "gold"), between(float64(a.Data.Token), 0, 1e12, "tokens"), between(float64(a.Data.Rank), 1, 9, "rank")); err != nil {
			return nil, err
		}
		if a.Data.Level != p.Level {
			p.XP = xpFor(a.Data.Level)
		}
		p.Name, p.Level, p.Gold, p.Token, p.Rank = n, a.Data.Level, a.Data.Gold, a.Data.Token, a.Data.Rank
		if p.Points.sum() > p.Level {
			p.Points = Points{}
		}
		return p, g.players.save()
	case "give": // the administrator gives something, or everything of a kind
		ids := []string{a.ID}
		if !slices.Contains(goods, a.Kind) {
			return nil, errors.New("there is no such thing")
		}
		if a.ID == "*" {
			ids = sortedKeys(c.Rows[a.Kind])
		}
		for _, id := range ids {
			r, ok := c.row(a.Kind, id)
			if !ok {
				return nil, errors.New("there is no such thing")
			}
			if (a.Kind == "clothes" || a.Kind == "hair") && !r.fits(p.Gender) {
				if a.ID != "*" {
					return nil, errors.New("this does not fit the character")
				}
				continue
			}
			p.give(c, a.Kind+"/"+id)
		}
		return p, g.players.save()
	case "forget": // delete a character; players.json.bak still has it until the next save
		delete(g.players.All, p.ID)
		delete(g.battles, p.ID)
		return Row{"ok": true}, g.players.save()
	}
	return nil, errors.New("unknown request")
}

// drawing is one line or filled form of a hairstyle, as the studio writes it
type drawing struct {
	Subs [][][]float64 `json:"subs"`
	Fill *struct {
		T      string    `json:"t"`
		C      []float64 `json:"c,omitempty"`
		M      []float64 `json:"m,omitempty"`
		Stops  [][]any   `json:"stops,omitempty"`
		Focal  float64   `json:"focal,omitempty"`
		ID     int       `json:"id,omitempty"`
		Repeat bool      `json:"repeat,omitempty"`
	} `json:"fill,omitempty"`
	Line *struct {
		W    float64   `json:"w"`
		C    []float64 `json:"c"`
		Cap  string    `json:"cap"`
		Join string    `json:"join"`
	} `json:"line,omitempty"`
}

var hairBase = regexp.MustCompile(`^\d+_[01]$`)

// saveHair writes a hairstyle into mods/hair, where the old game finds it too
func (g *Game) saveHair(a *ask) (any, error) {
	name, err := goodName(a.Name)
	base := Row2(a.Row).str("base")
	if err != nil || strings.ContainsAny(name, "<>") {
		return nil, errors.New("give the hairstyle a name of 2 to 20 letters")
	}
	if !hairBase.MatchString(base) || !exists(filepath.Join(g.rules.old, "items", "hair_"+base+".swf")) {
		return nil, errors.New("unknown hairstyle to start from")
	}
	b, _ := json.Marshal(a.Row["shapes"])
	var shapes map[string][]drawing
	if err := json.Unmarshal(b, &shapes); err != nil || len(shapes) == 0 {
		return nil, errors.New("nothing was changed yet")
	}
	for _, l := range shapes {
		for _, d := range l {
			if (d.Fill == nil) == (d.Line == nil) {
				return nil, errors.New("a part has no colour")
			}
			for _, s := range d.Subs {
				for _, p := range s {
					if len(p) != 2 && len(p) != 4 {
						return nil, errors.New("a line cannot be read")
					}
					for _, v := range p {
						if v < -3000 || v > 3000 {
							return nil, errors.New("a point lies too far away")
						}
					}
				}
			}
		}
	}
	dir := filepath.Join(g.repo, "mods", "hair")
	id, top := 0, 2000
	l, _ := os.ReadDir(dir)
	for _, f := range l {
		n, _ := strconv.Atoi(strings.SplitN(f.Name(), "_", 2)[0])
		top = max(top, n)
		if a.ID != "" && strconv.Itoa(n) == a.ID {
			id = n
		}
	}
	if id == 0 {
		id = top + 1
	}
	gender := int(base[len(base)-1] - '0')
	key := fmt.Sprintf("%d_%d", id, gender)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	err = writeJSON(filepath.Join(dir, key+".json"), Row{"id": id, "name": name, "base": base, "gender": gender, "token": 0, "shapes": shapes})
	_ = os.Remove(filepath.Join(dir, key+".json.bak"))
	if err == nil {
		g.content.Refresh()
	}
	return Row{"id": key}, err
}

// dropHair puts a hairstyle aside (mods/removed); players who wear it get the first one
func (g *Game) dropHair(id string) error {
	l, _ := filepath.Glob(filepath.Join(g.repo, "mods", "hair", id+"_[01].json"))
	if _, err := strconv.Atoi(id); err != nil || len(l) != 1 {
		return errors.New("there is no such hairstyle")
	}
	away := filepath.Join(g.repo, "mods", "removed")
	if err := os.MkdirAll(away, 0o755); err != nil {
		return err
	}
	if err := os.Rename(l[0], filepath.Join(away, fmt.Sprintf("hair-%d-%s", time.Now().UnixMilli(), filepath.Base(l[0])))); err != nil {
		return err
	}
	key := strings.TrimSuffix(filepath.Base(l[0]), ".json")
	for _, p := range g.players.All {
		p.Owned["hair"] = slices.DeleteFunc(p.Owned["hair"], func(h string) bool { return h == key })
		if p.Hair == key {
			p.Hair = "01_" + strconv.Itoa(p.Gender)
		}
	}
	g.content.Refresh()
	return g.players.save()
}

// hairstyles made in the studio or in the game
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
	// the places, and the pictures of the potions and scrolls, lie in the big library: they are all made at once
	library := folder == "scenes" || folder == "items" && !exists(filepath.Join(g.rules.old, folder, name+".swf"))
	key := folder + "/" + name
	if library {
		key = "library"
	}
	k := g.making[key]
	if k == nil {
		k = &sync.Mutex{}
		g.making[key] = k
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
	if own := filepath.Join(g.repo, "node", "node.exe"); runtime.GOOS == "windows" && exists(own) {
		node = own
	}
	args := []string{filepath.Join(g.root, "convert", "convert.js"), "one", folder + "/" + name}
	if library {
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
