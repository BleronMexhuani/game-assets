package main

import (
	"errors"
	"math"
	"math/rand"
	"sort"
	"strings"
)

// The fight. The server decides everything; the page only shows the list of things that happened.

// deeds are all things an effect can do. true = it stays for some turns, false = it happens once.
var deeds = map[string]bool{"stun": true, "sleep": true, "chaos": true, "seal": true, "bleed": true, "burn": true, "poison": true, "noheal": true, "weaken": true, "blind": true, "open": true,
	"regen": true, "power": true, "guard": true, "dodge": true, "crit": true, "aim": true, "reflect": true, "maxhp": true, "steal": false, "heal": false, "cp": false, "burncp": false, "dispel": false, "purify": false, "hurt": false, "quick": false, "slow": false}
var bad = map[string]bool{"stun": true, "sleep": true, "chaos": true, "seal": true, "bleed": true, "burn": true, "poison": true, "noheal": true, "weaken": true, "blind": true, "open": true}

// usual strength and turns, for effects that do not say it
var usual = map[string][2]float64{"stun": {100, 2}, "sleep": {100, 2}, "chaos": {50, 3}, "seal": {100, 2}, "bleed": {30, 3}, "burn": {5, 3}, "poison": {5, 3}, "noheal": {100, 3}, "weaken": {30, 3}, "blind": {30, 3}, "open": {30, 3}, "regen": {5, 3}, "power": {30, 3}, "guard": {30, 3}, "dodge": {30, 3}, "crit": {25, 3}, "aim": {30, 3}, "reflect": {20, 3}, "steal": {10, 0}, "heal": {15, 0}, "cp": {15, 0}, "burncp": {15, 0}, "hurt": {5, 0}, "quick": {2, 0}, "slow": {2, 0}, "dispel": {0, 0}, "purify": {0, 0}, "maxhp": {5, 0}}

type Buff struct {
	Kind   string  `json:"kind"`
	Amount float64 `json:"amount"`
	Turns  int     `json:"turns"`
	Always bool    `json:"always,omitempty"`
	fresh  bool
}
type Fighter struct {
	Name     string         `json:"name"`
	Enemy    string         `json:"enemy,omitempty"`
	Level    int            `json:"level"`
	HP       float64        `json:"hp"`
	MaxHP    float64        `json:"maxHp"`
	CP       float64        `json:"cp"`
	MaxCP    float64        `json:"maxCp"`
	Buffs    []Buff         `json:"buffs"`
	Cooldown map[string]int `json:"cooldown"`
	speed    float64
	strikes  []Effect // what the weapon does with every hit
	damage   float64  // weapon
}
type Happening struct {
	What   string  `json:"what"` // act, hit, miss, heal, cp, buff, off, tick, skip, dead, end
	Who    int     `json:"who"`  // 0 = the player, 1.. = the enemies
	To     int     `json:"to"`
	Kind   string  `json:"kind,omitempty"`
	Name   string  `json:"name,omitempty"`
	Jutsu  string  `json:"jutsu,omitempty"`
	Anim   string  `json:"anim,omitempty"`
	Move   string  `json:"move,omitempty"`
	Amount float64 `json:"amount,omitempty"`
	Turns  int     `json:"turns,omitempty"`
	Crit   bool    `json:"crit,omitempty"`
	HP     float64 `json:"hp"`
	CP     float64 `json:"cp"`
	Win    bool    `json:"win,omitempty"`
}
type Battle struct {
	Fighters []*Fighter `json:"fighters"`
	Round    int        `json:"round"`
	Over     bool       `json:"over"`
	Win      bool       `json:"win"`
	Scene    string     `json:"scene"`
	Event    string     `json:"event,omitempty"`
	Fled     bool       `json:"fled,omitempty"`
	jutsu    map[string]Jutsu
	enemies  []Enemy
	rules    map[string]Rule
	set      Settings
	weapon   Gear
	rnd      *rand.Rand
	log      []Happening
}

