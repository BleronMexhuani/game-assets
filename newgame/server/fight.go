package main

import (
	"errors"
	"fmt"
	"math"
	"strings"
)

// One fight, played by the original rules. Everything the old game did on the screen is written down as a list of steps with their moment;
// the page shows them.

type Step struct {
	At     int     `json:"at"` // frames, 24 a second
	What   string  `json:"what"`
	Who    int     `json:"who"`
	To     int     `json:"to"`
	Text   string  `json:"text,omitempty"`
	Kind   string  `json:"kind,omitempty"`
	File   string  `json:"file,omitempty"`
	Pos    string  `json:"pos,omitempty"`
	HP     *int    `json:"hp,omitempty"`
	MaxHP  int     `json:"maxHp,omitempty"`
	CP     int     `json:"cp"`
	MaxCP  int     `json:"maxCp,omitempty"`
	SP     int     `json:"sp,omitempty"`
	Amount float64 `json:"amount,omitempty"`
	Bars   []Bar   `json:"bars,omitempty"`
}
type Bar struct {
	Who int     `json:"who"`
	To  float64 `json:"to"`
}
type Mark struct { // something that lasts
	Type  string  `json:"type"`
	Turns float64 `json:"turns"`
	Bad   bool    `json:"bad,omitempty"`
}
type Look struct { // one fighter
	ID       int            `json:"id"`
	Name     string         `json:"name"`
	Level    int            `json:"level"`
	Kind     string         `json:"kind"` // me, enemy, pet, friend
	File     string         `json:"file,omitempty"`
	Class    string         `json:"class,omitempty"`
	HP       int            `json:"hp"`
	MaxHP    int            `json:"maxHp"`
	CP       int            `json:"cp"`
	MaxCP    int            `json:"maxCp"`
	SP       int            `json:"sp"`
	MaxSP    int            `json:"maxSp"`
	Dead     bool           `json:"dead"`
	Cooldown map[string]int `json:"cooldown,omitempty"`
	Marks    []Mark         `json:"marks,omitempty"`
}

type fighter struct {
	id    int
	o     *object
	kind  string
	file  string
	class string
	last  string
	row   *object
}
type Fight struct {
	jutsu   map[*object]string
	r       *rules
	v       *vm
	mode    string
	battle  *object // the class Battle
	me      *object
	who     []*fighter
	steps   []Step
	turn    bool // the player has to choose
	over    string
	pending bool
	gold    float64
	xp      float64
	used    map[string]int         // items
	spots   map[*object][2]float64 // where a fighter stands at rest
	at      map[*object][2]float64 // and now
	quest   *Quest                 // the mission this fight belongs to
	central *object
	main    *object
	clips   []*clip // what runs outside of a fight: the player and the jutsu
}

// table is one of the old HashMaps: find(id), containsKey(id), toArray()
func (f *Fight) table(name string, own func(id string) any) (byKey, asMap *object) {
	src := f.r.tables[name]
	byKey = &object{m: map[string]any{}}
	byKey.lazy = func(k string) any {
		if own != nil {
			if x := own(k); x != nil {
				return x
			}
		}
		if x, ok := src.m[k]; ok {
			return copyOf(x)
		}
		return nil
	}
	asMap = newObj()
	fn := func(k string, g func(a []any) any) {
		asMap.put(k, &function{name: k, native: func(_ any, a []any) any { return g(a) }})
	}
	fn("find", func(a []any) any {
		if x := byKey.get(toStr(arg(a, 0))); x != any(undef) {
			return x
		}
		return nil
	})
	fn("containsKey", func(a []any) any { return byKey.get(toStr(arg(a, 0))) != any(undef) })
	fn("toArray", func(a []any) any {
		l := newList()
		for _, k := range src.keys {
			l.arr = append(l.arr, byKey.get(k))
		}
		return l
	})
	return
}

type Ninja struct { // what the rules need to know about the player
	Name                                   string
	Level, XP, Gold, Rank, Gender          int
	Fire, Water, Wind, Earth, Lightning    int
	Weapon, Back, Clothes, Hair, Accessory string
	Jutsu                                  []string
	Items                                  map[string]int
	Row                                    func(table, id string) any // changed or new rows
}

