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

// The content of the game: jutsu, enemies, gear, events and the rules. The tables in content/base come from the converter.
// What the administrator changes is kept apart in content/changes.json and laid over them, so every change can be taken back.

type Effect struct {
	Type   string   `json:"type"`
	Amount *float64 `json:"amount,omitempty"`
	Turns  *int     `json:"turns,omitempty"`
	Chance float64  `json:"chance,omitempty"`
}
type Jutsu struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Type        string          `json:"type"`
	Level       int             `json:"level"`
	Damage      float64         `json:"damage"`
	CP          float64         `json:"cp"`
	Cooldown    int             `json:"cooldown"`
	Gold        int             `json:"gold"`
	Token       int             `json:"token"`
	Shop        bool            `json:"shop"`
	Move        string          `json:"move"`
	Asset       string          `json:"asset"`
	Description string          `json:"description"`
	Effects     []Effect        `json:"effects"`
	Look        json.RawMessage `json:"look,omitempty"`
}
type Gear struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Level       int      `json:"level"`
	Gold        int      `json:"gold"`
	Token       int      `json:"token"`
	Shop        bool     `json:"shop"`
	Rarity      int      `json:"rarity"`
	Asset       string   `json:"asset"`
	Description string   `json:"description"`
	Damage      float64  `json:"damage"`
	Move        string   `json:"move"`
	Gender      int      `json:"gender"`
	Old         string   `json:"old,omitempty"` // its number in the old game
	Effects     []Effect `json:"effects"`
}
type Attack struct {
	Name     string   `json:"name"`
	Anim     string   `json:"anim"`
	Damage   float64  `json:"damage"`
	Cooldown int      `json:"cooldown"`
	Priority float64  `json:"priority"`
	Self     bool     `json:"self"`
	Move     string   `json:"move"`
	Effects  []Effect `json:"effects"`
}
type Enemy struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Level   int      `json:"level"`
	Boss    bool     `json:"boss"`
	HP      float64  `json:"hp"`
	Speed   float64  `json:"speed"`
	Gold    int      `json:"gold"`
	XP      int      `json:"xp"`
	Asset   string   `json:"asset"`
	Clip    string   `json:"clip"`
	Attacks []Attack `json:"attacks"`
}
type Rule struct {
	ID   string      `json:"id"`
	Do   [][2]string `json:"do"`
	Flat bool        `json:"flat"`
}

// Event is a page in the village made by the administrator: a text, fights and a gift for the one who wins them all.
type Event struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Text    string   `json:"text"`
	On      bool     `json:"on"`
	From    string   `json:"from"`
	Until   string   `json:"until"`
	Scene   string   `json:"scene"`
	Fights  []string `json:"fights"`
	Gold    int      `json:"gold"`
	Token   int      `json:"token"`
	XP      int      `json:"xp"`
	Gifts   []string `json:"gifts"`
	Repeats bool     `json:"repeats"`
}

// Settings are the rules of the whole game.
type Settings struct {
	GameName       string  `json:"gameName"`
	XPRate         float64 `json:"xpRate"`
	GoldRate       float64 `json:"goldRate"`
	XPBase         float64 `json:"xpBase"`
	XPPower        float64 `json:"xpPower"`
	MaxLevel       int     `json:"maxLevel"`
	HPBase         float64 `json:"hpBase"`
	HPLevel        float64 `json:"hpLevel"`
	PowerLevel     float64 `json:"powerLevel"`
	EnemyHP        float64 `json:"enemyHp"`
	EnemyDamage    float64 `json:"enemyDamage"`
	Critical       float64 `json:"critical"`
	Dodge          float64 `json:"dodge"`
	ChargeCP       float64 `json:"chargeCp"`
	JutsuSlots     int     `json:"jutsuSlots"`
	EverythingFree bool    `json:"everythingFree"`
}

var defaults = Settings{GameName: "Ninja Saga", XPRate: 100, GoldRate: 100, XPBase: 10, XPPower: 3, MaxLevel: 100, HPBase: 60, HPLevel: 40, PowerLevel: 1, EnemyHP: 100, EnemyDamage: 100, Critical: 5, Dodge: 5, ChargeCP: 25, JutsuSlots: 8}

type Row = map[string]any