func (f *Fighter) sum(kind string) float64 {
	t := 0.0
	for _, b := range f.Buffs {
		if b.Kind == kind {
			t += b.Amount
		}
	}
	return t
}
func (f *Fighter) has(kind string) bool {
	for _, b := range f.Buffs {
		if b.Kind == kind {
			return true
		}
	}
	return false
}
func (b *Battle) say(h Happening) {
	h.HP, h.CP = b.Fighters[h.To].HP, b.Fighters[h.To].CP
	b.log = append(b.log, h)
}
func (b *Battle) chance(p float64) bool { return b.rnd.Float64()*100 < p }

func NewBattle(c *Content, p *Player, enemies []string, scene, event string, seed int64) (*Battle, error) {
	if len(enemies) < 1 || len(enemies) > 3 {
		return nil, errors.New("a fight has one to three enemies")
	}
	s := c.settings
	b := &Battle{Scene: scene, Event: event, rules: c.Rules, set: s, jutsu: map[string]Jutsu{}, rnd: rand.New(rand.NewSource(seed)), Round: 1}
	for _, id := range p.Equip.Jutsu {
		if j, ok := c.Jutsu[id]; ok {
			b.jutsu[id] = j
		}
	}
	b.weapon = c.Gear["weapons"][p.Equip.Weapon]
	hp := s.HPBase + s.HPLevel*float64(p.Level)
	me := &Fighter{Name: p.Name, Level: p.Level, MaxHP: hp, MaxCP: hp, Cooldown: map[string]int{}, Buffs: []Buff{}, damage: b.weapon.Damage}
	for _, e := range append(append([]Effect{}, b.weapon.Effects...), c.Gear["backs"][p.Equip.Back].Effects...) {
		rule := b.rules[e.Type]
		for _, d := range rule.Do {
			amount, _ := strength(e, d[0])
			switch {
			case d[1] == "target" || d[0] == "heal" || d[0] == "cp" || d[0] == "steal":
				one := e
				if len(me.strikes) == 0 || me.strikes[len(me.strikes)-1].Type != e.Type {
					me.strikes = append(me.strikes, one)
				}
			case d[0] == "maxhp":
				if rule.Flat {
					me.MaxHP += math.Min(amount, me.MaxHP)
				} else {
					me.MaxHP *= 1 + math.Min(amount, 100)/100
				}
			case deeds[d[0]]:
				if rule.Flat { // a number of points: about one percent for every ten
					amount = amount / 10
				}
				me.Buffs = append(me.Buffs, Buff{Kind: d[0], Amount: math.Min(amount, 40), Always: true})
			}
		}
	}
	me.MaxHP = math.Round(me.MaxHP)
	me.HP, me.CP = me.MaxHP, me.MaxCP
	b.Fighters = append(b.Fighters, me)
	for _, id := range enemies {
		e, ok := c.Enemies[id]
		if !ok {
			return nil, errors.New("unknown enemy " + id)
		}
		hp := math.Max(1, math.Round(e.HP*s.EnemyHP/100))
		b.enemies = append(b.enemies, e)
		b.Fighters = append(b.Fighters, &Fighter{Name: e.Name, Enemy: id, Level: e.Level, HP: hp, MaxHP: hp, CP: 100, MaxCP: 100, Cooldown: map[string]int{}, Buffs: []Buff{}, speed: e.Speed})
	}
	return b, nil
}

func strength(e Effect, kind string) (float64, int) {
	u := usual[kind]
	a, t := u[0], int(u[1])
	if e.Amount != nil && *e.Amount > 0 {
		a = *e.Amount
	}
	if e.Turns != nil && *e.Turns > 0 {
		t = *e.Turns
	}
	if t > 12 {
		t = 12
	}
	return a, t
}

