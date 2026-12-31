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
	Weapon    string   `json:"weapon"`
	Clothes   string   `json:"clothes"`
	Back      string   `json:"back"`
	Accessory string   `json:"accessory"`
	Jutsu     []string `json:"jutsu"`
}

// Points are the element points: they do what they did in the old game (more HP, dodge, speed, critical hits, chakra).
type Points struct {
	Fire      int `json:"fire"`
	Water     int `json:"water"`
	Wind      int `json:"wind"`
	Earth     int `json:"earth"`
	Lightning int `json:"lightning"`
}

func (p Points) sum() int { return p.Fire + p.Water + p.Wind + p.Earth + p.Lightning }

// Player is one saved character.
type Player struct {
	ID         string              `json:"id"`
	Name       string              `json:"name"`
	Gender     int                 `json:"gender"`
	Level      int                 `json:"level"`
	XP         int                 `json:"xp"` // all XP ever earned, as in the old game
	Rank       int                 `json:"rank"`
	Points     Points              `json:"points"` // one for every level, put into an element
	Gold       int                 `json:"gold"`
	Token      int                 `json:"token"`
	Hair       string              `json:"hair"`
	HairColor  string              `json:"hairColor"`
	HairColor2 string              `json:"hairColor2"`
	Skin       string              `json:"skin"`
	Equip      Equip               `json:"equip"`
	Owned      map[string][]string `json:"owned"` // jutsu, weapons, clothes, backs, hair
	Items      map[string]int      `json:"items"`
	Missions   map[string]int      `json:"missions"`
	Wins       map[string]int      `json:"wins"`
	Events     map[string]int      `json:"events"` // how many fights of an event are won
	Lost       int                 `json:"lost"`
	Days       map[string]string   `json:"days"` // when a daily mission was done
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
	if p.Items == nil {
		p.Items = map[string]int{}
	}
	if p.Missions == nil {
		p.Missions = map[string]int{}
	}
	if p.Days == nil {
		p.Days = map[string]string{}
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
		Rank      int    `json:"rank"`
		Elements  []int  `json:"elements"`
		Items     any2   `json:"items"`
		Accs      any2   `json:"accessories"`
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
			Acc    string `json:"accessory"`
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
			if _, ok := c.row(kind, front+n); ok {
				o = append(o, front+n)
			}
		}
		return o
	}
	styles := map[string][]string{}
	for id, h := range c.Rows["hair"] {
		o := Row2(h).str("old")
		styles[o] = append(styles[o], id)
	}
	for id, r := range rows {
		p := &Player{ID: id, Name: r.Name, Gender: r.Gender, Level: max(1, r.Level), XP: max(r.XP, xpFor(r.Level)), Rank: max(1, r.Rank), Gold: max(0, r.Gold), Token: max(0, r.Token), Hair: r.Hair, HairColor: "#2a2626", HairColor2: "#4a4340", Skin: "#ffd0a6"}
		p.Owned = map[string][]string{"jutsu": known("jutsu", "skill", list(r.Skills)), "weapons": known("weapons", "wpn", list(r.Weapons)), "clothes": known("clothes", "set", list(r.Sets)), "backs": known("backs", "back", list(r.Backs)), "accessories": known("accessories", "acsy", list(r.Accs)), "hair": {r.Hair}}
		for _, n := range list(r.Hairs) {
			for _, h := range styles[n] {
				if x, _ := c.row("hair", h); x.int("gender") == r.Gender && h != r.Hair {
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
			for _, k := range sortedKeys(c.Rows[kind]) {
				if x, _ := c.row(kind, k); x.str("asset") == n {
					return k
				}
			}
			if _, ok := c.row(kind, name); ok {
				return name
			}
			return ""
		}
		p.Equip = Equip{Weapon: worn("weapons", r.Equipment.Weapon), Clothes: worn("clothes", r.Equipment.Set), Back: worn("backs", r.Equipment.Back), Accessory: worn("accessories", r.Equipment.Acc), Jutsu: known("jutsu", "skill", list(r.Equipment.Jutsu))}
		if e := r.Elements; len(e) == 5 {
			p.Points = Points{Fire: max(0, e[0]), Water: max(0, e[1]), Wind: max(0, e[2]), Earth: max(0, e[3]), Lightning: max(0, e[4])}
		}
		var bag []any
		_ = json.Unmarshal(r.Items, &bag)
		p.fill()
		for _, v := range bag {
			if _, ok := c.row("items", "item"+fmt.Sprint(v)); ok {
				p.Items["item"+fmt.Sprint(v)]++
			}
		}
		if n := c.settings.JutsuSlots; len(p.Equip.Jutsu) > n {
			p.Equip.Jutsu = p.Equip.Jutsu[:n]
		}
		for kind, id := range map[string]string{"weapons": p.Equip.Weapon, "clothes": p.Equip.Clothes, "backs": p.Equip.Back, "accessories": p.Equip.Accessory} {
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

// dress gives the first clothes, weapon and jutsu to a character without any
func (c *Content) dress(x *Player) {
	take := func(kind string, now *string, keep func(Row2) bool) {
		if _, ok := c.row(kind, *now); ok {
			return
		}
		if l := c.sorted(kind, keep); len(l) > 0 {
			*now = l[0]
			if !slices.Contains(x.Owned[kind], l[0]) {
				x.Owned[kind] = append(x.Owned[kind], l[0])
			}
		}
	}
	take("weapons", &x.Equip.Weapon, func(Row2) bool { return true })
	take("clothes", &x.Equip.Clothes, func(r Row2) bool { return r.fits(x.Gender) })
	if len(x.Equip.Jutsu) == 0 && len(x.Owned["jutsu"]) == 0 {
		x.Owned["jutsu"] = []string{firstJutsu}
		x.Equip.Jutsu = []string{firstJutsu}
	}
}

const firstJutsu = "skill13" // what every new ninja of the old game knows

// The levels of the old game: every level v takes v * 130 * 50^(v/50) XP more.
func xpFor(level int) int {
	n := 0
	for v := 1; v < level; v++ {
		n += int(math.Round(float64(v) * 130 * math.Pow(50, float64(v)/50)))
	}
	return n
}
func levelFor(xp int) int {
	l := 1
	for l < 100 && xp >= xpFor(l+1) {
		l++
	}
	return l
}

var ranks = []string{"Student", "Genin", "Chunin", "Talented Chunin", "Jounin", "Talented Jounin", "Special Jounin", "Talented Special Jounin", "Ninja Tutor", "Senior Ninja Tutor"}

// cap is the highest level of a rank; an exam opens the next one
func (s Settings) cap(rank int) int {
	if !s.LevelCaps {
		return s.MaxLevel
	}
	switch {
	case rank < 2:
		return min(20, s.MaxLevel)
	case rank < 4:
		return min(40, s.MaxLevel)
	case rank < 6:
		return min(60, s.MaxLevel)
	case rank < 8:
		return min(80, s.MaxLevel)
	}
	return s.MaxLevel
}

// gain gives XP and raises the level. It says how many levels were gained. At the cap of a rank there is no more XP, as before.
func (p *Player) gain(s Settings, xp int) int {
	if p.Level >= s.cap(p.Rank) {
		return 0
	}
	was := p.Level
	p.XP += xp
	p.Level = max(p.Level, min(levelFor(p.XP), s.cap(p.Rank)))
	return p.Level - was
}

func goodName(n string) (string, error) {
	n = strings.TrimSpace(n)
	if l := utf8.RuneCountInString(n); l < 2 || l > 20 {
		return "", errors.New("a name has 2 to 20 letters")
	}
	return n, nil
}

func (c *Content) sorted(kind string, keep func(Row2) bool) []string {
	o := []string{}
	for id, g := range c.Rows[kind] {
		if keep(Row2(g)) {
			o = append(o, id)
		}
	}
	slices.SortFunc(o, func(a, b string) int {
		x, y := Row2(c.Rows[kind][a]).int("level"), Row2(c.Rows[kind][b]).int("level")
		if x != y {
			return x - y
		}
		return number(a) - number(b)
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
	h, ok := c.row("hair", hair)
	if !ok && !strings.HasSuffix(hair, "_"+strconv.Itoa(gender)) || ok && h.int("gender") != gender {
		return nil, errors.New("choose a hairstyle")
	}
	id := 1
	for k := range p.All {
		if n, _ := strconv.Atoi(k); n >= id {
			id = n + 1
		}
	}
	x := &Player{ID: strconv.Itoa(id), Name: name, Gender: gender, Level: 1, Rank: 1, Gold: 500, Hair: hair, HairColor: "#2a2626", HairColor2: "#4a4340", Skin: "#ffd0a6"}
	x.fill()
	x.Owned["hair"] = []string{hair}
	c.dress(x)
	p.All[x.ID] = x
	return x, p.save()
}

var goods = []string{"jutsu", "weapons", "clothes", "backs", "accessories", "hair", "items"}

func (p *Players) Buy(c *Content, x *Player, kind, id string) error {
	r, ok := c.row(kind, id)
	if !ok || !slices.Contains(goods, kind) {
		return errors.New("there is no such thing")
	}
	level, gold, token, shop := r.int("level"), r.int("gold"), r.int("token"), r.yes("shop")
	if (kind == "clothes" || kind == "hair") && !r.fits(x.Gender) {
		return errors.New("this does not fit your character")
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
	if kind == "items" {
		x.Items[id]++
	} else {
		x.Owned[kind] = append(x.Owned[kind], id)
	}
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
	case "accessories":
		x.Equip.Accessory = id
	case "clothes":
		if r, ok := c.row("clothes", id); !ok || !r.fits(x.Gender) {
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
	Rank   string   `json:"rank,omitempty"` // an exam was passed
}

// Finish writes the end of a fight into the player: XP and gold of the enemies, used items, and the gift of an event.
func (p *Players) Finish(c *Content, x *Player, b *Session) (Reward, error) {
	r := Reward{Gifts: []string{}}
	for id, n := range b.fight.used {
		if x.Items[id] -= n; x.Items[id] <= 0 {
			delete(x.Items, id)
		}
	}
	if b.fight.over != "won" {
		if b.fight.over == "lost" {
			x.Lost++
		}
		return r, p.save()
	}
	r.XP, r.Gold = int(b.fight.xp*c.settings.XPRate/100), int(b.fight.gold*c.settings.GoldRate/100)
	for _, id := range b.enemies {
		x.Wins[id]++
	}
	if ev, ok := c.Events[b.event]; ok {
		x.Events[ev.ID]++
		if x.Events[ev.ID] >= len(ev.Fights) {
			r.Event = true
			r.XP, r.Gold, r.Token = r.XP+ev.XP, r.Gold+ev.Gold, ev.Token
			for _, g := range ev.Gifts { // "weapons/wpn12"
				if x.give(c, g) {
					r.Gifts = append(r.Gifts, g)
				}
			}
			if ev.Repeats {
				x.Events[ev.ID] = 0
			}
		}
	}
	x.earn(c, &r)
	return r, p.save()
}
func (x *Player) earn(c *Content, r *Reward) {
	x.Gold += r.Gold
	x.Token += r.Token
	r.Levels = x.gain(c.settings, r.XP)
}
func (x *Player) give(c *Content, gift string) bool {
	kind, id, _ := strings.Cut(gift, "/")
	if _, ok := c.row(kind, id); !ok || !slices.Contains(goods, kind) {
		return false
	}
	if kind == "items" {
		x.Items[id]++
		return true
	}
	if slices.Contains(x.Owned[kind], id) {
		return false
	}
	x.Owned[kind] = append(x.Owned[kind], id)
	return true
}

// Spend puts free points into the elements; the old game gives one for every level
func (p *Players) Spend(x *Player, n Points) error {
	if min(n.Fire, n.Water, n.Wind, n.Earth, n.Lightning) < 0 {
		return errors.New("points cannot be less than nothing")
	}
	if n.sum() > x.Level {
		return fmt.Errorf("you have %d points", x.Level)
	}
	x.Points = n
	return p.save()
}

// Ninja is the player as the original rules want to know them
func (x *Player) ninja(c *Content) Ninja {
	set := x.Equip.Clothes
	items := map[string]int{}
	for k, n := range x.Items {
		items[k] = n
	}
	return Ninja{Name: x.Name, Level: x.Level, XP: x.XP, Gold: x.Gold, Rank: x.Rank, Gender: x.Gender, Fire: x.Points.Fire, Water: x.Points.Water, Wind: x.Points.Wind, Earth: x.Points.Earth, Lightning: x.Points.Lightning,
		Weapon: x.Equip.Weapon, Back: x.Equip.Back, Clothes: strings.TrimSuffix(set, "f"), Hair: x.Hair, Accessory: x.Equip.Accessory, Jutsu: slices.Clone(x.Equip.Jutsu), Items: items, Row: c.raw}
}