func safe(what string, do func()) (err error) {
	defer func() {
		if e := recover(); e != nil {
			if t, ok := e.(*thrown); ok {
				s := toStr(t.v)
				if o, ok := t.v.(*object); ok {
					s = toStr(o.get("message"))
				}
				err = fmt.Errorf("%s: %s", what, s)
				return
			}
			if x, ok := e.(error); ok {
				err = fmt.Errorf("%s: %w", what, x)
				return
			}
			err = fmt.Errorf("%s: %v", what, e)
		}
	}()
	do()
	return nil
}

func (r *rules) fight(n Ninja, enemies []string, mode string, seed int64) (f *Fight, err error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	f = &Fight{r: r, v: newVM(seed, r.lib...), mode: mode, jutsu: map[*object]string{}, used: map[string]int{}, spots: map[*object][2]float64{}, at: map[*object][2]float64{}}
	if e := safe("start", func() {
		f.setup(n)
		rows := []*object{}
		for _, id := range enemies {
			row, _ := f.v.callMethod(f.main.m["ENEMY_DATA"], "find", id).(*object)
			if row == nil {
				panic(errors.New("there is no enemy " + id))
			}
			rows = append(rows, row)
		}
		f.begin(rows)
	}); e != nil {
		return f, e
	}
	return f, nil
}

const myID = 1

// setup makes the player and the tables. After it one fight, or all fights of a mission, can begin.
func (f *Fight) setup(n Ninja) {
	v := f.v
	f.host()
	central := v.class("Central", nil).self
	main := v.class("Main", nil).self
	f.central, f.main = central, main
	v.set(central, "main", main)
	f.battle = v.class("Battle", nil).self
	v.set(central, "battle", f.battle)
	for k, n := range map[string]string{"mission": "Mission", "skill": "Skill"} {
		if c := v.class(n, nil); c != nil {
			v.set(central, k, c.self)
		}
	}
	for _, k := range []string{"panel", "map", "token", "sns", "clan", "socket"} {
		v.set(central, k, &object{ghost: k, loose: true, m: map[string]any{}})
	}
	own := func(t string) func(string) any {
		if n.Row == nil {
			return nil
		}
		return func(id string) any { return n.Row(t, id) }
	}
	for name, t := range map[string]string{"WEAPON_DATA": "weapon", "BACK_ITEM_DATA": "back", "ACCESSORY_DATA": "accessory", "GEAR_SET_DATA": "gearset", "ITEM_DATA": "item", "ENEMY_DATA": "enemy", "PET_DATA": "pet"} {
		_, m := f.table(t, own(t))
		main.m[name] = m
	}
	for name, t := range map[string]string{"SKILL_DATA": "skill", "BLOODLINE_DATA": "bloodline", "BLOODLINE_SKILL_DATA": "bloodlineSkill", "SENJUTSU_DATA": "senjutsu", "SENJUTSU_SKILL_DATA": "senjutsuSkill", "MISSION_DATA": "mission", "BODY_SET_BOY": "bodyset", "BODY_SET_GIRL": "bodysetGirl"} {
		main.m[name], _ = f.table(t, own(t))
	}
	for name, t := range map[string]string{"BLOODLINE_SKILL_DATA_ARR": "bloodlineSkill", "SENJUTSU_SKILL_DATA_ARR": "senjutsuSkill"} {
		main.m[name] = v.callMethod(func() *object { _, m := f.table(t, nil); return m }(), "toArray")
	}
	main.m["langLib"] = f.r.langLib()
	main.m["proc"] = v.create("MainProcess")
	v.callMethod(main.m["proc"], "initConstant")

	d := v.create("DBCharacter")
	set := func(k string, x any) { d.m[k] = x }
	set("character_id", float64(myID))
	set("character_name", n.Name)
	set("character_level", float64(n.Level))
	set("character_xp", float64(n.XP))
	set("character_gold", float64(n.Gold))
	set("character_rank", float64(n.Rank))
	set("character_gender", float64(n.Gender))
	for k, x := range map[string]int{"fire": n.Fire, "water": n.Water, "wind": n.Wind, "earth": n.Earth, "lightning": n.Lightning} {
		set("character_"+k, float64(x))
	}
	parts := newObj("weapon", n.Weapon, "back", n.Back, "accessory", n.Accessory)
	set("character_body_parts", parts)
	set("character_body_set", n.Clothes)
	set("character_hair", n.Hair)
	jutsu := newList()
	for _, j := range n.Jutsu {
		jutsu.arr = append(jutsu.arr, j)
	}
	set("character_skills", jutsu)
	items := newObj()
	for k, c := range n.Items {
		items.put(k, float64(c))
	}
	inv := newObj("item", items)
	for _, k := range []string{"skill", "weapon", "body_set", "back", "hair", "accessory", "essence", "material", "pet"} {
		inv.put(k, newObj())
	}
	set("character_inventory", inv)
	for _, k := range []string{"bloodline", "senjutsu", "character_senjutsu", "character_skill_talent", "character_skill_resistance"} {
		set(k, newList())
	}
	f.me = v.create("Character", d)
	main.m["mainChar"] = f.me
	f.who = append(f.who, &fighter{id: myID, o: f.me, kind: "me"})
	base, err := f.r.file("actions", "action_base")
	if err != nil {
		panic(err)
	}
	v.callMethod(f.me, "setActionBase", v.construct(v.class("ActionBase", base), nil))
	f.me.m["skillSwfArr"] = newList()
	for _, j := range n.Jutsu {
		f.addJutsu(main, j)
	}

	f.clips = append([]*clip{}, v.clips...)
}