// Act plays one round: what the player chose, then every enemy.
func (b *Battle) Act(kind, id string, target int) ([]Happening, error) {
	if b.Over {
		return nil, errors.New("this fight is over")
	}
	me := b.Fighters[0]
	if target < 1 || target >= len(b.Fighters) || b.Fighters[target].HP <= 0 {
		target = 0
		for i := 1; i < len(b.Fighters); i++ {
			if b.Fighters[i].HP > 0 {
				target = i
				break
			}
		}
	}
	b.log = nil
	helpless := me.has("stun") || me.has("sleep")
	if !helpless { // refuse what cannot be done before anything happens
		switch kind {
		case "jutsu":
			j, ok := b.jutsu[id]
			if !ok {
				return nil, errors.New("you do not have this jutsu ready")
			}
			if me.has("seal") {
				return nil, errors.New("your chakra is sealed: no jutsu now")
			}
			if me.Cooldown[id] > 0 {
				return nil, errors.New("this jutsu is not ready yet")
			}
			if me.CP < b.cost(j) {
				return nil, errors.New("not enough chakra: use Charge")
			}
		case "attack", "charge", "dodge", "run", "wait":
		default:
			return nil, errors.New("unknown action")
		}
	}
	if b.turn(0, func() {
		switch kind {
		case "jutsu":
			j := b.jutsu[id]
			me.CP -= b.cost(j)
			me.Cooldown[id] = j.Cooldown + 1
			b.say(Happening{What: "act", Who: 0, To: 0, Kind: "jutsu", Name: j.Name, Jutsu: id, Move: j.Move})
			b.strike(0, b.aim(0, target), j.Damage, j.Damage > 0, j.Effects, true)
		case "attack":
			b.say(Happening{What: "act", Who: 0, To: 0, Kind: "attack", Name: "Attack", Anim: b.weapon.Move, Move: "melee1"})
			b.strike(0, b.aim(0, target), 5, true, me.strikes, false)
		case "charge":
			b.say(Happening{What: "act", Who: 0, To: 0, Kind: "charge", Name: "Charge"})
			got := math.Round(me.MaxCP * b.set.ChargeCP / 100)
			me.CP = math.Min(me.MaxCP, me.CP+got)
			b.say(Happening{What: "cp", To: 0, Amount: got})
		case "dodge":
			b.say(Happening{What: "act", Who: 0, To: 0, Kind: "dodge", Name: "Dodge"})
			b.give(0, "dodge", 45, 1)
		case "run":
			b.say(Happening{What: "act", Who: 0, To: 0, Kind: "run", Name: "Run"})
			b.Over, b.Fled = true, true
			b.say(Happening{What: "end", Kind: "run"})
		}
	}); b.finished() {
		return b.log, nil
	}
	order := []int{}
	for i := 1; i < len(b.Fighters); i++ {
		order = append(order, i)
	}
	sort.SliceStable(order, func(x, y int) bool { return b.Fighters[order[x]].speed > b.Fighters[order[y]].speed })
	for _, i := range order {
		if b.Fighters[i].HP > 0 {
			b.turn(i, func() { b.enemy(i) })
			if b.finished() {
				return b.log, nil
			}
		}
	}
	b.Round++
	return b.log, nil
}
func (b *Battle) cost(j Jutsu) float64 { return math.Min(j.CP, b.Fighters[0].MaxCP*.6) } // even the greatest jutsu can be paid

// turn: effects that hurt or heal every turn, then the move, unless the fighter cannot move; at the end all turns count down.
func (b *Battle) turn(i int, move func()) {
	f := b.Fighters[i]
	for _, k := range []string{"burn", "poison", "regen"} {
		if a := f.sum(k); a != 0 && f.HP > 0 {
			n := math.Max(1, math.Round(f.MaxHP*math.Min(a, 30)/100))
			if k == "regen" {
				b.heal(i, n, k)
				continue
			}
			if i > 0 && b.enemies[i-1].Boss { // on a boss a part of the HP would be far too much
				n = math.Max(1, math.Round(n/2))
			}
			f.HP = math.Max(0, f.HP-n)
			b.say(Happening{What: "tick", To: i, Kind: k, Amount: n})
			b.fall(i)
		}
	}
	if f.HP > 0 {
		if f.has("stun") || f.has("sleep") {
			b.say(Happening{What: "skip", Who: i, To: i, Kind: "stun"})
		} else {
			move()
		}
	}
	keep := f.Buffs[:0]
	for _, x := range f.Buffs {
		if !x.Always {
			if x.fresh && !bad[x.Kind] {
				x.fresh = false
			} else if x.Turns--; x.Turns <= 0 {
				b.say(Happening{What: "off", To: i, Kind: x.Kind})
				continue
			}
		}
		keep = append(keep, x)
	}
	f.Buffs = keep
	for k := range f.Cooldown {
		if f.Cooldown[k]--; f.Cooldown[k] <= 0 {
			delete(f.Cooldown, k)
		}
	}
}

