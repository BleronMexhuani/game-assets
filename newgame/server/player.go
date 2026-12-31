package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode/utf8"
)

type Equip struct {
	Weapon  string   `json:"weapon"`
	Clothes string   `json:"clothes"`
	Back    string   `json:"back"`
	Jutsu   []string `json:"jutsu"`
}

// Player is one saved character.
type Player struct {
	ID         string              `json:"id"`
	Name       string              `json:"name"`
	Gender     int                 `json:"gender"`
	Level      int                 `json:"level"`
	XP         int                 `json:"xp"`
	Gold       int                 `json:"gold"`
	Token      int                 `json:"token"`
	Hair       string              `json:"hair"`
	HairColor  string              `json:"hairColor"`
	HairColor2 string              `json:"hairColor2"`
	Skin       string              `json:"skin"`
	Equip      Equip               `json:"equip"`
	Owned      map[string][]string `json:"owned"` // jutsu, weapons, clothes, backs, hair
	Wins       map[string]int      `json:"wins"`
	Events     map[string]int      `json:"events"` // how many fights of an event are won
	Lost       int                 `json:"lost"`
}

type Players struct {
	mu   sync.Mutex
	file string
	All  map[string]*Player
}

func LoadPlayers(dir, old string, c *Content) (*Players, error) {
	p := &Players{file: filepath.Join(dir, "players.json"), All: map[string]*Player{}}
	err := readJSON(p.file, &p.All)
	if errors.Is(err, os.ErrNotExist) {
		p.All = importOld(old, c)
		return p, p.save()
	}
	if err != nil { // never start with an empty list over a damaged file
		return nil, fmt.Errorf("%s cannot be read (%w). The copy before the last save is players.json.bak", p.file, err)
	}
	for _, x := range p.All {
		x.fill()
	}
	return p, nil
}
func (p *Players) save() error { return writeJSON(p.file, p.All) }

func (p *Player) fill() {
	if p.Owned == nil {
		p.Owned = map[string][]string{}
	}
	if p.Wins == nil {
		p.Wins = map[string]int{}
	}
	if p.Events == nil {
		p.Events = map[string]int{}
	}
	if p.Equip.Jutsu == nil {
		p.Equip.Jutsu = []string{}
	}
}

// importOld takes the characters over from the old game, which keeps its own file untouched.
func importOld(file string, c *Content) map[string]*Player {
	type any2 = json.RawMessage
	var rows map[string]struct {
		Name      string `json:"name"`
		Gender    int    `json:"gender"`
		Level     int    `json:"level"`
		XP        int    `json:"xp"`
		Gold      int    `json:"gold"`
		Token     int    `json:"token"`
		Hair      string `json:"hair"`
		Skills    any2   `json:"skills"`
		Weapons   any2   `json:"weapons"`
		Backs     any2   `json:"backitems"`
		Hairs     any2   `json:"hairs"`
		Sets      any2   `json:"bodysets"`
		Equipment struct {
			Weapon string `json:"weapon"`
			Set    string `json:"bodySet"`
			Back   string `json:"backItem"`
			Jutsu  any2   `json:"jutsu"`
		} `json:"equip"`
	}
	out := map[string]*Player{}
	if readJSON(file, &rows) != nil {
		return out
	}
	list := func(b any2) []string { // numbers or texts, whatever the old game wrote
		var a []any
		_ = json.Unmarshal(b, &a)
		o := []string{}
		for _, v := range a {
			s := fmt.Sprint(v)
			if f, ok := v.(float64); ok {
				s = strconv.Itoa(int(f))
			}
			if !slices.Contains(o, s) {
				o = append(o, s)
			}
		}
		return o
	}
	// the old game writes numbers, here everything has its full name; what does not exist here is left out
	known := func(kind, front string, l []string) []string {
		o := []string{}
		for _, n := range l {
			_, gear := c.Gear[kind][front+n]
			_, jutsu := c.Jutsu[front+n]
			if gear || kind == "jutsu" && jutsu {
				o = append(o, front+n)
			}
		}
		return o
	}
	styles := map[string][]string{}
	for id, h := range c.Gear["hair"] {
		styles[h.Old] = append(styles[h.Old], id)
	}
	for id, r := range rows {
		p := &Player{ID: id, Name: r.Name, Gender: r.Gender, Level: max(1, r.Level), XP: 0, Gold: max(0, r.Gold), Token: max(0, r.Token), Hair: r.Hair, HairColor: "#2a2626", HairColor2: "#4a4340", Skin: "#ffd0a6"}
		p.Owned = map[string][]string{"jutsu": known("jutsu", "skill", list(r.Skills)), "weapons": known("weapons", "wpn", list(r.Weapons)), "clothes": known("clothes", "set", list(r.Sets)), "backs": known("backs", "back", list(r.Backs)), "hair": {r.Hair}}
		for _, n := range list(r.Hairs) {
			for _, h := range styles[n] {
				if c.Gear["hair"][h].Gender == r.Gender && h != r.Hair {
					p.Owned["hair"] = append(p.Owned["hair"], h)
				}
			}
		}
		worn := func(kind, name string) string { // here the old game writes the name of the drawing: wpn1073 is wpn_1073, set1032 is set_1032_0
			i := strings.IndexAny(name, "0123456789")
			if i < 0 {
				return ""
			}
			n := name[:i] + "_" + name[i:]
			if len(name)-i == 1 {
				n = name[:i] + "_0" + name[i:]
			}
			if kind == "clothes" {
				n += "_" + strconv.Itoa(r.Gender)
			}
			for _, k := range sortedKeys(c.Gear[kind]) {
				if c.Gear[kind][k].Asset == n {
					return k
				}
			}
			return ""
		}
		p.Equip = Equip{Weapon: worn("weapons", r.Equipment.Weapon), Clothes: worn("clothes", r.Equipment.Set), Back: worn("backs", r.Equipment.Back), Jutsu: known("jutsu", "skill", list(r.Equipment.Jutsu))}
		if n := c.settings.JutsuSlots; len(p.Equip.Jutsu) > n {
			p.Equip.Jutsu = p.Equip.Jutsu[:n]
		}
		for kind, id := range map[string]string{"weapons": p.Equip.Weapon, "clothes": p.Equip.Clothes, "backs": p.Equip.Back} {
			if id != "" && !slices.Contains(p.Owned[kind], id) {
				p.Owned[kind] = append(p.Owned[kind], id)
			}
		}
		c.dress(p)
		p.fill()
		out[id] = p
	}
	return out
}