// begin starts a fight against these enemies and plays it until the player has to choose
func (f *Fight) begin(enemies []*object) {
	v := f.v
	f.over, f.turn, f.gold, f.xp, f.steps, f.used = "", false, 0, 0, nil, map[string]int{}
	f.who, v.timers, v.now = f.who[:1], nil, 0
	f.who[0].last, f.who[0].o.m["isDead"] = "", false
	v.clips = append([]*clip{}, f.clips...)
	scene := f.scene()
	v.callMethod(f.battle, "initBattle", scene)
	v.set(f.battle, "type", "local")
	v.set(f.central, "client", v.class("Client", nil).self)
	client := v.callMethod(v.class("Client", nil).self, "getInstance")
	v.callMethod(client, "joinRoom")
	if l, ok := f.main.m["_partyMembers"].(*object); ok && l != nil { // those who fight on your side in a mission
		for i, x := range l.arr {
			o, ok := x.(*object)
			if !ok || o == nil || i > 1 {
				continue
			}
			row, _ := o.m["_npcObj"].(*object)
			w := &fighter{id: 10 + i, o: o, kind: "friend", row: row, file: toStr(row.get("swfName")), class: toStr(row.get("clsName"))}
			o.m["dbChar"].(*object).put("character_id", float64(w.id))
			if b, ok := o.m["actionBase"].(*object); ok && b.mc != nil {
				v.clips = append(v.clips, b.mc)
			}
			f.who = append(f.who, w)
			v.callMethod(o, "restoreOriginalStatus")
			o.m["isDead"] = false
			v.callMethod(o, "setCharMc", scene.get(fmt.Sprintf("partyMc_%d", i+1)).(*object).get("charMc"))
			v.callMethod(f.battle, "addParty", o)
		}
	}
	for i, row := range enemies {
		row.put("PvEID", float64(100+i))
		e := v.create("Enemy", row)
		f.who = append(f.who, &fighter{id: 100 + i, o: e, kind: "enemy", row: row, file: toStr(row.get("swfName")), class: toStr(row.get("clsName"))})
		v.callMethod(f.battle, "addEnemy", e)
	}
	if f.quest == nil {
		v.callMethod(f.me, "restoreOriginalStatus")
	}
	v.callMethod(f.battle, "startBattle")
	f.run()
}

func (f *Fight) addJutsu(main *object, id string) {
	row, _ := f.v.get(main.m["SKILL_DATA"], id).(*object)
	if row == nil {
		return
	}
	name := toStr(row.get("swfName"))
	file, err := f.r.file("skills", name)
	if err != nil {
		return
	}
	for n := range file.clips {
		if strings.EqualFold(n, name) {
			if c := f.v.class(n, file); c != nil {
				o := f.v.construct(c, nil)
				f.jutsu[o] = name
				f.v.callMethod(f.me, "setSkillSwf", o)
			}
			return
		}
	}
}

