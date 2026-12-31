package main

import (
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
)

// inside gives the names of the things in a part of a map: where one can walk to
func inside(q *Quest, scene, part string) []string {
	t := q.src.clips[scene]
	if t == nil {
		return nil
	}
	in := q.src.ids[t.parts[part]]
	if t.parts[part] == 0 || in == nil {
		return nil
	}
	return sortedKeys(in.parts)
}

// walkThrough plays a mission to its end, as somebody would who looks at everything
func walkThrough(q *Quest, win bool) (way []string, err error) {
	been := map[string]int{}
	for i := 0; i < 3000; i++ {
		if q.over != "" {
			return append(way, q.over), nil
		}
		if q.battle && q.stage == nil {
			if q.f.over == "" {
				act := "attack"
				if !win {
					act = "pass"
				}
				if _, err := q.f.act(act, "", 102-been["act"]%3); err != nil {
					return way, err
				}
				if been["act"]++; been["act"] > 400 {
					return way, fmt.Errorf("a fight without end against %v", q.enemies)
				}
				continue
			}
			way = append(way, fmt.Sprintf("fight(%s %s)%s", strings.Join(q.enemies, "+"), q.bg, q.f.over))
			been["act"] = 0
			if err := q.go_("fought", "", 0, 0, 0); err != nil {
				return way, err
			}
			continue
		}
		s := q.stage
		what, id, n := "", "", 0
		switch s["kind"] {
		case "talk":
			what = "talked"
			way = append(way, fmt.Sprintf("talk%d", len(s["lines"].([]any))))
			if q.battle && q.f.over != "" {
				if err := q.go_("fought", "", 0, 0, 0); err != nil {
					return way, err
				}
				continue
			}
		case "film":
			what = "filmed"
			way = append(way, "film "+s["name"].(string))
		case "game":
			what = "won"
			way = append(way, "game "+s["game"].(string))
			if !win {
				what = "lost"
			}
		case "run":
			what = "go"
			way = append(way, fmt.Sprint("run", s["met"], "/", s["of"]))
		case "map":
			way = append(way, "map "+s["scene"].(string))
			if l := s["enemies"].([]any); len(l) > 0 {
				what, n = "meet", l[0].(Row)["n"].(int)
				break
			}
			at := s["scene"].(string)
			best := 1 << 30
			for _, k := range []string{"npcMc", "linkAreaMc"} {
				for j, name := range inside(q, at, k) {
					if k == "linkAreaMc" && !slices.Contains(s["links"].([]string), name) {
						continue
					}
					w := been[at+k+name]*10 + j + map[string]int{"npcMc": 0, "linkAreaMc": 3}[k]
					if w < best {
						best, what, id = w, map[string]string{"npcMc": "object", "linkAreaMc": "link"}[k], name
					}
				}
			}
			if what == "" {
				return way, fmt.Errorf("nowhere to go on %s", at)
			}
			been[at+map[string]string{"object": "npcMc", "link": "linkAreaMc"}[what]+id]++
			way = append(way, what+" "+id)
			if been["steps"]++; been["steps"] > 120 {
				return way, fmt.Errorf("lost on the map")
			}
		}
		if err := q.go_(what, id, n, 100, 300); err != nil {
			return way, err
		}
	}
	return way, fmt.Errorf("a mission without end")
}

func TestAllMissions(t *testing.T) {
	rows := testRules(t).missions()
	ids := slices.DeleteFunc(sortedKeys(rows), func(id string) bool { return id == "msn62" }) // one tooth in ten fights, and five are needed: it works, but takes long
	slices.SortFunc(ids, func(a, b string) int { return number(a) - number(b) })
	t.Log(len(ids), "missions")
	each(t, ids, func(r *rules, id string, y *tally) error {
		m := Row2(rows[id])
		level := max(1, m.int("level"))
		if id == "msn284" { // two who bind you all the time: too much for somebody who only hits
			level = 60
		}
		n := Ninja{Name: "Shen", Level: level, XP: xpFor(level), Rank: 1, Weapon: "wpn1", Clothes: "set1", Hair: "hair_01_0", Jutsu: []string{firstJutsu}, Items: map[string]int{"item1": 2}}
		q, err := r.mission(n, m, "easy", 5)
		way := []string{}
		if err == nil {
			way, err = walkThrough(q, true)
		}
		y.Lock()
		for k, c := range q.f.v.missing {
			if strings.HasPrefix(k, "SCRIPT") || strings.HasPrefix(k, "ERROR") {
				y.missing[k+" "+id] += c
			}
		}
		y.Unlock()
		if os.Getenv("WAY") != "" {
			t.Log(id, m.str("name"), "|", strings.Join(way, ", "), "|", q.why, err)
		}
		if err == nil && q.over != "done" {
			err = fmt.Errorf("not finished: %s", q.why)
		}
		if err != nil && os.Getenv("WAY") == "" {
			t.Log(id, strings.Join(way, ", "))
		}
		return err
	})
}