// aim: in chaos a fighter may hit itself
func (b *Battle) aim(i, target int) int {
	if b.Fighters[i].has("chaos") && b.chance(50) {
		return i
	}
	return target
}

func (b *Battle) enemy(i int) {
	f, e := b.Fighters[i], b.enemies[i-1]
	pick, total := -1, 0.0
	for k, a := range e.Attacks {
		if f.Cooldown[a.Name+a.Anim] == 0 && !(f.has("seal") && k > 0) {
			if total += math.Max(1, a.Priority); b.rnd.Float64()*total < math.Max(1, a.Priority) {
				pick = k
			}
		}
	}
	if pick < 0 {
		pick = 0
	}
	a := e.Attacks[pick]
	if a.Cooldown > 0 {
		f.Cooldown[a.Name+a.Anim] = a.Cooldown + 1
	}
	b.say(Happening{What: "act", Who: i, To: i, Kind: "enemy", Name: a.Name, Anim: a.Anim, Move: a.Move})
	to := b.aim(i, 0)
	b.strike(i, to, a.Damage, a.Damage > 0 && !a.Self, a.Effects, true)
}

// strike: the hit itself and then the effects that come with it
func (b *Battle) strike(from, to int, damage float64, hits bool, effects []Effect, own bool) {
	a, d := b.Fighters[from], b.Fighters[to]
	if hits {
		avoid := b.set.Dodge + d.sum("dodge") + a.sum("blind") - a.sum("aim") - d.sum("open")
		if d.has("stun") || d.has("sleep") || from == to {
			avoid = 0
		}
		if b.chance(math.Min(80, avoid)) {
			b.say(Happening{What: "miss", Who: from, To: to})
			hits = false
			if own {
				b.effects(from, to, effects, "self")
			}
			return
		}
		n := damage
		if from == 0 {
			n = (damage + a.damage/2) * (1 + float64(a.Level)*b.set.PowerLevel/100)
		} else {
			n *= b.set.EnemyDamage / 100
		}
		n *= math.Max(.1, 1+math.Min(200, a.sum("power"))/100-math.Min(90, a.sum("weaken"))/100) * (1 + math.Min(150, d.sum("bleed"))/100) * (1 - math.Min(85, d.sum("guard"))/100) * (.92 + b.rnd.Float64()*.16)
		crit := b.chance(math.Min(90, b.set.Critical+a.sum("crit")))
		if crit {
			n *= 1.5
		}
		n = math.Max(1, math.Round(n))
		d.HP = math.Max(0, d.HP-n)
		b.say(Happening{What: "hit", Who: from, To: to, Amount: n, Crit: crit})
		if r := d.sum("reflect"); r > 0 && from != to && d.HP > 0 {
			back := math.Max(1, math.Round(n*math.Min(r, 60)/100))
			a.HP = math.Max(0, a.HP-back)
			b.say(Happening{What: "tick", To: from, Kind: "reflect", Amount: back})
			b.fall(from)
		}
		b.fall(to)
	}
	b.effects(from, to, effects, "")
}
func (b *Battle) effects(from, to int, list []Effect, only string) {
	a, d := b.Fighters[from], b.Fighters[to]
	for _, e := range list {
		if e.Chance > 0 && !b.chance(e.Chance) {
			continue
		}
		rule := b.rules[e.Type]
		for _, do := range rule.Do {
			kind, on := do[0], to
			if do[1] == "self" {
				on = from
			}
			if only != "" && do[1] != only || b.Fighters[on].HP <= 0 || a.HP <= 0 {
				continue
			}
			amount, turns := strength(e, kind)
			f := b.Fighters[on]
			part := func(whole float64) float64 { // a number of points, or a part of all
				if rule.Flat || amount > 100 {
					return math.Min(math.Round(amount*(1+float64(a.Level)*.02)), math.Round(whole*.6))
				}
				return math.Round(whole * amount / 100)
			}
			if rule.Flat && (kind == "power" || kind == "guard") {
				amount = math.Min(60, amount/10)
			}
			if (kind == "stun" || kind == "sleep") && turns > 1 { // the table counts the turn in which it starts
				turns--
			}
			switch kind {
			case "heal":
				b.heal(on, math.Max(1, part(f.MaxHP)), kind)
			case "cp":
				n := math.Max(1, part(f.MaxCP))
				f.CP = math.Min(f.MaxCP, f.CP+n)
				b.say(Happening{What: "cp", To: on, Amount: n})
			case "burncp":
				n := math.Min(f.CP, part(f.MaxCP))
				f.CP -= n
				b.say(Happening{What: "cp", To: on, Amount: -n})
			case "steal", "hurt":
				n := math.Min(math.Max(1, part(b.Fighters[0].MaxHP)), d.MaxHP*.5) // measured by the player, so that a boss keeps its size
				d.HP = math.Max(0, d.HP-n)
				b.say(Happening{What: "tick", To: to, Kind: kind, Amount: n})
				b.fall(to)
				if kind == "steal" {
					b.heal(from, n, kind)
				}
			case "dispel":
				b.clear(on, false)
			case "purify":
				b.clear(on, true)
			case "quick":
				for k := range f.Cooldown {
					f.Cooldown[k] = max(1, f.Cooldown[k]-int(math.Min(amount, 5)))
				}
			case "slow":
				for k := range f.Cooldown {
					f.Cooldown[k] += int(math.Min(amount, 5))
				}
			case "maxhp":
			default:
				b.give(on, kind, amount, turns)
			}
		}
	}
}
func (b *Battle) give(i int, kind string, amount float64, turns int) {
	f := b.Fighters[i]
	if turns < 1 {
		turns = 1
	}
	if (kind == "stun" || kind == "sleep") && i > 0 && b.enemies[i-1].Boss && turns > 2 {
		turns = 2
	}
	amount = math.Min(amount, 100)
	for k := range f.Buffs { // the same effect again: the stronger one counts, it does not pile up
		if x := &f.Buffs[k]; x.Kind == kind && !x.Always {
			x.Amount, x.Turns, x.fresh = math.Max(x.Amount, amount), max(x.Turns, turns), true
			b.say(Happening{What: "buff", To: i, Kind: kind, Amount: x.Amount, Turns: x.Turns})
			return
		}
	}
	f.Buffs = append(f.Buffs, Buff{Kind: kind, Amount: amount, Turns: turns, fresh: true})
	b.say(Happening{What: "buff", To: i, Kind: kind, Amount: amount, Turns: turns})
}
func (b *Battle) clear(i int, ill bool) {
	f := b.Fighters[i]
	keep := f.Buffs[:0]
	for _, x := range f.Buffs {
		if x.Always || bad[x.Kind] != ill {
			keep = append(keep, x)
		} else {
			b.say(Happening{What: "off", To: i, Kind: x.Kind})
		}
	}
	f.Buffs = keep
}
func (b *Battle) heal(i int, n float64, kind string) {
	f := b.Fighters[i]
	if f.HP <= 0 || f.has("noheal") {
		return
	}
	f.HP = math.Min(f.MaxHP, f.HP+n)
	b.say(Happening{What: "heal", To: i, Kind: kind, Amount: n})
}
func (b *Battle) fall(i int) {
	if b.Fighters[i].HP <= 0 {
		for _, h := range b.log {
			if h.What == "dead" && h.To == i {
				return
			}
		}
		b.say(Happening{What: "dead", To: i})
	}
}
func (b *Battle) finished() bool {
	if b.Over {
		return true
	}
	alive := 0
	for _, f := range b.Fighters[1:] {
		if f.HP > 0 {
			alive++
		}
	}
	if b.Fighters[0].HP <= 0 || alive == 0 {
		b.Over, b.Win = true, b.Fighters[0].HP > 0
		b.say(Happening{What: "end", Kind: strings.TrimSpace(map[bool]string{true: "win", false: "lost"}[b.Win]), Win: b.Win})
	}
	return b.Over
}