// scene is the battle screen of the old game: only what is asked about where the fighters stand
func (f *Fight) scene() *object {
	top := &object{ghost: "battleMc", loose: true, m: map[string]any{}}
	top.put("stage", &object{ghost: "stage", loose: true, m: map[string]any{}})
	if f.quest != nil && f.quest.id == "msn135" { // the place changes its element, and the enemies with it
		bg, fn := &object{ghost: "bg", loose: true, m: map[string]any{"currentLabel": "bg_1"}}, func(name string, g func(a []any) any) *function {
			return &function{name: name, native: func(_ any, a []any) any { return g(a) }}
		}
		bg.put("gotoAndPlay", fn("gotoAndPlay", func(a []any) any {
			bg.m["currentLabel"] = toStr(arg(a, 0))
			f.step(Step{What: "place", Kind: toStr(arg(a, 0))})
			return undef
		}))
		top.put("bgHolder", &object{ghost: "bgHolder", loose: true, m: map[string]any{"getChildByName": fn("getChildByName", func([]any) any { return bg })}})
	}
	for name, at := range map[string][2]float64{"playerMc_1": {190, 352.6}, "partyMc_1": {63.2, 274.45}, "partyMc_2": {63.2, 431.45}, "playerPetMc": {85.2, 339.4}, "partyPetMc1": {17.3, 259.1}, "partyPetMc2": {22.2, 416.95}, "enemyMc_1": {803.35, 360}, "enemyMc_2": {912.35, 273}, "enemyMc_3": {912.15, 427.05}, "enemyPetMc_1": {882.4, 341.75}, "enemyPetMc_2": {932.15, 257.9}, "enemyPetMc_3": {933.15, 409.9}} {
		p := &object{ghost: name, loose: true, m: map[string]any{}}
		c := &object{ghost: "charMc", loose: true, m: map[string]any{}}
		c.put("x", at[0])
		c.put("y", at[1])
		c.put("parent", p)
		p.put("name", name)
		p.put("charMc", c)
		p.put("parent", top)
		top.put(name, p)
	}
	return top
}

func (f *Fight) idOf(x any) int {
	for _, w := range f.who {
		if x == any(w.o) {
			return w.id
		}
	}
	return 0
}

// moved writes down who went to the enemy, and who came back
func (f *Fight) moved() {
	for _, w := range f.who {
		c, ok := w.o.m["charMc"].(*object)
		if !ok || c == nil {
			continue
		}
		now := [2]float64{c.num("x"), c.num("y")}
		if _, ok := f.spots[c]; !ok {
			f.spots[c], f.at[c] = now, now
		}
		if f.at[c] != now {
			f.at[c] = now
			k := "go"
			if now == f.spots[c] {
				k = "home"
			}
			s := Step{What: "move", Who: w.id, To: f.other(w.id), Kind: k}
			if a, ok := w.o.m["battleAction"].(*object); ok && a != nil {
				s.Pos = toStr(orEmpty(a.get("posType")))
			}
			f.step(s)
		}
	}
}
func (f *Fight) step(s Step) { s.At = f.v.now; f.steps = append(f.steps, s) }
func (f *Fight) other(who int) int {
	if d, ok := f.battle.m["defender"].(*object); ok {
		return f.idOf(d)
	}
	return who
}

