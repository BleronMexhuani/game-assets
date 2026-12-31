package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
)

// The content of the game: jutsu, enemies, gear, items, events and the settings. The originals come from the old tables (tables.go).
// What the administrator changes is kept apart in content/changes.json and laid over them, so every change can be taken back.

type Row = map[string]any

// Event is a page in the village made by the administrator: a text, fights and a gift for the one who wins them all.
type Event struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Text    string   `json:"text"`
	On      bool     `json:"on"`
	From    string   `json:"from"`
	Until   string   `json:"until"`
	Scene   string   `json:"scene"`
	Fights  []string `json:"fights"` // enemies; "a+b" is a fight against two
	Gold    int      `json:"gold"`
	Token   int      `json:"token"`
	XP      int      `json:"xp"`
	Gifts   []string `json:"gifts"` // "weapons/wpn12"
	Repeats bool     `json:"repeats"`
}

// Settings are the switches of the whole game. Everything at 100 is the original game.
type Settings struct {
	GameName       string  `json:"gameName"`
	Mode           string  `json:"mode"` // normal, real (you cannot be hurt), easy (one hit kills); empty = as in ninja-saga-offline/fights.txt
	XPRate         float64 `json:"xpRate"`
	GoldRate       float64 `json:"goldRate"`
	EnemyHP        float64 `json:"enemyHp"`
	EnemyDamage    float64 `json:"enemyDamage"`
	MaxLevel       int     `json:"maxLevel"`
	JutsuSlots     int     `json:"jutsuSlots"`
	EverythingFree bool    `json:"everythingFree"`
	LevelCaps      bool    `json:"levelCaps"` // the exams of the old game: level 20, 40, 60 and 80
}

var defaults = Settings{GameName: "Ninja Saga", XPRate: 100, GoldRate: 100, EnemyHP: 100, EnemyDamage: 100, MaxLevel: 100, JutsuSlots: 8, LevelCaps: true}

