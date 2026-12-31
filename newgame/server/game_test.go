package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const top = ".." // the folder newgame

// newGame is a whole game in an empty folder: nothing of the real one is touched
func newGame(t *testing.T) (*Game, string) {
	t.Helper()
	dir := t.TempDir()
	for _, f := range []string{"rules/library.gz", "rules/network.gz", "rules/tables.gz", "rules/words.gz", "base/hair.json", "base/enemies.json"} {
		b, err := os.ReadFile(filepath.Join(top, "content", f))
		if err != nil {
			t.Fatal(err)
		}
		_ = os.MkdirAll(filepath.Dir(filepath.Join(dir, "content", f)), 0o755)
		if err := os.WriteFile(filepath.Join(dir, "content", f), b, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	root, _ := filepath.Abs(top)
	g, err := NewGame(root, filepath.Join(dir, "content"), filepath.Join(dir, "save"))
	if err != nil {
		t.Fatal(err)
	}
	return g, dir
}

func call(t *testing.T, g *Game, what string, body Row, want int) Row {
	t.Helper()
	b, _ := json.Marshal(body)
	r := httptest.NewRequest("POST", "http://127.0.0.1:8100/api/"+what, bytes.NewReader(b))
	r.Header.Set("X-Game", "1")
	w := httptest.NewRecorder()
	g.handler().ServeHTTP(w, r)
	if w.Code != want {
		t.Fatalf("%s %s: %d instead of %d: %.300s", what, b, w.Code, want, w.Body.String())
	}
	o := Row{}
	_ = json.Unmarshal(w.Body.Bytes(), &o)
	return o
}
func copyRow(r Row) Row { o, _ := as[Row](r); return o }

func TestGame(t *testing.T) {
	g, _ := newGame(t)
	for k, m := range g.content.Rows {
		t.Log(k, len(m))
	}
	for _, p := range g.players.All {
		t.Logf("%s level %d xp %d %+v rank %d %+v items %d owned %d jutsu %d weapons %d clothes %d backs %d hair", p.Name, p.Level, p.XP, p.Equip, p.Rank, p.Points, len(p.Items), len(p.Owned["jutsu"]), len(p.Owned["weapons"]), len(p.Owned["clothes"]), len(p.Owned["backs"]), len(p.Owned["hair"]))
	}
	n := 0
	for k, w := range g.content.words {
		if w == "" {
			n++
		} else if len(k) < 9 {
			t.Log(k, "=", w)
		}
	}
	t.Log("effects", len(g.content.words), "without words", n, "page", len(g.content.packed)/1024, "KB")

	p := call(t, g, "create", Row{"name": "Tester", "gender": 1, "hair": "01_1"}, 200)
	id := p["id"].(string)
	x := g.players.All[id]
	t.Logf("new: %+v", *x)
	s := g.content.settings
	s.Mode, s.GoldRate = "real", 300
	call(t, g, "settings", Row{"settings": s}, 200)

	// the administrator makes the first jutsu strong, and an enemy rich
	j := copyRow(g.content.Rows["jutsu"][firstJutsu])
	j["damage"], j["name"], j["cp"] = 5000.0, "Test Fist", 1.0
	call(t, g, "change", Row{"kind": "jutsu", "id": firstJutsu, "row": j}, 200)
	e := copyRow(g.content.Rows["enemies"]["enemy1"])
	e["gold"] = 111.0
	call(t, g, "change", Row{"kind": "enemies", "id": "enemy1", "row": e}, 200)
	f := call(t, g, "fight", Row{"player": id, "enemies": []string{"enemy1"}}, 200)
	if len(f["steps"].([]any)) == 0 {
		t.Fatal("no steps")
	}
	a := call(t, g, "act", Row{"player": id, "action": "jutsu", "id": firstJutsu, "target": 100}, 200)
	for i := 0; a["over"] == nil && i < 20; i++ {
		a = call(t, g, "act", Row{"player": id, "action": "attack", "target": 100}, 200)
	}
	if a["over"] != "won" || a["reward"].(Row)["gold"].(float64) != 333 {
		t.Fatal("fight:", a["over"], a["reward"])
	}
	t.Log("reward", a["reward"], "level", x.Level, "xp", x.XP)

	// the original comes back
	call(t, g, "restore", Row{"kind": "jutsu", "id": firstJutsu}, 200)
	if g.content.raw("skill", firstJutsu) != nil {
		t.Fatal("the original did not come back")
	}
	// a new jutsu made from another one, and a new enemy
	j["id"], j["from"], j["name"] = "mine1", firstJutsu, "My Jutsu"
	call(t, g, "change", Row{"kind": "jutsu", "id": "mine1", "row": j}, 200)
	call(t, g, "give", Row{"player": id, "kind": "jutsu", "id": "mine1"}, 200)
	call(t, g, "wear", Row{"player": id, "kind": "jutsu", "id": "mine1"}, 200)
	e = copyRow(g.content.Rows["enemies"]["enemy374"])
	e["from"], e["name"] = "enemy374", "My Boss"
	call(t, g, "change", Row{"kind": "enemies", "id": "boss1", "row": e}, 200)
	f = call(t, g, "fight", Row{"player": id, "enemies": []string{"boss1", "enemy2"}}, 200)
	t.Log(f["who"])
	a = call(t, g, "act", Row{"player": id, "action": "jutsu", "id": "mine1", "target": 100}, 200)
	who := a["who"].([]any)[1].(Row)
	if who["name"] != "My Boss" || who["hp"] == nil || who["hp"].(float64) >= who["maxHp"].(float64) {
		t.Fatal("the new jutsu did not hit", who)
	}
	call(t, g, "leave", Row{"player": id}, 200)

	// what must not work
	call(t, g, "act", Row{"player": id, "action": "attack"}, 400)
	call(t, g, "buy", Row{"player": id, "kind": "weapons", "id": "nothing"}, 400)
	call(t, g, "change", Row{"kind": "jutsu", "id": "../x", "row": j}, 400)
	call(t, g, "change", Row{"kind": "nothing", "id": "x", "row": j}, 400)
	r := httptest.NewRequest("POST", "http://127.0.0.1:8100/api/forget", strings.NewReader("{}"))
	w := httptest.NewRecorder()
	g.handler().ServeHTTP(w, r)
	if w.Code != http.StatusForbidden {
		t.Fatal("another site could change something")
	}
}

func TestItemsAndRun(t *testing.T) {
	g, _ := newGame(t)
	kindsOf := map[string]int{}
	for _, r := range g.content.Rows["items"] {
		kindsOf[Row2(r).str("animation")+" / "+Row2(r).str("effect")]++
	}
	t.Log(kindsOf)
	n := Ninja{Name: "A", Level: 20, XP: xpFor(20), Rank: 1, Weapon: "wpn1", Clothes: "set1", Hair: "hair_01_0", Jutsu: []string{firstJutsu}, Items: map[string]int{"item1": 2, "item2": 2, "item3": 1, "item4": 1}}
	f, err := g.rules.fight(n, []string{"enemy5"}, "normal", 3)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"item2", "item3", "item4"} {
		l, err := f.act("item", id, 0)
		t.Log(id, g.content.Rows["items"][id]["name"], err, f.used, f.over)
		for _, s := range l {
			if s.What == "word" || s.What == "info" || s.What == "play" && s.Who == 1 {
				t.Log("   ", s.At, s.What, s.Who, s.Kind, s.Text)
			}
		}
	}
	for i := 0; i < 12 && f.over == ""; i++ {
		if _, err := f.act("run", "", 0); err != nil {
			t.Fatal(err)
		}
	}
	if f.over != "fled" && f.over != "lost" {
		t.Fatal("still there")
	}
	t.Log(f.over, f.used)
}