// host answers what the old code asks from Flash, the screen and the internet
func (f *Fight) host() {
	v, h := f.v, f.v.host
	fn := func(name string, g func(a []any) any) *function {
		return &function{name: name, native: func(_ any, a []any) any { return g(a) }}
	}
	mute := func(names ...string) {
		for _, n := range names {
			h[n] = &object{ghost: n, loose: true, m: map[string]any{}}
		}
	}
	mute("Capabilities", "ExternalInterface", "Security", "Mouse", "System", "Out", "Sha1Encrypt", "JSON", "Keyboard", "TrackingSystem", "Achievement", "TweenGroup", "Timer", "Sound", "CreateFilter", "GoogleAnalyticsAPI", "Mixer")
	h["Out"].(*object).put("enabled", false)
	h["Out"].(*object).put("error", fn("error", func(a []any) any {
		s := []string{}
		for _, x := range a {
			s = append(s, toStr(x))
		}
		v.missing["ERROR "+strings.Join(s, " ")]++
		return undef
	}))
	same := fn("encrypt", func(a []any) any { return toStr(arg(a, 0)) })
	h["Sha1Encrypt"].(*object).put("encrypt", same)
	h["Point"] = fn("Point", func(a []any) any { return newObj("x", toNum(arg(a, 0)), "y", toNum(arg(a, 1))) })
	h["MovieClip"] = &object{ghost: "MovieClip", m: map[string]any{}}
	arr := h["Array"].(*function)
	_ = arr
	seconds := func(x any) int { return int(math.Round(toNum(x) * 24)) }
	later := func(a []any) any { // TweenLite.to(what, seconds, { ..., onComplete })
		o, _ := arg(a, 0).(*object)
		vars, _ := arg(a, 2).(*object)
		if vars == nil {
			return nil
		}
		v.after(max(1, seconds(arg(a, 1))+seconds(orZero(vars.get("delay")))), func() {
			if o != nil {
				for _, k := range vars.keys {
					if k != "" && k != "ease" && !strings.HasPrefix(k, "on") && k != "delay" {
						v.set(o, k, vars.m[k])
					}
				}
			}
			if g, ok := vars.get("onComplete").(*function); ok {
				p, _ := vars.get("onCompleteParams").(*object)
				if p != nil {
					v.call(g, nil, p.arr)
				} else {
					v.call(g, nil, nil)
				}
			}
		})
		return nil
	}
	tween := &object{ghost: "TweenLite", loose: true, m: map[string]any{}}
	tween.put("to", fn("to", later))
	tween.put("from", fn("from", later))
	tween.put("delayedCall", fn("delayedCall", func(a []any) any {
		p, _ := arg(a, 2).(*object)
		v.after(max(1, seconds(arg(a, 0))), func() {
			if g, ok := arg(a, 1).(*function); ok {
				if p != nil {
					v.call(g, nil, p.arr)
				} else {
					v.call(g, nil, nil)
				}
			}
		})
		return nil
	}))
	h["TweenLite"], h["TweenMax"] = tween, tween
	h["setTimeout"] = fn("setTimeout", func(a []any) any {
		v.after(max(1, int(toNum(arg(a, 1))*24/1000)), func() {
			if g, ok := arg(a, 0).(*function); ok {
				v.call(g, nil, append([]any{}, a[min(2, len(a)):]...))
			}
		})
		return 1.0
	})
	h["clearTimeout"] = fn("clearTimeout", func(a []any) any { return undef })
	h["getTimer"] = fn("getTimer", func(a []any) any { return float64(v.now) * 1000 / 24 })

	put := func(name string, g func(this *object, a []any) any) {
		v.replace[name] = func(this any, a []any) any { o, _ := this.(*object); return g(o, a) }
	}
	none := func(names ...string) {
		for _, n := range names {
			put(n, func(*object, []any) any { return undef })
		}
	}
	none("Battle.changeBg", "Battle.checkLoadingQuit", "Battle.trackSkillType", "Battle.updateSPButton", "Battle.enableSPButton", "Battle.disableSPButton", "Battle.refreshGearBtn", "Battle.enableButtons", "Battle.stallWatchdog",
		"CharacterDisplay.moveToFront", "CharacterDisplay.showCmdDisplay", "CharacterDisplay.hideCmdDisplay", "CharacterDisplay.displaySelection", "CharacterDisplay.hideSelection", "CharacterDisplay.enableSelection", "CharacterDisplay.disableSelection",
		"CharacterDisplay.resetCharMc", "Character.setupFace", "SkillBase.initShandowCharacter", "SkillBase.playSpecialEffect", "Battle.addSpecialEffect", "Battle.removeSpecialEffect", "Main.playBattleEffect")
	for _, n := range []string{"Character.getStaticFullBody", "Enemy.getStaticFullBody", "Pet.getStaticFullBody", "Npc.getStaticFullBody", "Character.getHead"} {
		put(n, func(*object, []any) any {
			return &object{ghost: "picture", loose: true, m: map[string]any{"x": 0.0, "y": 0.0, "width": 100.0, "height": 200.0, "scaleX": 1.0, "scaleY": 1.0}}
		})
	}
	put("Character.securityCheck", func(*object, []any) any { return true })
	put("CharacterDisplay.getHitArea", func(*object, []any) any { return newObj("width", 100.0, "height", 200.0) })
	put("CharacterDisplay.updateBattleFrame", func(o *object, a []any) any {
		if id := f.idOf(o); id > 0 {
			f.bars(id, o)
		}
		return undef
	})
	put("CharacterDisplay.showOverheadNumber", func(o *object, a []any) any {
		if s := plain(arg(a, 1)); s != "" {
			f.step(Step{What: "word", Who: f.idOf(o), Kind: toStr(arg(a, 0)), Text: s})
		}
		return undef
	})
	put("Enemy.getEnemySwf", func(_ *object, a []any) any {
		row, _ := arg(a, 0).(*object)
		file, err := f.r.file("enemies", toStr(row.get("swfName")))
		if err != nil {
			panic(err)
		}
		cls := toStr(row.get("clsName"))
		c := v.class(cls, file)
		if c == nil {
			for n := range file.clips {
				if strings.EqualFold(n, cls) {
					c = v.class(n, file)
				}
			}
		}
		if c == nil {
			panic(errors.New("the enemy " + cls + " is not in its file"))
		}
		return v.construct(c, nil)
	})
	put("Battle.tweenATB", func(_ *object, a []any) any {
		s := Step{What: "bars", Amount: toNum(arg(a, 0))}
		if l, ok := arg(a, 1).(*object); ok {
			for _, x := range l.arr {
				o := x.(*object)
				s.Bars = append(s.Bars, Bar{int(o.num("charId")), o.num("moveTo")})
			}
		}
		f.step(s)
		v.after(max(1, seconds(s.Amount)), func() { v.callMethod(f.battle, "tweenATBFinish") })
		return undef
	})
	put("Battle.onPlayerCommand", func(*object, []any) any {
		if f.quest != nil && f.quest.event("BattleShowActionBar") && (f.over != "" || f.quest.stage != nil) {
			return undef // the mission speaks first
		}
		f.turn = true
		f.step(Step{What: "turn", Who: myID})
		return undef
	})
	put("Battle.onBattle", func(*object, []any) any { f.turn = false; return undef })
	put("Battle.callBattleFinishHAV", func(_ *object, a []any) any {
		if f.quest != nil && f.over == "" {
			f.quest.told = f.quest.event("BattleFinish")
		}
		f.finish()
		return undef
	})
	info := func(_ *object, a []any) any {
		if s := plain(arg(a, 0)); s != "" && s != "undefined" {
			f.step(Step{What: "info", Text: s})
		}
		return undef
	}
	put("Main.getLib", func(_ *object, a []any) any {
		return &object{ghost: toStr(arg(a, 0)), loose: true, m: map[string]any{}}
	})
	put("Main.showInfo", info)
	put("Battle.battleRun", func(*object, []any) any { f.over = "fled"; f.step(Step{What: "fled"}); return undef })
	put("Main.battleRun", func(*object, []any) any { f.over = "fled"; f.step(Step{What: "fled"}); return undef })
	put("Main.onError", func(_ *object, a []any) any {
		panic(fmt.Errorf("the rules report an error: %s (in %s)", toStr(arg(a, 0)), strings.Join(v.stack[max(0, len(v.stack)-5):], " > ")))
	})
	none("Main.updateMenu", "Main.hideMenu", "Main.disableMenu", "Main.enableMenu", "Main.invisibleMapSideBtn", "Main.showMapCoin", "Main.hidePopupSpecialHpBar", "Main.showPopupSpecialHpBar", "Main.updateLvStatusBar", "Main.showAmfLoading", "Main.hideAmfLoading")
	put("Main.dispatchGameEvent", func(*object, []any) any { return false })
	for _, k := range []string{"mapMenu", "tracking", "achievement", "amfClient", "account", "dataParser"} {
		o := &object{ghost: k, loose: true, m: map[string]any{}}
		put("Main."+k, func(*object, []any) any { return o })
	}
	// the two shortcuts of the easier ways to play
	put("CharacterBase.updateHP", func(o *object, a []any) any {
		n, hp := toNum(arg(a, 0)), v.callMethod(o, "getData", "character_hp")
		mine := o.num("type") == 1
		if n < 0 && mine && f.mode != "normal" {
			return hp
		}
		if n < 0 && !mine && o.num("type") == 4 && f.mode == "easy" {
			v.callMethod(o, "updateData", "character_hp", 0.0)
			return 0.0
		}
		return f.original("CharacterBase", "updateHP", o, a)
	})
	v.onLabel = f.label
}

