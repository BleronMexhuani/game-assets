package main

import (
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// A mission, played by its own original code (the file mission_*.swf) and the class Mission of the old game. They decide what comes
// next: talking, a little film or a game, a map to walk on, the way through the forest, or a fight. Each of these is a "stage" here:
// the page shows it and says how it ended.

type Quest struct {
	id      string
	f       *Fight
	file    string  // mission_17
	me      *object // the mission itself
	class   *object // the class Mission
	src     *swfFile
	stage   Row // what the page has to show now, nil = nothing yet
	over    string
	why     string
	lines   []*object // the talk that is shown
	last    int
	todo    []func() // the next step, taken when the old code has come back
	told    bool     // the mission itself goes on after this fight
	ambush  int      // how often somebody attacks on the way through the forest
	met     int
	child   string // the link that was walked into
	place   Row    // the map one is on
	battle  bool   // a fight is on
	enemies []string
	bg      string
	info    []string
}

func (r *rules) mission(n Ninja, row Row2, mode string, seed int64) (q *Quest, err error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	q = &Quest{id: row.str("id"), file: row.str("asset")}
	f := &Fight{r: r, v: newVM(seed, r.lib...), mode: mode, jutsu: map[*object]string{}, used: map[string]int{}, spots: map[*object][2]float64{}, at: map[*object][2]float64{}, quest: q}
	q.f = f
	err = safe("mission", func() {
		f.setup(n)
		if q.src, err = r.file("mission", q.file); err != nil {
			panic(err)
		}
		q.host()
		var c *class
		for k := range q.src.clips {
			if strings.EqualFold(k, q.file) {
				c = f.v.class(k, q.src)
			}
		}
		if c == nil {
			panic(errors.New("the mission is not in its file"))
		}
		timer := f.v.host["Timer"]
		if q.id == "msn35" { // hold out for a minute: the only mission with a clock
			f.v.host["Timer"] = &function{name: "Timer", native: func(_ any, a []any) any { return q.clock(a) }}
		}
		q.me = f.v.alloc(c)
		f.v.stage(q.me)
		q.me.m["id"] = q.id
		f.v.call(&function{name: c.name, meth: c.def.abc.methods[c.def.init], scope: []any{c.self}, home: c}, q.me, nil)
		f.v.host["Timer"] = timer
		q.me.m["id"] = q.id
		f.clips = append(f.clips, q.me.mc)
		q.mend()
		f.v.callMethod(f.me, "restoreOriginalStatus")
		f.v.callMethod(q.class, "setMission", q.id, q.me)
		q.event("")
		q.settle()
	})
	return
}

// mend gives the doors back to missions that have lost them: some files of the Special Jounin exam have the rooms,
// but not where their doors lead to. As everywhere else, link_1 goes on and link_2 goes back.
func (q *Quest) mend() {
	d, ok := q.me.m["mapData"].(*object)
	if !ok || d == nil || d.next(0) != 0 {
		return
	}
	for i := 1; q.src.clips[fmt.Sprintf("Map_%d", i)] != nil; i++ {
		links := newObj()
		for k, to := range map[string]int{"link_1": i + 1, "link_2": i - 1} {
			if q.src.clips[fmt.Sprintf("Map_%d", to)] != nil {
				links.put(k, newObj("map", float64(to), "x", map[bool]float64{true: 120, false: 650}[to > i], "y", 330.0))
			}
		}
		d.put(fmt.Sprintf("map_%d", i), links)
	}
}

// event asks the mission what happens now. True: it has something to say.
func (q *Quest) event(name string) bool {
	var x any
	if name != "" {
		x = name
	}
	return toBool(q.f.v.callMethod(q.class, "dispatchGameEvent", x))
}

// later puts a step aside until the old code has come back: a step may begin a fight, and that must not happen inside another one
func (q *Quest) later(do func()) { q.todo = append(q.todo, do) }

// settle goes on until there is something to show
func (q *Quest) settle() {
	for i := 0; i < 200; i++ {
		if len(q.todo) > 0 {
			do := q.todo[0]
			q.todo = q.todo[1:]
			do()
			continue
		}
		if q.stage != nil || q.over != "" || q.battle {
			return
		}
		break
	}
	if q.stage == nil && q.over == "" && !q.battle && q.place != nil { // only somebody on the map had something to say: walk on
		q.look()
		return
	}
	if q.stage == nil && q.over == "" && !q.battle {
		q.over, q.why = "failed", "The mission has come to nothing."
	}
}

// enter is what the village did when one came back to it: the mission hears of it
func (q *Quest) enter() {
	q.place = nil
	q.later(func() {
		heard := q.event("EnterMap")
		q.f.v.callMethod(q.f.me, "restoreOriginalStatus")
		if !heard && q.stage == nil && q.over == "" && len(q.todo) == 0 {
			q.over, q.why = "failed", "You are back in the village without having finished the mission."
		}
	})
}

func (q *Quest) host() {
	f, v := q.f, q.f.v
	q.class = v.class("Mission", nil).self
	v.set(f.central, "mission", q.class)
	put := func(name string, g func(this *object, a []any) any) {
		v.replace[name] = func(this any, a []any) any { o, _ := this.(*object); return g(o, a) }
	}
	fn := func(name string, g func(a []any) any) *function {
		return &function{name: name, native: func(_ any, a []any) any { return g(a) }}
	}
	// the stages of the old main film
	doc := &object{ghost: "mainMc", loose: true, m: map[string]any{}}
	for _, k := range []string{"gotoMap", "gotoPanel"} {
		doc.put(k, fn(k, func([]any) any { q.enter(); return undef }))
	}
	doc.put("gotoMapMission", fn("gotoMapMission", func([]any) any { q.later(q.showMap); return undef }))
	doc.put("gotoEngage", fn("gotoEngage", func([]any) any { q.later(q.walk); return undef }))
	doc.put("dialogueMc", &object{ghost: "dialogueMc", loose: true, m: map[string]any{"show": fn("show", func(a []any) any { q.talk(arg(a, 0), int(toInt(arg(a, 1)))); return undef })}})
	f.main.m["mainMc"] = doc
	put("Main.getMainMc", func(*object, []any) any { return doc })
	delete(v.replace, "Main.dispatchGameEvent")
	for _, k := range []string{"Main.getHash", "Main.gk", "Main._srk", "Mission._msk", "Mission._frk"} { // checks of the online game
		put(k, func(*object, []any) any { return "" })
	}
	for _, k := range []string{"Main.showMapCoin", "Main.stopMusic", "Main.updateGold", "Battle.showTutorialTips", "Main.showConfirmation", "Main.showOk"} {
		put(k, func(*object, []any) any { return undef })
	}
	put("Main.showDeadPopup", func(*object, []any) any { return undef })
	put("Main.showAmfLoading", func(*object, []any) any { return undef })
	put("Main.loadSwf", func(_ *object, a []any) any {
		if g, ok := arg(a, 1).(*function); ok {
			v.call(g, nil, []any{nil})
		}
		return undef
	})
	put("Main.playCinematics", func(_ *object, a []any) any { // a film, or one of the little games
		o, _ := arg(a, 0).(*object)
		name := ""
		if o != nil && o.class != nil {
			name = o.class.name
		}
		q.stage = Row{"kind": "film", "name": name}
		if g := gameOf(name); g != "" {
			q.stage = Row{"kind": "game", "game": g, "name": name, "hard": number(q.id)}
			if n := toNum(q.me.get("ninjaMindLevel")); n > 0 { // how many signs a seal has, and out of how many
				q.stage["signs"], q.stage["of"] = n, toNum(q.me.get("ninjaMindChoose"))
			}
			if g == "quiz" && o != nil {
				q.stage["questions"] = toJSON(v.get(o, "questions"))
				q.stage["pass"] = max(1, toNum(orZero(v.get(o, "PASS_RATE"))))
			}
		}
		return undef
	})
	put("Main.setEnemy", func(_ *object, a []any) any {
		l, _ := arg(a, 0).(*object)
		q.later(func() { q.fight(l) })
		return undef
	})
	put("Mission.completeMission", func(*object, []any) any { q.over = "done"; return undef })
	put("Mission.failMission", func(*object, []any) any {
		if q.over == "" {
			q.over = "failed"
		}
		return undef
	})
	put("Mission.gotCharacterProfile", func(*object, []any) any { return undef })
	v.replace["Battle.battleFinish"] = func(this any, a []any) any { // some missions end a fight themselves
		if q.battle && f.over == "" {
			f.over = "won"
			f.step(Step{What: "won"})
			q.told = true
		}
		o, _ := this.(*object)
		return f.original("Battle", "battleFinish", o, a)
	}
	put("Battle.setBattleBg", func(o *object, a []any) any {
		q.bg = ""
		if x, ok := arg(a, 0).(*object); ok && x != nil {
			if x.class != nil && x.class.name != "Part" {
				q.bg = x.class.name
			} else if x.ghost != "" && fileName.MatchString(x.ghost) {
				q.bg = "/" + x.ghost // one of the places that belong to the game
			}
		}
		return undef
	})
	put("Main.showInfo", func(_ *object, a []any) any {
		if s := plain(arg(a, 0)); s != "" && s != "undefined" {
			if q.battle {
				f.step(Step{What: "info", Text: s})
			} else {
				q.info = append(q.info, s)
			}
		}
		return undef
	})
	put("GF.removeAllChild", func(_ *object, a []any) any {
		if o, ok := arg(a, 0).(*object); ok && o != nil && o.mc != nil {
			o.m["emptied"] = true
		}
		return undef
	})
	put("GF.removeParent", func(_ *object, a []any) any { return undef })
	put("Npc.getNpcSwf", func(_ *object, a []any) any {
		row, _ := arg(a, 0).(*object)
		file, err := f.r.file("npc", toStr(row.get("swfName")))
		if err != nil {
			panic(err)
		}
		for n := range file.clips {
			if strings.EqualFold(n, toStr(row.get("clsName"))) {
				return v.construct(v.class(n, file), nil)
			}
		}
		panic(errors.New("a friend is not in his file"))
	})
	// asked for by the missions, answered by the server of the old game
	amf := &object{ghost: "amfClient", loose: true, m: map[string]any{}}
	amf.put("service", fn("service", func(a []any) any {
		if toStr(arg(a, 0)) == "CharacterDAO.getCharacterProfileById" { // a fight against yourself
			q.later(q.mirror)
		}
		return undef
	}))
	v.replace["Main.amfClient"] = func(any, []any) any { return amf }
	v.host["MovieClip"] = fn("MovieClip", func(a []any) any {
		if len(a) > 0 {
			return a[0]
		}
		return &object{ghost: "new MovieClip", loose: true, m: map[string]any{}}
	})
	// what the code makes by its name: a map, the picture of somebody who talks
	v.host["getDefinitionByName"] = fn("getDefinitionByName", func(a []any) any {
		if c := v.class(toStr(arg(a, 0)), q.src); c != nil {
			return c.self
		}
		return nil
	})
	v.host["Class"] = fn("Class", func(a []any) any { return arg(a, 0) })
	put("GF.getAsset", func(_ *object, a []any) any { return v.callMethod(q.me, "getAsset", arg(a, 1)) })
	v.child = func() string { return q.child }
}

// clock is a Timer that runs with the fight: a tick each second, and one at the end
func (q *Quest) clock(a []any) any {
	v := q.f.v
	t := &object{ghost: "Timer", loose: true, m: map[string]any{}}
	every, times, turn := int(toNum(arg(a, 0))*24/1000), toNum(arg(a, 1)), 0
	heard := map[string][]*function{}
	t.put("currentCount", 0.0)
	fn := func(k string, g func(a []any)) {
		t.put(k, &function{name: k, native: func(_ any, a []any) any { g(a); return undef }})
	}
	tell := func(k string) {
		for _, g := range heard[k] {
			v.call(g, nil, []any{newObj("type", k)})
		}
	}
	fn("addEventListener", func(a []any) {
		g, _ := arg(a, 1).(*function)
		k := toStr(arg(a, 0))
		if g == nil {
			return
		}
		if !slices.ContainsFunc(heard[k], func(h *function) bool { return same(h, g) }) {
			heard[k] = append(heard[k], g)
		}
	})
	t.put("hasEventListener", &function{name: "hasEventListener", native: func(_ any, a []any) any { return len(heard[toStr(arg(a, 0))]) > 0 }})
	fn("stop", func([]any) { turn++ })
	fn("start", func([]any) {
		turn++
		mine := turn
		var tick func()
		tick = func() {
			if turn != mine {
				return
			}
			n := t.num("currentCount") + 1
			t.put("currentCount", n)
			tell("timer")
			if n >= times {
				turn++
				tell("timerComplete")
				return
			}
			v.after(max(1, every), tick)
		}
		v.after(max(1, every), tick)
	})
	return t
}

// --- talking ---
func (q *Quest) talk(flow any, from int) {
	l, _ := flow.(*object)
	if l == nil {
		return
	}
	lines, me := []any{}, plain(q.f.v.callMethod(q.f.me, "getCharacterName"))
	q.last = from
	for i := from; i < len(l.arr); i++ {
		o, _ := l.arr[i].(*object)
		if o == nil || i > from && toStr(o.get("type")) != "text" {
			break
		}
		npc := "closeup"
		if s, ok := o.get("npc").(string); ok && s != "" {
			npc = s
		}
		if s := strings.TrimSpace(strings.NewReplacer("[playername]", me, "(name)", me).Replace(plain(orEmpty(o.get("text"))))); s != "" {
			lines = append(lines, Row{"text": s, "npc": npc})
		}
		q.last = i
	}
	q.stage = Row{"kind": "talk", "lines": lines}
}

// --- walking on a map ---
func (q *Quest) showMap() {
	q.place = nil
	v := q.f.v
	set, _ := v.callMethod(q.class, "getSetting").(*object)
	s := Row{"kind": "map", "x": 90.0, "y": 300.0, "scale": .5, "dir": -1.0}
	if set != nil {
		if p, ok := set.get("charPos").(*object); ok && p != nil {
			s["x"], s["y"] = p.num("x"), p.num("y")
		}
		for k, n := range map[string]string{"scale": "scale", "dir": "charDir"} {
			if x := toNum(set.get(n)); x == x && x != 0 {
				s[k] = x
			}
		}
	}
	foes := func() []any {
		out := []any{}
		if l, ok := v.callMethod(q.class, "getMapMissionEnemies").(*object); ok && l != nil {
			for i, x := range l.arr {
				o, _ := x.(*object)
				if o == nil || toBool(o.get("died")) {
					continue
				}
				if e, ok := o.get("enemies").(*object); ok && e != nil && len(e.arr) > 0 {
					if r, ok := e.arr[0].(*object); ok && r != nil {
						out = append(out, Row{"n": i, "x": o.num("x"), "y": o.num("y"), "file": toStr(r.get("swfName")), "class": toStr(r.get("clsName")), "count": len(e.arr)})
					}
				}
			}
		}
		return out
	}
	if toNum(v.callMethod(q.class, "getMapMissionType")) != 1 { // one place: the mission is over when everybody is beaten
		l := foes()
		if len(l) == 0 {
			v.callMethod(q.class, "mapMissionFinish")
			return
		}
		s["enemies"], s["scene"], s["exit"], s["walk"] = l, "mission_bg", "exit_area", "walk_area"
		q.stage, q.place = s, s
		return
	}
	v.callMethod(q.me, "clearCurrentMap")
	m, _ := v.callMethod(q.class, "getCurrentMap").(*object) // this may begin a talk: then the map comes after it, or never
	if q.stage != nil || q.over != "" || len(q.todo) > 0 {
		return
	}
	if m == nil || m.class == nil {
		panic(errors.New("a map is missing"))
	}
	v.callMethod(q.class, "setMapMissionEnemies", v.callMethod(q.me, "getEnemiesOnMap"))
	s["enemies"], s["scene"], s["parts"] = foes(), m.class.name, changesOf(m, 0)
	s["links"] = q.links()
	q.stage, q.place = s, s
}

// look shows the same map again, with what has changed on it
func (q *Quest) look() {
	if m, ok := q.me.m["_currentMap"].(*object); ok && m != nil && q.place["parts"] != nil {
		q.place["parts"] = changesOf(m, 0)
	}
	q.stage = q.place
}

// links gives the ways out of a map that lead somewhere
func (q *Quest) links() []string {
	out := []string{}
	if d, ok := q.me.m["mapData"].(*object); ok && d != nil {
		if m, ok := d.get("map_" + toStr(q.me.m["_currentMapIndex"])).(*object); ok && m != nil {
			for _, k := range m.keys {
				if x, ok := m.m[k].(*object); ok && x != nil && x.num("map") > 0 {
					out = append(out, k)
				}
			}
		}
	}
	return out
}

// changesOf collects what the code did to the parts of a picture: hidden, emptied, other words, another frame
func changesOf(o *object, deep int) Row {
	out := Row{}
	for k, x := range o.m {
		p, ok := x.(*object)
		if !ok || p == nil || p.mc == nil && p.ghost == "" || deep > 3 || k == "parent" {
			continue
		}
		r := Row{}
		if b, ok := p.m["visible"].(bool); ok && !b {
			r["hidden"] = true
		}
		if p.m["emptied"] == true {
			r["empty"] = true
		}
		if s, ok := p.m["text"].(string); ok {
			r["text"] = plain(s)
		}
		if p.mc != nil && (p.mc.frame > 1 || p.mc.started > 0) {
			r["frame"], r["still"] = p.mc.frame, !p.mc.playing
		}
		if in := changesOf(p, deep+1); len(in) > 0 {
			r["parts"] = in
		}
		if len(r) > 0 {
			out[k] = r
		}
	}
	return out
}

// --- the way through the forest: somebody attacks a few times, then the goal is reached ---
func (q *Quest) walk() {
	v := q.f.v
	if q.ambush < 0 || q.met == 0 {
		num := func(k string, d float64) float64 {
			if n := toNum(v.get(q.me, k)); n == n && n >= 0 {
				return n
			}
			return d
		}
		lo := num("minEngageNum", 1)
		hi := max(lo, num("maxEngageNum", lo+1))
		q.ambush = int(lo + float64(v.rnd.Intn(int(hi-lo)+1)))
	}
	q.stage = Row{"kind": "run", "met": q.met, "of": q.ambush, "goal": q.met >= q.ambush}
}

// --- fights ---
func (q *Quest) fight(l *object) {
	f := q.f
	rows := []*object{}
	q.enemies = nil
	if l != nil {
		for _, x := range l.arr {
			o, _ := x.(*object)
			if o == nil || len(rows) == 3 {
				continue
			}
			id := strings.ToLower(toStr(o.get("clsName")))
			if r, ok := f.r.tables["enemy"].m[toStr(o.get("id"))].(*object); ok && r != nil && toStr(r.get("clsName")) == toStr(o.get("clsName")) {
				id = toStr(o.get("id"))
			}
			q.enemies = append(q.enemies, id)
			c := copyOf(o).(*object)
			c.put("missionEnemy", true)
			rows = append(rows, c)
		}
	}
	if len(rows) == 0 {
		panic(errors.New("nobody to fight against"))
	}
	if s, ok := q.place["scene"].(string); ok && q.bg == "" { // no place of its own: where one stands
		q.bg = s
	}
	q.battle, q.told, q.place = true, false, nil
	f.begin(rows)
}

// mirror is a fight against somebody who looks like you and is as strong as you
func (q *Quest) mirror() {
	v := q.f.v
	x := toNum(q.class.get("SelfEnemyHPMod"))
	row := newObj("name", plain(v.callMethod(q.f.me, "getCharacterName")), "swfName", "ene_179", "clsName", "Ene_179", "ownName", "Shadow of "+plain(v.callMethod(q.f.me, "getCharacterName")))
	q.enemies = []string{"ene_179"}
	q.battle, q.told = true, false
	v.replace["CharacterDisplay.hpCheck"] = func(any, []any) any { return true } // his HP are not the ones he came with
	put := v.replace["Battle.addEnemy"]
	v.replace["Battle.addEnemy"] = func(this any, a []any) any {
		if e, ok := arg(a, 0).(*object); ok && e != nil {
			if d, ok := e.m["dbChar"].(*object); ok && d != nil {
				hp := toNum(v.get(q.f.me, "maxHP")) * max(1, x) / 2 // the old game gave the double many times your HP, but it had no jutsu to match yours
				for _, k := range []string{"character_max_hp", "character_hp"} {
					v.set(d, k, float64(int(hp)))
				}
			}
		}
		o, _ := this.(*object)
		return q.f.original("Battle", "addEnemy", o, a)
	}
	defer func() {
		if put == nil {
			delete(v.replace, "Battle.addEnemy")
		} else {
			v.replace["Battle.addEnemy"] = put
		}
	}()
	q.f.begin([]*object{row})
}

// go_ is what the page says: how the stage has ended
func (q *Quest) go_(what, id string, n int, x, y float64) error {
	q.f.r.mu.Lock()
	defer q.f.r.mu.Unlock()
	v, was := q.f.v, q.stage
	kind, _ := was["kind"].(string)
	want := map[string]string{"talked": "talk", "filmed": "film", "won": "game", "lost": "game", "go": "run", "meet": "map", "link": "map", "object": "map", "exit": "map"}[what]
	if what == "fought" && (!q.battle || q.f.over == "") || what != "fought" && (want == "" || want != kind) {
		return errors.New("this is not what happens now")
	}
	if what != "fought" { // the mission may have spoken at the end of the fight: that is still to be shown
		q.stage = nil
	}
	q.info, q.f.steps, v.steps = nil, nil, 0
	at := func() {
		if s, ok := v.callMethod(q.class, "getSetting").(*object); ok && s != nil && x > 0 && y > 0 && x < 960 && y < 550 {
			s.put("charPos", newObj("x", x, "y", y))
		}
	}
	return safe("mission", func() {
		switch what {
		case "talked":
			v.callMethod(q.class, "dialogueFinish", float64(q.last))
			if q.battle && q.f.over == "" && q.stage == nil && q.over == "" && len(q.todo) == 0 {
				q.f.run()
				return
			}
			if q.battle && q.f.over == "" && (q.over != "" || len(q.todo) > 0) { // the talk has ended the fight
				q.f.over = "won"
				q.battle = false
			}
		case "won", "lost":
			if strings.HasSuffix(was["name"].(string), "_NM") { // a seal on a map: the mission counts them itself
				if what == "won" {
					q.later(q.showMap)
				} else {
					v.callMethod(q.me, "failMission")
				}
				break
			}
			v.set(q.me, "examSuccess", what == "won")
			v.callMethod(q.class, "finishCinematics")
		case "filmed":
			v.callMethod(q.class, "finishCinematics")
		case "go":
			if q.met >= q.ambush {
				q.met = 0
				v.callMethod(q.class, "engageGoal")
			} else {
				q.met++
				v.callMethod(q.class, "engageEnemy")
			}
		case "meet":
			l, _ := v.callMethod(q.class, "getMapMissionEnemies").(*object)
			if l == nil || n < 0 || n >= len(l.arr) || toBool(l.arr[n].(*object).get("died")) {
				q.stage = was
				panic(errors.New("nobody is there"))
			}
			at()
			v.callMethod(q.class, "setCurrentEnemy", float64(n))
			e := l.arr[n].(*object).get("enemies")
			o, _ := e.(*object)
			q.later(func() { q.fight(o) })
		case "link":
			if l, _ := was["links"].([]string); !slices.Contains(l, id) {
				q.stage = was
				return
			}
			at()
			q.child = id
			v.callMethod(q.class, "hitMapMissionLink", 0.0)
			q.child = ""
			if q.stage == nil {
				q.later(q.showMap)
			}
		case "object":
			at()
			was["x"], was["y"] = x, y
			v.callMethod(q.class, "hitMapObject", id)
		case "exit":
			v.callMethod(q.class, "failMission")
		case "fought":
			q.battle = false
			over := q.f.over
			v.timers = nil
			if _, ok := q.f.battle.m["enemyArr"].(*object); ok {
				safe("end", func() { v.callMethod(q.f.battle, "battleFinish") })
			}
			if q.told {
				break
			}
			run := v.replace["Main.battleRun"]
			delete(v.replace, "Main.battleRun")
			v.callMethod(q.f.main, map[string]string{"won": "battleWin", "lost": "battleLose", "fled": "battleRun"}[over])
			v.replace["Main.battleRun"] = run
		}
		q.settle()
	})
}

// --- which little game stands for which of the old ones ---
func gameOf(class string) string {
	i := strings.LastIndexByte(class, '_')
	if !strings.HasPrefix(class, "Mission_") || i < 8 {
		return ""
	}
	if strings.HasPrefix(class, "Mission_279") {
		return "code"
	}
	if strings.HasPrefix(class, "Mission_280") {
		return "balance"
	}
	if strings.HasPrefix(class, "Mission_281") {
		return "odd"
	}
	if class == "Mission_55_MC" {
		return "quiz"
	}
	switch class[i+1:] {
	case "MC":
		return "order"
	case "MF", "SM":
		if strings.HasPrefix(class, "Mission_202") || strings.HasPrefix(class, "Mission_228") {
			return "path"
		}
		if strings.HasPrefix(class, "Mission_251") || strings.HasPrefix(class, "Mission_269") {
			return "balance"
		}
		return "pairs"
	case "NM":
		return "code"
	case "PH", "GS":
		return "odd"
	case "SG", "FC":
		return "hunt"
	case "HV", "CP":
		return "balance"
	case "BD":
		return "path"
	}
	return ""
}

// --- the list of the missions ---
var exams = []struct {
	name  string
	rank  int // the rank it gives
	needs int // the rank one must have
	list  string
}{
	{"Chunin Exam", 2, 1, "55 56 57 58 59"},
	{"Jounin Exam", 4, 2, "132 133 134 135 136"},
	{"Special Jounin Exam", 6, 4, "226 227 228 229 230 231 232 233 234 235 236 237 238"},
	{"Special Jounin Exam (hard)", 7, 4, "200 205 202 206 203 207 204 208 201 209 210 211 212"},
	{"Ninja Tutor Exam", 8, 6, "250 252 249 253 248 254 247 255 251 256 257 258"},
	{"Ninja Tutor Exam (hard)", 9, 6, "266 259 267 260 268 261 270 262 269 263 264 265"},
}

func (r *rules) missions() map[string]Row {
	out := map[string]Row{}
	exam := map[string]int{}
	for i, e := range exams {
		for _, n := range strings.Fields(e.list) {
			exam["msn"+n] = i
		}
	}
	for i, id := range r.tables["mission"].keys {
		o, ok := r.tables["mission"].m[id].(*object)
		if !ok || o == nil || !exists(filepath.Join(r.old, "mission", toStr(o.get("swfName"))+".swf")) {
			continue
		}
		m := Row{"id": id, "n": i, "name": clean(plain(o.get("name"))), "description": clean(plain(o.get("description"))), "level": int(o.num("level")), "xp": int(o.num("xp")), "gold": int(o.num("gold")), "token": 0, "asset": toStr(o.get("swfName")), "daily": toBool(o.get("daily"))}
		if id == "msn269" { // it has no name in the old table; it is the same as msn251
			m["name"] = "Fruit of Training"
		}
		if q, ok := o.get("requirements").(*object); ok && q != nil {
			if l, ok := toJSON(q.get("quests")).([]any); ok && len(l) > 0 {
				m["needs"] = l
			}
		}
		grade := toStr(orEmpty(o.get("grade")))
		switch k, isExam := exam[id]; {
		case isExam:
			m["group"], m["exam"], m["examName"], m["rank"] = "exams", k, exams[k].name, exams[k].needs
			delete(m, "daily")
		case grade == "S" || o.num("sp") > 0:
			m["group"] = "sage"
		case toBool(m["daily"]):
			m["group"] = "daily"
		case number(id) >= 284 && number(id) <= 289 || id == "msn246":
			m["group"] = "festival"
		case toBool(o.get("special")):
			m["group"] = "special"
		default:
			m["group"] = "missions"
			if grade != "" {
				m["grade"] = grade
			}
		}
		out[id] = m
	}
	return out
}

func today() string { return time.Now().Format("2006-01-02") }

// may says why a mission cannot be done now, or nothing
func (x *Player) may(c *Content, m Row2) error {
	if c.settings.EverythingFree {
		return nil
	}
	if x.Level < m.int("level") {
		return fmt.Errorf("you need level %d", m.int("level"))
	}
	if m.str("group") == "exams" && x.Rank < m.int("rank") {
		return errors.New("you must be " + ranks[m.int("rank")] + " first")
	}
	if l, ok := m["needs"].([]any); ok {
		for _, n := range l {
			if id := toStr(n); x.Missions[id] == 0 {
				if q, ok := c.missions[id]; ok {
					return errors.New("first finish: " + Row2(q).str("name"))
				}
			}
		}
	}
	if m.yes("daily") && x.Days[m.str("id")] == today() {
		return errors.New("you have done this today: come back tomorrow")
	}
	return nil
}

// Complete writes a finished mission into the player
func (p *Players) Complete(c *Content, x *Player, q *Quest) (Reward, error) {
	m := Row2(c.missions[q.id])
	r := Reward{Gifts: []string{}, XP: int(m.num("xp") * c.settings.XPRate / 100), Gold: int(m.num("gold") * c.settings.GoldRate / 100), Token: m.int("token")}
	if l, ok := q.f.v.get(q.me, "_rewards").(*object); ok && l != nil {
		if items, ok := l.get("items").(*object); ok && items != nil {
			for _, i := range items.arr {
				if g := "items/" + toStr(i); x.give(c, g) {
					r.Gifts = append(r.Gifts, g)
				}
			}
		}
	}
	x.Missions[q.id]++
	if m.yes("daily") {
		x.Days[q.id] = today()
	}
	if m.str("group") == "exams" {
		e := exams[m.int("exam")]
		done := true
		for _, n := range strings.Fields(e.list) {
			done = done && x.Missions["msn"+n] > 0
		}
		if done && x.Rank < e.rank {
			x.Rank = e.rank
			r.Rank = ranks[e.rank]
		}
	}
	x.earn(c, &r)
	return r, p.save()
}
