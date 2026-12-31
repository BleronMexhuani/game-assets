package main

import (
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

func testRules(t *testing.T) *rules {
	r, err := loadRules("../content/rules", oldSwf)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func showSteps(t *testing.T, s []Step) {
	for _, x := range s {
		hp := ""
		if x.HP != nil {
			hp = fmt.Sprintf(" hp %d/%d cp %d/%d", *x.HP, x.MaxHP, x.CP, x.MaxCP)
		}
		t.Logf("%4d %-5s %d>%d %s %s%s %v", x.At, x.What, x.Who, x.To, x.Kind, x.Text, hp, x.Bars)
	}
}

func TestOneFight(t *testing.T) {
	r := testRules(t)
	n := Ninja{Name: "Shen", Level: 20, Weapon: "wpn1", Back: "back1", Clothes: "set1", Hair: "hair1", Jutsu: []string{"skill1", "skill813"}}
	f, err := r.fight(n, []string{"enemy338"}, "normal", 1)
	if err != nil {
		if f != nil {
			showSteps(t, f.steps)
			t.Log(f.v.missing)
		}
		t.Fatal(err)
	}
	showSteps(t, f.steps)
	t.Logf("%+v", f.looks())
	for i := 0; i < 6 && f.over == ""; i++ {
		s, err := f.act([]string{"attack", "jutsu", "charge"}[i%3], "skill1", 0)
		t.Log("---- action", i, err)
		showSteps(t, s)
		if err != nil {
			break
		}
	}
	t.Logf("%+v", f.looks())
	t.Log(f.v.missing)
}

type tally struct {
	sync.Mutex
	bad     map[string][]string
	missing map[string]int
	count   map[string]int
}

// each runs a check for every id, on several processors at once
func each(t *testing.T, ids []string, do func(r *rules, id string, y *tally) error) {
	y := &tally{bad: map[string][]string{}, missing: map[string]int{}, count: map[string]int{}}
	work := make(chan string)
	var all sync.WaitGroup
	for k := 0; k < 6; k++ {
		r := testRules(t)
		all.Add(1)
		go func() {
			defer all.Done()
			for id := range work {
				at := time.Now()
				err := do(r, id, y)
				y.Lock()
				if d := time.Since(at); d > 3*time.Second {
					y.bad["slow"] = append(y.bad["slow"], id+" "+d.Round(time.Second).String())
				}
				if err != nil {
					y.bad[err.Error()] = append(y.bad[err.Error()], id)
				}
				y.Unlock()
			}
		}()
	}
	for _, id := range ids {
		if os.Getenv("ONLY") == "" || strings.Contains(","+os.Getenv("ONLY")+",", ","+id+",") {
			work <- id
		}
	}
	close(work)
	all.Wait()
	t.Log(len(ids), y.count)
	for k, l := range y.bad {
		t.Log(len(l), "x", k, l[:min(8, len(l))])
	}
	for k, c := range y.missing {
		if !strings.HasPrefix(k, "ERROR  Command") && !strings.HasPrefix(k, "ERROR  process") {
			t.Log("missing", c, k)
		}
	}
	if len(y.bad) > 0 {
		t.Fail()
	}
}
func (y *tally) add(k string, n int) { y.Lock(); y.count[k] += n; y.Unlock() }
func (y *tally) note(f *Fight) {
	y.Lock()
	for k, c := range f.v.missing {
		y.missing[k] += c
	}
	y.Unlock()
}

func TestAllEnemies(t *testing.T) {
	each(t, testRules(t).tables["enemy"].keys, func(r *rules, id string, y *tally) error {
		me := Ninja{Name: "Shen", Level: 60, Weapon: "wpn9", Back: "back1", Clothes: "set1", Hair: "hair1", Jutsu: []string{"skill1", "skill813"}}
		f, err := r.fight(me, []string{id}, "real", 7)
		for i := 0; i < 14 && err == nil && f.over == ""; i++ {
			_, err = f.act([]string{"attack", "jutsu", "attack", "charge"}[i%4], "skill1", 0)
			y.add("turns", 1)
		}
		if f != nil {
			y.note(f)
			y.add("over "+f.over, 1)
		}
		return err
	})
}

func TestAllJutsu(t *testing.T) {
	r := testRules(t)
	ids := []string{}
	for _, id := range r.tables["skill"].keys {
		if _, err := os.Stat(oldSwf + "skills/" + toStr(r.tables["skill"].m[id].(*object).get("swfName")) + ".swf"); err == nil {
			ids = append(ids, id)
		}
	}
	each(t, ids, func(r *rules, id string, y *tally) error {
		me := Ninja{Name: "Shen", Level: 80, Weapon: "wpn9", Back: "back1", Clothes: "set1", Hair: "hair1", Fire: 40, Jutsu: []string{id, "skill1"}}
		f, err := r.fight(me, []string{"enemy1"}, "real", 7)
		if err != nil {
			return err
		}
		s, err := f.act("jutsu", id, 0)
		y.note(f)
		played, words := false, ""
		for _, x := range s {
			played = played || x.What == "jutsu"
			if x.What == "info" {
				words += x.Text + "|"
			}
			if x.What == "word" && x.Who == 100 {
				y.add("words on the target", 1)
			}
		}
		if err == nil && !played {
			return fmt.Errorf("not played: %s", words)
		}
		return err
	})
}