// original runs a method of the old game that is replaced here
func (f *Fight) original(class, name string, this *object, a []any) any {
	c := f.v.class(class, nil)
	t, ok := c.all[name]
	if !ok {
		t, _ = c.staticTrait(name, 1)
	}
	return f.v.call(&function{name: name, meth: c.def.abc.methods[t.id], scope: []any{c.self}, home: c}, this, a)
}
func orZero(x any) any {
	if x == any(undef) || x == nil {
		return 0.0
	}
	return x
}

func (f *Fight) bars(id int, o *object) {
	v := f.v
	n := func(k string) int { return int(toInt(v.get(o, k))) }
	hp := n("hp")
	s := Step{What: "life", Who: id, HP: &hp, MaxHP: n("maxHP"), CP: n("cp"), MaxCP: n("maxCP"), SP: n("sp")}
	for i := len(f.steps) - 1; i >= 0; i-- {
		if p := f.steps[i]; p.What == "life" && p.Who == id {
			if *p.HP == hp && p.MaxHP == s.MaxHP && p.CP == s.CP && p.MaxCP == s.MaxCP && p.SP == s.SP {
				return
			}
			break
		}
	}
	f.step(s)
}

// label: a clip was told to play from a label. For the page that is a move of a fighter, or a jutsu.
func (f *Fight) label(o *object, label string) {
	for _, w := range f.who {
		if o == w.o.m["actionBase"] {
			if label == "standby" && w.last == label {
				return
			}
			w.last = label
			s := Step{What: "play", Who: w.id, To: f.other(w.id), Kind: label}
			if a, ok := w.o.m["battleAction"].(*object); ok && strings.HasPrefix(label, "attack") {
				s.Pos = toStr(orEmpty(a.get("posType")))
			}
			f.step(s)
			return
		}
	}
	if name := f.jutsu[o]; name != "" && label == "2" {
		f.who[0].last = ""
		s := Step{What: "jutsu", Who: myID, To: f.other(myID), File: name}
		if a, ok := f.battle.m["attacker"].(*object); ok {
			if a, ok := a.m["battleAction"].(*object); ok {
				s.Pos = toStr(orEmpty(a.get("posType")))
			}
		}
		f.step(s)
	}
}
func orEmpty(x any) any {
	if empty(x) {
		return ""
	}
	return x
}