var kinds = []string{"jutsu", "enemies", "weapons", "clothes", "backs", "hair", "effects", "events"}
var idForm = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,60}$`)
var assetForm = regexp.MustCompile(`^[\w-]{1,80}$`)

type Content struct {
	mu       sync.RWMutex
	dir      string
	mods     string // hairstyles and jutsu made in the studio
	stamp    string
	base     map[string]map[string]Row
	changes  map[string]map[string]Row // nil row = taken out of the game
	settings Settings
	version  int
	packed   []byte
	Jutsu    map[string]Jutsu
	Enemies  map[string]Enemy
	Gear     map[string]map[string]Gear
	Rules    map[string]Rule
	Events   map[string]Event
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

func LoadContent(dir, mods string) (*Content, error) {
	c := &Content{dir: dir, mods: mods, base: map[string]map[string]Row{}, changes: map[string]map[string]Row{}, settings: defaults}
	for _, k := range kinds {
		rows := map[string]Row{}
		if err := readJSON(filepath.Join(dir, "base", k+".json"), &rows); err != nil && !(k == "events" && errors.Is(err, os.ErrNotExist)) {
			return nil, fmt.Errorf("%s: %w", k, err)
		}
		c.base[k] = rows
	}
	if err := readJSON(filepath.Join(dir, "changes.json"), &c.changes); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("changes.json: %w", err)
	}
	if err := readJSON(filepath.Join(dir, "settings.json"), &c.settings); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("settings.json: %w", err)
	}
	return c, c.build()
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

// build turns the rows into what the fights use, and packs what the page needs.
func (c *Content) build() (err error) {
	all := Row{}
	for _, k := range kinds {
		all[k] = c.merged(k)
	}
	if c.Jutsu, err = as[map[string]Jutsu](all["jutsu"]); err != nil {
		return fmt.Errorf("jutsu: %w", err)
	}
	if c.Enemies, err = as[map[string]Enemy](all["enemies"]); err != nil {
		return fmt.Errorf("enemies: %w", err)
	}
	if c.Rules, err = as[map[string]Rule](all["effects"]); err != nil {
		return fmt.Errorf("effects: %w", err)
	}
	if c.Events, err = as[map[string]Event](all["events"]); err != nil {
		return fmt.Errorf("events: %w", err)
	}
	c.Gear = map[string]map[string]Gear{}
	for _, k := range []string{"weapons", "clothes", "backs", "hair"} {
		if c.Gear[k], err = as[map[string]Gear](all[k]); err != nil {
			return fmt.Errorf("%s: %w", k, err)
		}
	}
	c.version++
	all["settings"], all["version"] = c.settings, c.version
	c.packed, err = json.Marshal(all)
	return err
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
func check(kind string, row Row) error {
	name, _ := row["name"].(string)
	if kind != "effects" && (strings.TrimSpace(name) == "" || len(name) > 120) {
		return errors.New("a name is needed")
	}
	asset, _ := row["asset"].(string)
	if kind != "effects" && kind != "events" && kind != "hair" && !assetForm.MatchString(asset) {
		return errors.New("choose a picture (asset)")
	}
	switch kind {
	case "jutsu":
		j, err := as[Jutsu](row)
		return first(err, between(j.Damage, 0, 100000, "damage"), between(j.CP, 0, 100000, "chakra"), between(float64(j.Cooldown), 0, 99, "cooldown"), between(float64(j.Level), 1, 999, "level"), between(float64(j.Gold), 0, 1e9, "gold"), between(float64(j.Token), 0, 1e9, "tokens"))
	case "enemies":
		e, err := as[Enemy](row)
		if err == nil && len(e.Attacks) == 0 {
			err = errors.New("an enemy needs at least one attack")
		}
		return first(err, between(e.HP, 1, 1e9, "hp"), between(float64(e.Level), 1, 999, "level"), between(float64(e.Gold), 0, 1e9, "gold"), between(float64(e.XP), 0, 1e9, "xp"))
	case "weapons", "clothes", "backs", "hair":
		g, err := as[Gear](row)
		return first(err, between(g.Damage, 0, 100000, "damage"), between(float64(g.Gold), 0, 1e9, "gold"), between(float64(g.Token), 0, 1e9, "tokens"))
	case "effects":
		r, err := as[Rule](row)
		if err != nil {
			return err
		}
		for _, d := range r.Do {
			if _, ok := deeds[d[0]]; !ok || (d[1] != "self" && d[1] != "target") {
				return fmt.Errorf("unknown effect %q", d[0])
			}
		}
	case "events":
		e, err := as[Event](row)
		return first(err, between(float64(e.Gold), 0, 1e9, "gold"), between(float64(e.Token), 0, 1e9, "tokens"), between(float64(e.XP), 0, 1e9, "xp"), between(float64(len(e.Fights)), 1, 20, "the number of fights"))
	}
	return nil
}
func (c *Content) SetSettings(s Settings) error {
	if err := first(between(s.XPRate, 0, 100000, "xp rate"), between(s.GoldRate, 0, 100000, "gold rate"), between(s.XPBase, 1, 1e6, "xp base"), between(s.XPPower, 1, 5, "xp power"), between(float64(s.MaxLevel), 1, 999, "highest level"), between(s.HPBase, 1, 1e6, "hp"), between(s.HPLevel, 0, 1e5, "hp per level"), between(s.PowerLevel, 0, 1000, "power per level"), between(s.EnemyHP, 1, 10000, "enemy hp"), between(s.EnemyDamage, 0, 1000, "enemy damage"), between(s.Critical, 0, 100, "critical"), between(s.Dodge, 0, 90, "dodge"), between(s.ChargeCP, 1, 100, "charge"), between(float64(s.JutsuSlots), 1, 16, "jutsu slots")); err != nil {
		return err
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
		row["id"], row["asset"], row["gold"], row["token"], row["shop"], row["studio"] = "skill"+file, "skill_"+from, 0, r["crystal"], true, true
		if row["token"] == nil {
			row["token"] = 0
		}
		if row["effects"] == nil {
			row["effects"] = []any{}
		}
		o["skill"+file] = row
	}
	return o
}

// Refresh builds the content again when something was made or removed in the studio.
func (c *Content) Refresh() {
	stamp := ""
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