var kinds = []string{"jutsu", "enemies", "weapons", "clothes", "backs", "accessories", "items", "pets", "hair", "events"}
var idForm = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,60}$`)
var assetForm = regexp.MustCompile(`^[\w-]{1,80}$`)

type Content struct {
	mu       sync.RWMutex
	dir      string
	mods     string // hairstyles and jutsu made in the studio
	fights   string // the file with the difficulty of the old game
	stamp    string
	rules    *rules
	base     map[string]map[string]Row
	changes  map[string]map[string]Row // nil row = taken out of the game
	settings Settings
	version  int
	packed   []byte
	Rows     map[string]map[string]Row
	Events   map[string]Event
	words    map[string]string // what an effect does
	missions map[string]Row
}

func readJSON(file string, v any) error {
	b, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	return json.Unmarshal([]byte(strings.TrimPrefix(string(b), "\ufeff")), v)
}

// writeJSON never leaves a half written file: the old one stays until the new one is complete, and one copy is kept.
func writeJSON(file string, v any) error {
	b, err := json.MarshalIndent(v, "", " ")
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		return err
	}
	if err = os.WriteFile(file+".new", b, 0o644); err != nil {
		return err
	}
	if old, e := os.ReadFile(file); e == nil {
		_ = os.WriteFile(file+".bak", old, 0o644)
	}
	return os.Rename(file+".new", file)
}

func LoadContent(dir, repo string, r *rules) (*Content, error) {
	c := &Content{dir: dir, mods: filepath.Join(repo, "mods"), fights: filepath.Join(repo, "ninja-saga-offline", "fights.txt"), rules: r, changes: map[string]map[string]Row{}, settings: defaults, words: map[string]string{}}
	var err error
	if c.base, err = r.base(); err != nil {
		return nil, err
	}
	hair := map[string]Row{}
	if err = readJSON(filepath.Join(dir, "base", "hair.json"), &hair); err != nil {
		return nil, fmt.Errorf("hair: %w", err)
	}
	c.missions = r.missions()
	c.base["hair"], c.base["events"] = hair, map[string]Row{}
	if err := readJSON(filepath.Join(dir, "changes.json"), &c.changes); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("changes.json: %w", err)
	}
	if err := readJSON(filepath.Join(dir, "settings.json"), &c.settings); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("settings.json: %w", err)
	}
	return c, c.build()
}

// mode is how hard fights are
func (c *Content) mode() string {
	m := c.settings.Mode
	if m == "" {
		b, _ := os.ReadFile(c.fights)
		m = strings.ToLower(strings.TrimSpace(strings.TrimPrefix(string(b), "\ufeff")))
	}
	if m != "easy" && m != "real" {
		m = "normal"
	}
	return m
}

func (c *Content) merged(kind string) map[string]Row {
	out := make(map[string]Row, len(c.base[kind]))
	for id, r := range c.base[kind] {
		out[id] = r
	}
	for id, r := range c.studio(kind) {
		out[id] = r
	}
	for id, r := range c.changes[kind] {
		if r == nil {
			delete(out, id)
		} else {
			out[id] = r
		}
	}
	return out
}
func as[T any](rows any) (T, error) {
	var v T
	b, err := json.Marshal(rows)
	if err == nil {
		err = json.Unmarshal(b, &v)
	}
	return v, err
}

func (r Row2) str(k string) string { s, _ := r[k].(string); return s }
func (r Row2) num(k string) float64 {
	switch v := r[k].(type) {
	case float64:
		return v
	case int:
		return float64(v)
	}
	return 0
}
func (r Row2) int(k string) int     { return int(r.num(k)) }
func (r Row2) yes(k string) bool    { b, _ := r[k].(bool); return b }
func (r Row2) fits(gender int) bool { g := r.int("gender"); return g == 2 || g == gender }

// Row2 reads a row with the kind of value one expects
type Row2 Row

func (c *Content) row(kind, id string) (Row2, bool) { r, ok := c.Rows[kind][id]; return Row2(r), ok }

// build lays the changes over the originals and packs what the page needs
func (c *Content) build() (err error) {
	rows, all := map[string]map[string]Row{}, Row{}
	for _, k := range kinds {
		rows[k] = c.merged(k)
		all[k] = rows[k]
	}
	ev, err := as[map[string]Event](rows["events"])
	if err != nil {
		return fmt.Errorf("events: %w", err)
	}
	fresh := []string{}
	learn := func(x any) {
		l, _ := x.([]any)
		for _, e := range l {
			if m, ok := e.(map[string]any); ok {
				t, _ := m["type"].(string)
				if _, ok := c.words[t]; !ok && t != "" {
					c.words[t] = ""
					fresh = append(fresh, t)
				}
			}
		}
	}
	c.rules.mu.Lock()
	for _, k := range []string{"jutsu", "weapons", "backs", "accessories", "enemies"} {
		for _, r := range rows[k] {
			learn(r["effects"])
			if l, ok := r["attacks"].([]any); ok {
				for _, a := range l {
					if m, ok := a.(map[string]any); ok {
						learn(m["effects"])
					}
				}
			}
		}
	}
	noName := regexp.MustCompile(`^EFFECT\d+$`)
	if len(fresh) > 0 {
		for t, n := range c.rules.effectNames(fresh) {
			c.words[t] = noName.ReplaceAllString(n, "")
		}
	}
	c.rules.mu.Unlock()
	c.Rows, c.Events = rows, ev
	c.version++
	s := c.settings
	s.Mode = c.mode()
	all["settings"], all["version"], all["effects"], all["chosenMode"] = s, c.version, c.words, c.settings.Mode
	all["missions"] = c.missions
	c.packed, err = json.Marshal(all)
	return err
}

// raw is the row for the fights when it is not the original one: changed by the administrator, new, or made in the studio
func (c *Content) raw(table, id string) any {
	kind := ""
	for k, t := range tableOf {
		if t == table {
			kind = k
		}
	}
	scaled := kind == "enemies" && (c.settings.EnemyHP != 100 || c.settings.EnemyDamage != 100)
	row, ok := c.Rows[kind][id]
	_, orig := c.base[kind][id]
	if kind == "" || !ok {
		return nil
	}
	changed := c.changes[kind][id] != nil || !orig
	if !changed && !scaled {
		return nil
	}
	from := id
	if !orig { // a new row begins as a copy of the one it was made from
		from, _ = row["from"].(string)
	}
	src, _ := c.rules.tables[table].m[strings.TrimSuffix(from, "f")].(*object)
	if src == nil {
		for _, k := range c.rules.tables[table].keys {
			if o, ok := c.rules.tables[table].m[k].(*object); ok && o != nil {
				src = o
				break
			}
		}
	}
	o := copyOf(src).(*object)
	if changed {
		apply(kind, o, row)
	}
	o.put("id", id)
	if kind == "jutsu" {
		o.put("dbid", float64(number(id)))
	}
	if kind == "enemies" && changed {
		if n := Row2(row).str("name"); n != clean(toStr(src.get("name"))) {
			o.put("ownName", n)
		}
		for k, own := range map[string]string{"gold": "ownGold", "xp": "ownXP"} {
			if v := Row2(row).num(k); v != src.num(k) {
				o.put(own, v)
			}
		}
	}
	if scaled {
		scale := func(l any, by float64) {
			if o, ok := l.(*object); ok && o != nil {
				for _, p := range o.arr {
					if q, ok := p.(*object); ok && q != nil {
						for _, k := range []string{"x", "y", "z"} {
							q.put(k, toNum(q.get(k))*by/100)
						}
					}
				}
			}
		}
		scale(o.get("max_hp"), c.settings.EnemyHP)
		if l, ok := o.get("skill").(*object); ok && l != nil {
			for _, s := range l.arr {
				scale(s.(*object).get("damage"), c.settings.EnemyDamage)
			}
		}
	}
	return o
}

// Change checks one row, stores it and makes it part of the game at once. A nil row takes it out, back = true restores the original.
func (c *Content) Change(kind, id string, row Row, back bool) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, ok := c.base[kind]; !ok {
		return errors.New("unknown kind")
	}
	if !idForm.MatchString(id) {
		return errors.New("the id may have letters, digits, - and _")
	}
	if row != nil {
		row["id"] = id
		if err := check(kind, row); err != nil {
			return err
		}
	}
	old, had := c.changes[kind][id]
	if c.changes[kind] == nil {
		c.changes[kind] = map[string]Row{}
	}
	if back {
		delete(c.changes[kind], id)
	} else {
		c.changes[kind][id] = row
	}
	err := c.build()
	if err == nil {
		err = writeJSON(filepath.Join(c.dir, "changes.json"), c.changes)
	}
	if err != nil { // put it back the way it was
		if had {
			c.changes[kind][id] = old
		} else {
			delete(c.changes[kind], id)
		}
		_ = c.build()
	}
	return err
}

func between(v float64, lo, hi float64, what string) error {
	if v < lo || v > hi || v != v {
		return fmt.Errorf("%s must be from %g to %g", what, lo, hi)
	}
	return nil
}
func first(errs ...error) error {
	for _, e := range errs {
		if e != nil {
			return e
		}
	}
	return nil
}

func checkEffects(x any) error {
	if x == nil {
		return nil
	}
	l, ok := x.([]any)
	if !ok || len(l) > 20 {
		return errors.New("the effects cannot be read")
	}
	for _, e := range l {
		m, ok := e.(map[string]any)
		if !ok {
			return errors.New("an effect cannot be read")
		}
		if t, _ := m["type"].(string); t == "" || len(t) > 80 {
			return errors.New("choose what the effect does")
		}
		r := Row2(m)
		if err := first(between(r.num("amount"), -1e6, 1e6, "the strength of an effect"), between(r.num("duration"), 0, 99, "the turns of an effect"), between(r.num("chance"), 0, 100, "the chance of an effect")); err != nil {
			return err
		}
	}
	return nil
}

func check(kind string, row Row) error {
	r := Row2(row)
	if n := strings.TrimSpace(r.str("name")); n == "" || len(n) > 120 {
		return errors.New("a name is needed")
	}
	if kind != "events" && kind != "hair" && !assetForm.MatchString(r.str("asset")) {
		return errors.New("choose a picture (asset)")
	}
	for _, k := range []string{"level", "damage", "cp", "cooldown", "gold", "token", "xp", "agility", "dodge", "critical", "amount", "duration", "minLevel", "maxLevel"} {
		if v, ok := row[k]; ok && v != nil && !(kind == "enemies" && curves[k] != "") {
			if _, isNum := v.(float64); !isNum {
				return fmt.Errorf("%s must be a number", k)
			}
			if err := between(r.num(k), 0, map[bool]float64{true: 999, false: 1e9}[strings.Contains(strings.ToLower(k), "level") || k == "cooldown"], k); err != nil {
				return err
			}
		}
	}
	if err := checkEffects(row["effects"]); err != nil {
		return err
	}
	switch kind {
	case "enemies":
		if r.str("clip") == "" {
			return errors.New("the name of the animation (clip) is needed")
		}
		for k := range curves {
			if v, ok := row[k]; ok && v != nil {
				if _, ok := v.(map[string]any); !ok {
					return fmt.Errorf("%s cannot be read", k)
				}
			}
		}
		if v, ok := row["attacks"]; ok && v != nil {
			l, ok := v.([]any)
			if !ok || len(l) == 0 || len(l) > 40 {
				return errors.New("an enemy needs at least one attack")
			}
			for _, x := range l {
				m, ok := x.(map[string]any)
				if !ok {
					return errors.New("an attack cannot be read")
				}
				if err := checkEffects(m["effects"]); err != nil {
					return err
				}
			}
			if h, ok := row["hp"].(map[string]any); !ok || Row2(h).num("x")+Row2(h).num("y")*100+Row2(h).num("z")*1e4 < 1 {
				return errors.New("an enemy needs HP")
			}
		}
	case "events":
		e, err := as[Event](row)
		return first(err, between(float64(e.Gold), 0, 1e9, "gold"), between(float64(e.Token), 0, 1e9, "tokens"), between(float64(e.XP), 0, 1e9, "xp"), between(float64(len(e.Fights)), 1, 20, "the number of fights"))
	}
	return nil
}

func (c *Content) SetSettings(s Settings) error {
	if err := first(between(s.XPRate, 0, 100000, "xp rate"), between(s.GoldRate, 0, 100000, "gold rate"), between(float64(s.MaxLevel), 1, 100, "highest level"), between(s.EnemyHP, 1, 10000, "enemy hp"), between(s.EnemyDamage, 0, 10000, "enemy damage"), between(float64(s.JutsuSlots), 1, 8, "jutsu slots")); err != nil {
		return err
	}
	if s.Mode != "" && s.Mode != "normal" && s.Mode != "real" && s.Mode != "easy" {
		return errors.New("unknown difficulty")
	}
	if strings.TrimSpace(s.GameName) == "" || len(s.GameName) > 60 {
		return errors.New("the game needs a name")
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	old := c.settings
	c.settings = s
	err := c.build()
	if err == nil {
		err = writeJSON(filepath.Join(c.dir, "settings.json"), s)
	}
	if err != nil {
		c.settings = old
		_ = c.build()
	}
	return err
}

// Changed lists what the administrator has touched.
func (c *Content) Changed() map[string]map[string]string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	out := map[string]map[string]string{}
	for k, m := range c.changes {
		out[k] = map[string]string{}
		for id, r := range m {
			_, orig := c.base[k][id]
			out[k][id] = map[bool]string{true: "changed", false: "new"}[orig]
			if r == nil {
				out[k][id] = "removed"
			}
		}
	}
	return out
}
func sortedKeys[V any](m map[string]V) []string {
	k := make([]string, 0, len(m))
	for s := range m {
		k = append(k, s)
	}
	sort.Strings(k)
	return k
}

// studio gives the rows of what was made in the studio (folder mods), so it can be used here too.
func (c *Content) studio(kind string) map[string]Row {
	o := map[string]Row{}
	if c.mods == "" || kind != "hair" && kind != "jutsu" {
		return o
	}
	files, _ := filepath.Glob(filepath.Join(c.mods, kind, "*.json"))
	for _, f := range files {
		var r Row
		if readJSON(f, &r) != nil {
			continue
		}
		file := strings.TrimSuffix(filepath.Base(f), ".json")
		if kind == "hair" {
			o[file] = Row{"id": file, "name": r["name"], "gender": r["gender"], "gold": 0, "token": 0, "shop": true, "studio": true}
			continue
		}
		from := fmt.Sprint(r["from"])
		row := Row{}
		for k, v := range c.base["jutsu"]["skill"+from] { // everything the studio does not say comes from the jutsu it was made from
			row[k] = v
		}
		for _, k := range []string{"name", "damage", "cp", "cooldown", "level", "description", "look"} {
			if v, ok := r[k]; ok && v != nil {
				row[k] = v
			}
		}
		row["id"], row["from"], row["gold"], row["token"], row["shop"], row["studio"] = "skill"+file, "skill"+from, 0.0, r["crystal"], true, true
		if row["token"] == nil {
			row["token"] = 0.0
		}
		if row["asset"] == nil || row["name"] == nil {
			continue
		}
		o["skill"+file] = row
	}
	return o
}

// Refresh builds the content again when something was made or removed in the studio, or the difficulty of the old game changed.
func (c *Content) Refresh() {
	stamp := c.mode()
	for _, k := range []string{"hair", "jutsu"} {
		files, _ := filepath.Glob(filepath.Join(c.mods, k, "*.json"))
		for _, f := range files {
			if i, e := os.Stat(f); e == nil {
				stamp += f + i.ModTime().String()
			}
		}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if stamp != c.stamp {
		c.stamp = stamp
		_ = c.build()
	}
}