func (f *Fight) run() {
	v := f.v
	quiet := 0
	for i := 0; i < 24*180; i++ {
		if f.turn || f.over != "" || f.quest != nil && f.quest.stage != nil {
			return
		}
		n := len(f.steps)
		v.tick()
		f.moved()
		if len(f.steps) == n && len(v.timers) == 0 {
			if quiet++; quiet%72 == 0 { // somebody has forgotten to say that he is ready: the old game had a watchdog for this
				if toBool(v.callMethod(f.battle, "isAllActionFinish")) {
					v.callMethod(f.battle, "actionFinish_CB")
				} else {
					f.original("Battle", "stallWatchdog", f.battle, nil)
				}
			}
			if quiet > 24*25 {
				panic(errors.New("nothing happens any more"))
			}
		} else {
			quiet = 0
		}
	}
	panic(errors.New("this goes on for too long"))
}

func (f *Fight) finish() {
	if f.over != "" {
		return
	}
	f.over = "lost"
	alive := false
	for _, w := range f.who {
		if w.kind == "enemy" && !toBool(w.o.m["isDead"]) && toNum(f.v.get(w.o, "hp")) > 0 {
			alive = true
		}
	}
	if alive && f.quest != nil && !toBool(f.me.m["isDead"]) { // some missions are won earlier: the Orochi needs only half
		if l, ok := f.battle.m["enemyArr"].(*object); ok && l != nil {
			alive = !toBool(f.v.callMethod(f.battle, "isBattleWin"))
		}
	}
	if !alive {
		f.over = "won"
		for _, w := range f.who {
			if w.kind == "enemy" {
				pay := func(own, get string) float64 { // what the administrator wrote, or what the enemy itself says
					if x := w.row.get(own); x != any(undef) && x != nil {
						return toNum(x)
					}
					if n := toNum(f.v.get(w.o, get)); n == n {
						return n
					}
					return 0
				}
				f.gold += pay("ownGold", "rewardGold")
				f.xp += pay("ownXP", "rewardXP")
			}
		}
	}
	f.step(Step{What: f.over})
}

