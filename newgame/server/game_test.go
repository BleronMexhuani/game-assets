package main

import (
	"bytes"
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func content(t *testing.T) *Content {
	t.Helper()
	dir := t.TempDir()
	if err := os.CopyFS(filepath.Join(dir, "base"), os.DirFS("../content/base")); err != nil {
		t.Fatal(err)
	}
	c, err := LoadContent(dir, "")
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// a ninja of a level with what it could have: jutsu and weapon in the middle of what the shops sell up to this level
func typical(c *Content, level int) *Player {
	p := &Player{ID: "1", Name: "Test", Level: level}
	p.fill()
	best := []Jutsu{}
	for _, k := range sortedKeys(c.Jutsu) {
		if j := c.Jutsu[k]; j.Shop && j.Level <= level && j.Damage > 0 && j.Damage <= 14*float64(level)+20 {
			best = append(best, j)
		}
	}
	for i := 1; i < len(best); i++ {
		for k := i; k > 0 && best[k].Level > best[k-1].Level; k-- {
			best[k], best[k-1] = best[k-1], best[k]
		}
	}
	for _, j := range best[:min(len(best), 8)] {
		p.Equip.Jutsu = append(p.Equip.Jutsu, j.ID)
	}
	for _, g := range c.sorted("weapons", func(g Gear) bool { return g.Shop && g.Level <= level && g.Damage < 8*float64(level)+30 }) {
		p.Equip.Weapon = g.ID
	}
	return p
}
func play(t *testing.T, c *Content, p *Player, enemy string, seed int64) *Battle {
	t.Helper()
	b, err := NewBattle(c, p, []string{enemy}, "arena", "", seed)
	if err != nil {
		t.Fatal(err)
	}
	for n := 0; n < 400 && !b.Over; n++ {
		me, act, id := b.Fighters[0], "attack", ""
		for _, k := range p.Equip.Jutsu {
			if j := c.Jutsu[k]; me.Cooldown[k] == 0 && me.CP >= b.cost(j) && !me.has("seal") && (id == "" || j.Damage > c.Jutsu[id].Damage) {
				act, id = "jutsu", k
			}
		}
		if act == "attack" && me.CP < me.MaxCP*.3 {
			act = "charge"
		}
		l, err := b.Act(act, id, 1)
		if err != nil {
			t.Fatalf("%s with %s %s: %v", enemy, act, id, err)
		}
		if len(l) == 0 {
			t.Fatal("nothing happened")
		}
		for i, f := range b.Fighters {
			if f.HP < 0 || f.HP > f.MaxHP || f.CP < 0 || f.CP > f.MaxCP || math.IsNaN(f.HP) || math.IsNaN(f.CP) {
				t.Fatalf("%s: fighter %d has %v of %v HP, %v of %v CP", enemy, i, f.HP, f.MaxHP, f.CP, f.MaxCP)
			}
			for _, x := range f.Buffs {
				if !x.Always && x.Turns <= 0 {
					t.Fatalf("effect without turns: %+v", x)
				}
			}
		}
	}
	if !b.Over {
		t.Errorf("the fight with %s does not end", enemy)
	}
	return b
}

func TestEveryEnemyCanBeFought(t *testing.T) {
	c := content(t)
	won, all, hard := map[bool]int{}, map[bool]int{}, map[int][3]int{}
	for _, id := range sortedKeys(c.Enemies) {
		e := c.Enemies[id]
		p, w, rounds := typical(c, e.Level), 0, 0
		for s := int64(0); s < 10; s++ {
			b := play(t, c, p, id, s)
			rounds += b.Round
			if b.Win {
				w++
			}
		}
		won[e.Boss] += w
		all[e.Boss] += 10
		h := hard[e.Level/10]
		hard[e.Level/10] = [3]int{h[0] + w, h[1] + 10, h[2] + rounds}
	}
	for i := 0; i < 10; i++ {
		if h := hard[i]; h[1] > 0 {
			t.Logf("level %2d-: won %3d%% of %4d, %.1f rounds", i*10, 100*h[0]/h[1], h[1], float64(h[2])/float64(h[1]))
		}
	}
	a, b := 100*won[false]/all[false], 100*won[true]/all[true]
	t.Logf("won against normal enemies %d%%, bosses %d%%", a, b)
	if a < 75 || a > 99 || b < 25 || b > 90 {
		t.Error("the fights are out of balance")
	}
}
func TestEveryJutsuWorks(t *testing.T) {
	c := content(t)
	for id, j := range c.Jutsu {
		p := &Player{ID: "1", Level: 80, Equip: Equip{Jutsu: []string{id}}}
		p.fill()
		b, _ := NewBattle(c, p, []string{"enemy1"}, "arena", "", 3)
		b.Fighters[1].HP, b.Fighters[1].MaxHP = 1e6, 1e6
		l, err := b.Act("jutsu", id, 1)
		if err != nil || l[0].Jutsu != id {
			t.Errorf("%s: %v", id, err)
		}
		if _, err := b.Act("jutsu", id, 1); j.Cooldown > 0 && err == nil && !b.Over && !b.Fighters[0].has("stun") && b.Fighters[0].Cooldown[id] == 0 {
			t.Errorf("%s has no cooldown", id)
		}
	}
	for _, kind := range []string{"weapons", "backs"} {
		for id := range c.Gear[kind] {
			p := &Player{ID: "1", Level: 80, Equip: Equip{Weapon: id}}
			if kind == "backs" {
				p.Equip = Equip{Back: id}
			}
			p.fill()
			if b, err := NewBattle(c, p, []string{"enemy1"}, "arena", "", 3); err != nil || b.Fighters[0].MaxHP > 3260*2 {
				t.Errorf("%s: %v", id, err)
			} else if _, err = b.Act("attack", "", 1); err != nil {
				t.Errorf("%s: %v", id, err)
			}
		}
	}
}
func TestRules(t *testing.T) {
	c := content(t)
	one := 100.0
	turns := 3
	c.Rules["t"] = Rule{ID: "t", Do: [][2]string{{"stun", "target"}}}
	c.Jutsu["x"] = Jutsu{ID: "x", CP: 10, Cooldown: 4, Effects: []Effect{{Type: "t", Amount: &one, Turns: &turns}}}
	p := &Player{ID: "1", Level: 20, Equip: Equip{Jutsu: []string{"x"}}}
	p.fill()
	b, _ := NewBattle(c, p, []string{"enemy1"}, "arena", "", 1)
	b.Fighters[1].HP, b.Fighters[1].MaxHP = 1e6, 1e6
	hp := b.Fighters[0].HP
	if _, err := b.Act("jutsu", "x", 1); err != nil {
		t.Fatal(err)
	}
	if _, err := b.Act("jutsu", "x", 1); err == nil {
		t.Error("a jutsu was used again at once")
	}
	if b.Act("attack", "", 1); b.Fighters[0].HP != hp {
		t.Error("a stunned enemy attacked")
	}
	n := 0
	for ; b.Fighters[0].HP == hp && n < 30; n++ {
		b.Act("attack", "", 1)
	}
	if n >= 30 {
		t.Error("the stun never ends")
	}
	if _, err := b.Act("jutsu", "skill1", 1); err == nil {
		t.Error("a jutsu that is not ready was used")
	}
	b.Act("run", "", 1)
	if _, err := b.Act("attack", "", 1); !b.Over || b.Win || err == nil {
		t.Error("running away does not end the fight")
	}
}
func TestLevels(t *testing.T) {
	p := &Player{Level: 1}
	if up := p.gain(defaults, 10+80+5); up != 2 || p.Level != 3 || p.XP != 5 {
		t.Errorf("%d levels, now %d with %d", up, p.Level, p.XP)
	}
	p = &Player{Level: 99}
	if p.gain(defaults, 1<<50); p.Level != 100 || p.XP != 0 {
		t.Error("the highest level is not kept")
	}
}

type client struct {
	t *testing.T
	h http.Handler
}

func (c client) post(do string, body any, ok bool) Row {
	c.t.Helper()
	b, _ := json.Marshal(body)
	r := httptest.NewRequest("POST", "http://127.0.0.1:8100/api/"+do, bytes.NewReader(b))
	r.Header.Set("X-Game", "1")
	w := httptest.NewRecorder()
	c.h.ServeHTTP(w, r)
	if (w.Code == 200) != ok {
		c.t.Fatalf("%s %s: %d %s", do, b, w.Code, w.Body)
	}
	var o Row
	_ = json.Unmarshal(w.Body.Bytes(), &o)
	return o
}
func game(t *testing.T) (*Game, client, string) {
	dir := t.TempDir()
	root := filepath.Join(dir, "newgame")
	if err := os.CopyFS(filepath.Join(root, "content", "base"), os.DirFS("../content/base")); err != nil {
		t.Fatal(err)
	}
	g, err := NewGame(root, filepath.Join(root, "content"), filepath.Join(root, "save"))
	if err != nil {
		t.Fatal(err)
	}
	return g, client{t, g.handler()}, root
}

func TestWholeGame(t *testing.T) {
	g, c, root := game(t)
	p := c.post("create", Row{"name": "Kira", "gender": 1, "hair": "01_1"}, true)
	c.post("create", Row{"name": "x", "gender": 1, "hair": "01_1"}, false)
	c.post("create", Row{"name": "Kira", "gender": 1, "hair": "01_0"}, false)
	id := p["id"].(string)
	// the shop
	c.post("buy", Row{"player": id, "kind": "jutsu", "id": "skill813"}, false)
	own := g.players.All[id].Owned["jutsu"][0]
	other := map[string]string{"skill1": "skill9", "skill9": "skill10", "skill10": "skill1"}[own]
	if other == "" {
		other = "skill10"
	}
	c.post("wear", Row{"player": id, "kind": "jutsu", "id": other}, false)
	p = c.post("buy", Row{"player": id, "kind": "jutsu", "id": other}, true)
	if p["gold"].(float64) != 400 {
		t.Error("gold after buying:", p["gold"])
	}
	c.post("buy", Row{"player": id, "kind": "jutsu", "id": other}, false)
	c.post("wear", Row{"player": id, "kind": "jutsu", "id": other}, true)
	// the administrator: a new enemy, an event with it, and a gift
	c.post("change", Row{"kind": "enemies", "id": "mine", "row": Row{"name": "Mine", "level": 1, "hp": 1, "gold": 7, "xp": 30, "asset": "ene_01", "clip": "Ene_01", "attacks": []Row{{"name": "a", "anim": "attack_03", "damage": 1}}}}, true)
	c.post("change", Row{"kind": "enemies", "id": "bad", "row": Row{"name": "Bad", "level": 1, "hp": 1, "asset": "ene_01"}}, false)
	c.post("change", Row{"kind": "jutsu", "id": "bad", "row": Row{"name": "Bad", "level": 1, "damage": "many", "asset": "skill_01"}}, false)
	c.post("change", Row{"kind": "events", "id": "e", "row": Row{"name": "E", "on": true, "fights": []string{"mine", "mine"}, "gold": 1000, "token": 3, "gifts": []string{"weapons/wpn5"}}}, true)
	for i := 0; i < 2; i++ {
		c.post("fight", Row{"player": id, "event": "e"}, true)
		c.post("wear", Row{"player": id, "kind": "jutsu", "id": other}, false) // not during a fight
		for n := 0; ; n++ {
			o := c.post("act", Row{"player": id, "action": "attack", "target": 1}, true)
			if o["battle"].(Row)["over"] == true {
				if o["battle"].(Row)["win"] != true {
					t.Fatal("lost against one HP")
				}
				break
			}
			if n > 20 {
				t.Fatal("no end")
			}
		}
	}
	x := g.players.All[id]
	if x.Gold != 400+7+7+1000 || x.Token != 3 || x.Owned["weapons"][len(x.Owned["weapons"])-1] != "wpn5" || x.Level < 2 || x.Wins["mine"] != 2 {
		t.Errorf("after the event: %+v", x)
	}
	c.post("fight", Row{"player": id, "event": "e"}, false)
	c.post("act", Row{"player": id, "action": "attack"}, false)
	// taking a change back
	c.post("change", Row{"kind": "jutsu", "id": "skill1", "row": Row{"name": "Other", "level": 1, "damage": 5, "asset": "skill_01"}}, true)
	if g.content.Jutsu["skill1"].Name != "Other" {
		t.Error("the change is not in the game")
	}
	c.post("change", Row{"kind": "jutsu", "id": "skill9"}, true)
	if _, there := g.content.Jutsu["skill9"]; there {
		t.Error("the removed jutsu is still there")
	}
	// a restart keeps everything
	h, err := NewGame(root, filepath.Join(root, "content"), filepath.Join(root, "save"))
	if err != nil {
		t.Fatal(err)
	}
	if h.players.All[id].Gold != x.Gold || h.content.Jutsu["skill1"].Name != "Other" {
		t.Error("lost after a restart")
	}
	c.post("restore", Row{"kind": "jutsu", "id": "skill1"}, true)
	c.post("restore", Row{"kind": "jutsu", "id": "skill9"}, true)
	if g.content.Jutsu["skill1"].Name != "Lightning Edge" || g.content.Jutsu["skill9"].Name == "" {
		t.Error("the original did not come back")
	}
	c.post("give", Row{"player": id, "kind": "clothes", "id": "*"}, true)
	for _, k := range x.Owned["clothes"] {
		if !g.content.Gear["clothes"][k].fits(1) {
			t.Error("clothes for a boy:", k)
			break
		}
	}
	s := defaults
	s.EverythingFree = true
	c.post("settings", Row{"settings": s}, true)
	c.post("buy", Row{"player": id, "kind": "jutsu", "id": "skill813"}, true)
	s.MaxLevel = 0
	c.post("settings", Row{"settings": s}, false)
	c.post("forget", Row{"player": id}, true)
	c.post("wear", Row{"player": id, "kind": "backs"}, false)
}
func TestOnlyThisPage(t *testing.T) {
	_, c, _ := game(t)
	for _, v := range [][3]string{{"POST", "http://127.0.0.1:8100/api/create", ""}, {"GET", "http://evil.example/api/players", ""}, {"GET", "http://127.0.0.1:8100/assets/../save/players.json", ""}, {"GET", "http://127.0.0.1:8100/assets/skills/..%2f..%2fx.json", ""}} {
		w := httptest.NewRecorder()
		c.h.ServeHTTP(w, httptest.NewRequest(v[0], v[1], strings.NewReader("{}")))
		if w.Code == 200 {
			t.Errorf("%v was answered", v)
		}
	}
}
func TestDamagedSave(t *testing.T) {
	_, _, root := game(t)
	f := filepath.Join(root, "save", "players.json")
	_ = os.WriteFile(f, []byte("{ half"), 0o644)
	if _, err := NewGame(root, filepath.Join(root, "content"), filepath.Join(root, "save")); err == nil {
		t.Error("a damaged save was replaced without a word")
	}
}
func TestOldPlayers(t *testing.T) {
	c := content(t)
	f := "../../save/start.json"
	if !exists(f) {
		t.Skip("no old save")
	}
	for _, p := range importOld(f, c) {
		t.Logf("%s level %d: %d jutsu, %d weapons, %d clothes, %d backs, %d hair; wears %+v", p.Name, p.Level, len(p.Owned["jutsu"]), len(p.Owned["weapons"]), len(p.Owned["clothes"]), len(p.Owned["backs"]), len(p.Owned["hair"]), p.Equip)
		if p.Level > 10 && (len(p.Owned["jutsu"]) < 50 || len(p.Owned["hair"]) < 2 || len(p.Equip.Jutsu) == 0) {
			t.Error("things are missing")
		}
	}
}