// dress gives the first clothes and weapon to a character without any
func (c *Content) dress(x *Player) {
	if _, ok := c.Gear["weapons"][x.Equip.Weapon]; !ok {
		if l := c.sorted("weapons", func(Gear) bool { return true }); len(l) > 0 {
			x.Equip.Weapon = l[0].ID
			x.Owned["weapons"] = append(x.Owned["weapons"], l[0].ID)
		}
	}
	if _, ok := c.Gear["clothes"][x.Equip.Clothes]; !ok {
		if l := c.sorted("clothes", func(g Gear) bool { return g.fits(x.Gender) }); len(l) > 0 {
			x.Equip.Clothes = l[0].ID
			x.Owned["clothes"] = append(x.Owned["clothes"], l[0].ID)
		}
	}
}

func (s Settings) need(level int) int {
	return int(math.Round(s.XPBase * math.Pow(float64(level), s.XPPower)))
}

// gain gives XP and raises the level as often as it is enough. It says how many levels were gained.
func (p *Player) gain(s Settings, xp int) int {
	up := 0
	p.XP += xp
	for p.Level < s.MaxLevel && p.XP >= s.need(p.Level) {
		p.XP -= s.need(p.Level)
		p.Level++
		up++
	}
	if p.Level >= s.MaxLevel {
		p.XP = 0
	}
	return up
}

func goodName(n string) (string, error) {
	n = strings.TrimSpace(n)
	if l := utf8.RuneCountInString(n); l < 2 || l > 20 {
		return "", errors.New("a name has 2 to 20 letters")
	}
	return n, nil
}

func (c *Content) sorted(kind string, keep func(Gear) bool) []Gear {
	o := []Gear{}
	for _, g := range c.Gear[kind] {
		if keep(g) {
			o = append(o, g)
		}
	}
	slices.SortFunc(o, func(a, b Gear) int {
		x, y := number(a.ID), number(b.ID)
		if a.Level != b.Level {
			return a.Level - b.Level
		}
		return x - y
	})
	return o
}

func (p *Players) Create(c *Content, name string, gender int, hair string) (*Player, error) {
	name, err := goodName(name)
	if err != nil {
		return nil, err
	}
	if gender != 0 && gender != 1 {
		return nil, errors.New("choose a boy or a girl")
	}
	h, ok := c.Gear["hair"][hair]
	if !ok && !strings.HasSuffix(hair, "_"+strconv.Itoa(gender)) || ok && h.Gender != gender {
		return nil, errors.New("choose a hairstyle")
	}
	id := 1
	for k := range p.All {
		if n, _ := strconv.Atoi(k); n >= id {
			id = n + 1
		}
	}
	x := &Player{ID: strconv.Itoa(id), Name: name, Gender: gender, Level: 1, Gold: 500, Hair: hair, HairColor: "#2a2626", HairColor2: "#4a4340", Skin: "#ffd0a6"}
	x.fill()
	x.Owned["hair"] = []string{hair}
	c.dress(x)
	best := "" // the cheapest jutsu to begin with
	for _, k := range sortedKeys(c.Jutsu) {
		if j := c.Jutsu[k]; j.Shop && j.Level <= 1 && j.Damage > 0 && (best == "" || j.Damage < c.Jutsu[best].Damage) {
			best = k
		}
	}
	if best != "" {
		x.Owned["jutsu"], x.Equip.Jutsu = []string{best}, []string{best}
	}
	p.All[x.ID] = x
	return x, p.save()
}