// act is what the player does. The answer is the list of steps until it is the player's turn again.
func (f *Fight) act(what, id string, target int) ([]Step, error) {
	f.r.mu.Lock()
	defer f.r.mu.Unlock()
	if f.over != "" {
		return nil, errors.New("this fight is over")
	}
	f.steps = nil
	f.v.now = 0
	for _, t := range f.v.timers {
		t.at = max(1, t.at)
	}
	err := safe(what, func() {
		v := f.v
		for _, w := range f.who {
			if w.id == target && w.kind == "enemy" && !toBool(w.o.m["isDead"]) {
				f.battle.m["selectedTarget"], f.battle.m["defender"] = w.o, w.o
			}
		}
		switch what {
		case "attack":
			v.callMethod(f.battle, "onAttack", nil)
		case "charge":
			v.callMethod(f.battle, "onCharge", nil)
		case "pass":
			v.callMethod(f.battle, "onPass")
		case "dodge":
			v.callMethod(f.battle, "onDodge", nil)
		case "jutsu":
			n := -1
			if l, ok := v.callMethod(f.me, "getSkillListArr").(*object); ok {
				for i, x := range l.arr {
					if toStr(x) == id {
						n = i
					}
				}
			}
			if n < 0 {
				panic(errors.New("you did not equip this jutsu"))
			}
			v.callMethod(f.battle, "onSkill", newObj("currentTarget", newObj("name", fmt.Sprintf("skill_%d", n))))
		case "item":
			if n := toNum(f.items().get(id)); n != n || n < 1 {
				panic(errors.New("you do not have this"))
			}
			v.callMethod(f.battle, "useItem", id)
			if !f.turn {
				f.used[id]++
				f.items().put(id, toNum(f.items().get(id))-1)
			}
		case "run":
			v.callMethod(f.battle, "checkRun")
		default:
			panic(errors.New("unknown action " + what))
		}
		if !f.turn {
			f.run()
		}
	})
	return f.steps, err
}

func (f *Fight) items() *object {
	if d, ok := f.me.m["dbChar"].(*object); ok {
		if i, ok := d.get("character_inventory").(*object); ok {
			if x, ok := i.get("item").(*object); ok {
				return x
			}
		}
	}
	return newObj()
}

func (f *Fight) nameOf(w *fighter) string {
	if x, ok := w.row.get("ownName").(string); ok { // written by the administrator
		return x
	}
	return plain(f.v.callMethod(w.o, "getCharacterName"))
}

func (f *Fight) looks() []Look {
	v, out := f.v, []Look{}
	for _, w := range f.who {
		n := func(k string) int { return int(toInt(v.get(w.o, k))) }
		l := Look{ID: w.id, Kind: w.kind, File: w.file, Class: w.class, Name: f.nameOf(w), Level: int(toInt(v.callMethod(w.o, "getLevel"))),
			HP: n("hp"), MaxHP: n("maxHP"), CP: n("cp"), MaxCP: n("maxCP"), SP: n("sp"), MaxSP: n("maxSP"), Dead: toBool(w.o.m["isDead"]), Cooldown: map[string]int{}}
		if c, ok := w.o.m["battleSkillCooldown"].(*object); ok {
			for _, k := range c.keys {
				if k != "" && toNum(c.m[k]) > 0 {
					l.Cooldown[k] = int(toNum(c.m[k]))
				}
			}
		}
		for _, k := range []string{"battleBuff", "battleDebuff"} {
			if c, ok := w.o.m[k].(*object); ok {
				for _, t := range c.keys {
					if e, ok := c.m[t].(*object); ok && t != "" && e.num("duration") > 0 {
						l.Marks = append(l.Marks, Mark{t, e.num("duration"), k == "battleDebuff"})
					}
				}
			}
		}
		out = append(out, l)
	}
	return out
}