// TestLostMission: whoever gives up or loses fails the mission, and can begin again
func TestLostMission(t *testing.T) {
	r := testRules(t)
	rows := r.missions()
	for _, id := range []string{"msn2", "msn17", "msn55", "msn104", "msn28"} {
		n := Ninja{Name: "Shen", Level: 1, Rank: 1, Weapon: "wpn1", Clothes: "set1", Hair: "hair_01_0", Jutsu: []string{firstJutsu}}
		q, err := r.mission(n, Row2(rows[id]), "normal", 5)
		if err != nil {
			t.Fatal(id, err)
		}
		way, err := walkThrough(q, false)
		t.Log(id, way, err)
		if err != nil || q.over != "failed" {
			t.Error(id, "should have failed:", q.over, err)
		}
	}
}

// TestMissionRequests plays a mission the way the page does
func TestMissionRequests(t *testing.T) {
	g, _ := newGame(t)
	s := g.content.settings
	s.Mode = "easy"
	call(t, g, "settings", Row{"settings": s}, 200)
	id := call(t, g, "create", Row{"name": "Tester", "gender": 0, "hair": "01_0"}, 200)["id"].(string)
	x := g.players.All[id]
	call(t, g, "mission", Row{"player": id, "id": "msn17"}, 400) // level 8
	call(t, g, "mission", Row{"player": id, "id": "msn55"}, 400) // an exam
	call(t, g, "go", Row{"player": id, "action": "talked"}, 400)
	x.Level, x.XP = 20, xpFor(20)
	call(t, g, "mission", Row{"player": id, "id": "msn56"}, 400) // only after the first part

	play := func(msn string) Row {
		been := map[string]int{}
		a := call(t, g, "mission", Row{"player": id, "id": msn}, 200)
		for i := 0; i < 300; i++ {
			if a["end"] != nil {
				return a
			}
			do := Row{"player": id}
			if f, ok := a["fight"].(Row); ok && a["stage"] == nil {
				if a["over"] == nil {
					b := Row{"steps": f["steps"]}
					for k := 0; b["over"] == nil && b["stage"] == nil; k++ {
						b = call(t, g, "act", Row{"player": id, "action": "attack", "target": 100 + k%3}, 200)
					}
					if b["stage"] != nil {
						a["stage"] = b["stage"]
						delete(a, "fight")
						continue
					}
				}
				do["action"] = "fought"
				a = call(t, g, "go", do, 200)
				continue
			}
			st := a["stage"].(Row)
			switch st["kind"] {
			case "talk":
				do["action"] = "talked"
			case "film":
				do["action"] = "filmed"
			case "game":
				do["action"] = "won"
			case "run":
				do["action"] = "go"
			case "map":
				l, _ := st["enemies"].([]any)
				if len(l) > 0 {
					do["action"], do["target"], do["x"], do["y"] = "meet", l[0].(Row)["n"], 200, 300
				} else { // the page looks for the doors in the picture
					at, best := st["scene"].(string), 1<<30
					for k, what := range map[string]string{"npcMc": "object", "linkAreaMc": "link"} {
						for _, name := range inside(g.quests[id], at, k) {
							if what == "link" && !slices.Contains(st["links"].([]any), any(name)) {
								continue
							}
							if n := been[at+name]*10 + len(what); n < best {
								best, do["action"], do["id"] = n, what, name
							}
						}
					}
					been[at+do["id"].(string)]++
				}
			}
			a = call(t, g, "go", do, 200)
		}
		t.Fatal(msn, "without end")
		return nil
	}
	gold := x.Gold
	a := play("msn17")
	if a["end"] != "done" || x.Missions["msn17"] != 1 || x.Gold < gold+120 {
		t.Fatal("not paid:", a["end"], a["reward"], x.Gold-gold)
	}
	t.Log("msn17", a["reward"])
	for _, m := range []string{"msn55", "msn56", "msn57", "msn58", "msn59"} {
		a = play(m)
		t.Log(m, a["end"], a["reward"], x.Rank)
	}
	if x.Rank != 2 {
		t.Fatal("no Chunin after the exam:", x.Rank)
	}
	a = play("msn152")
	call(t, g, "mission", Row{"player": id, "id": "msn152"}, 400) // once a day
	t.Log("level", x.Level, "xp", x.XP, "daily", x.Days)
}