func (p *Players) Buy(c *Content, x *Player, kind, id string) error {
	var level, gold, token int
	var shop bool
	if kind == "jutsu" {
		j, ok := c.Jutsu[id]
		if !ok {
			return errors.New("there is no such jutsu")
		}
		level, gold, token, shop = j.Level, j.Gold, j.Token, j.Shop
	} else {
		g, ok := c.Gear[kind][id]
		if !ok {
			return errors.New("there is no such thing")
		}
		level, gold, token, shop = g.Level, g.Gold, g.Token, g.Shop
		if (kind == "clothes" || kind == "hair") && !g.fits(x.Gender) {
			return errors.New("this does not fit your character")
		}
	}
	if slices.Contains(x.Owned[kind], id) {
		return errors.New("you already have this")
	}
	if !c.settings.EverythingFree {
		switch {
		case !shop:
			return errors.New("this is not for sale")
		case x.Level < level:
			return fmt.Errorf("you need level %d", level)
		case x.Gold < gold:
			return errors.New("not enough gold")
		case x.Token < token:
			return errors.New("not enough tokens")
		}
		x.Gold -= gold
		x.Token -= token
	}
	x.Owned[kind] = append(x.Owned[kind], id)
	return p.save()
}

func (p *Players) Wear(c *Content, x *Player, kind, id string) error {
	if id != "" && !slices.Contains(x.Owned[kind], id) {
		return errors.New("you do not have this yet")
	}
	switch kind {
	case "weapons":
		x.Equip.Weapon = id
	case "backs":
		x.Equip.Back = id
	case "clothes":
		if id == "" || !c.Gear["clothes"][id].fits(x.Gender) {
			return errors.New("this does not fit your character")
		}
		x.Equip.Clothes = id
	case "hair":
		if id == "" {
			return errors.New("choose a hairstyle")
		}
		x.Hair = id
	case "jutsu":
		if id == "" {
			return errors.New("choose a jutsu")
		}
		if i := slices.Index(x.Equip.Jutsu, id); i >= 0 {
			x.Equip.Jutsu = slices.Delete(x.Equip.Jutsu, i, i+1)
		} else if len(x.Equip.Jutsu) >= c.settings.JutsuSlots {
			return fmt.Errorf("only %d jutsu can be ready: take one off first", c.settings.JutsuSlots)
		} else {
			x.Equip.Jutsu = append(x.Equip.Jutsu, id)
		}
	default:
		return errors.New("unknown kind")
	}
	return p.save()
}

// Reward is what a won fight brings.
type Reward struct {
	XP     int      `json:"xp"`
	Gold   int      `json:"gold"`
	Token  int      `json:"token"`
	Levels int      `json:"levels"`
	Gifts  []string `json:"gifts"`
	Event  bool     `json:"eventDone"`
}

func (p *Players) Finish(c *Content, x *Player, b *Battle) (Reward, error) {
	r := Reward{Gifts: []string{}}
	if !b.Win {
		if !b.Fled {
			x.Lost++
		}
		return r, p.save()
	}
	for _, e := range b.enemies {
		r.XP += int(float64(e.XP) * c.settings.XPRate / 100)
		r.Gold += int(float64(e.Gold) * c.settings.GoldRate / 100)
		x.Wins[e.ID]++
	}
	if ev, ok := c.Events[b.Event]; ok {
		x.Events[ev.ID]++
		if x.Events[ev.ID] >= len(ev.Fights) {
			r.Event = true
			r.XP, r.Gold, r.Token = r.XP+ev.XP, r.Gold+ev.Gold, ev.Token
			for _, g := range ev.Gifts { // "weapons/12"
				kind, id, _ := strings.Cut(g, "/")
				_, gear := c.Gear[kind][id]
				_, jutsu := c.Jutsu[id]
				if (gear || kind == "jutsu" && jutsu) && !slices.Contains(x.Owned[kind], id) {
					x.Owned[kind] = append(x.Owned[kind], id)
					r.Gifts = append(r.Gifts, g)
				}
			}
			if ev.Repeats {
				x.Events[ev.ID] = 0
			}
		}
	}
	x.Gold += r.Gold
	x.Token += r.Token
	r.Levels = x.gain(c.settings, r.XP)
	return r, p.save()
}

func number(id string) int {
	n, _ := strconv.Atoi(strings.TrimLeft(id, "abcdefghijklmnopqrstuvwxyz_"))
	return n
}

// fits: clothes and hair are for boys (0), girls (1) or both (2)
func (g Gear) fits(gender int) bool { return g.Gender == 2 || g.Gender == gender }
