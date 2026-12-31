package main

import (
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// Between the original tables and the page. The page and the administrator see plain rows with clear names ("asset", "token", "shop");
// the fights get the original row back, with everything the administrator changed written into it.

var tableOf = map[string]string{"jutsu": "skill", "weapons": "weapon", "backs": "back", "accessories": "accessory", "clothes": "bodyset", "items": "item", "enemies": "enemy", "pets": "pet"}

// the names that differ: page -> original
var renamed = map[string]string{"asset": "swfName", "clip": "clsName", "token": "crystal", "shop": "vendor", "random": "randomBattle"}
var plainly = map[string][]string{
	"jutsu":       {"id", "name", "type", "level", "damage", "cp", "cooldown", "gold", "token", "shop", "rarity", "asset", "description"},
	"weapons":     {"id", "name", "level", "damage", "agility", "dodge", "critical", "gold", "token", "shop", "rarity", "asset", "description"},
	"backs":       {"id", "name", "level", "damage", "agility", "dodge", "critical", "gold", "token", "shop", "rarity", "asset", "description"},
	"accessories": {"id", "name", "level", "damage", "agility", "dodge", "critical", "gold", "token", "shop", "rarity", "asset", "description"},
	"clothes":     {"id", "name", "level", "gold", "token", "shop", "rarity", "asset", "description"},
	"items":       {"id", "name", "level", "gold", "token", "shop", "rarity", "asset", "description", "animation", "effect", "amount", "duration", "target"},
	"enemies":     {"id", "name", "description", "asset", "clip", "type", "minLevel", "maxLevel", "random", "gold", "xp"},
	"pets":        {"id", "name", "description", "asset", "clip"},
}
var moves = map[string]string{"jutsu": "posType", "weapons": "animation"}
var curves = map[string]string{"hp": "max_hp", "cp": "max_cp", "speed": "speed", "fire": "fire", "water": "water", "wind": "wind", "earth": "earth", "lightning": "lightning"}
var folderOf = map[string]string{"jutsu": "skills", "weapons": "items", "backs": "items", "accessories": "items", "clothes": "items", "items": "items", "enemies": "enemies", "pets": "pets"}

func toJSON(x any) any {
	o, ok := x.(*object)
	if !ok {
		if x == any(undef) {
			return nil
		}
		return x
	}
	if o == nil {
		return nil
	}
	if o.list {
		l := []any{}
		for _, e := range o.arr {
			l = append(l, toJSON(e))
		}
		return l
	}
	m := Row{}
	for _, k := range o.keys {
		if k != "" && k != "hash" {
			m[k] = toJSON(o.m[k])
		}
	}
	return m
}
func fromJSON(x any) any {
	switch v := x.(type) {
	case map[string]any:
		o := newObj()
		for _, k := range sortedKeys(v) {
			o.put(k, fromJSON(v[k]))
		}
		return o
	case []any:
		l := newList()
		for _, e := range v {
			l.arr = append(l.arr, fromJSON(e))
		}
		return l
	case int:
		return float64(v)
	}
	return x
}

func clean(s string) string {
	return strings.Join(strings.Fields(strings.NewReplacer("&amp;", "&", "&lt;", "<", "&gt;", ">", "&quot;", `"`).Replace(regexp.MustCompile(`<[^>]*>`).ReplaceAllString(s, " "))), " ")
}

func effectsOf(x any) []any {
	out := []any{}
	add := func(e any) {
		if m, ok := toJSON(e).(Row); ok {
			if t, _ := m["type"].(string); strings.TrimSpace(t) != "" {
				out = append(out, m)
			}
		}
	}
	if o, ok := x.(*object); ok && o != nil {
		if o.list {
			for _, e := range o.arr {
				add(e)
			}
		} else {
			add(o)
		}
	}
	return out
}

func point(x any) any { // a curve is written as [{x, y, z}]: x + y * level + z * level * level
	if o, ok := x.(*object); ok && o != nil {
		if o.list && len(o.arr) > 0 {
			return toJSON(o.arr[0])
		}
		if !o.list {
			return toJSON(o)
		}
	}
	return nil
}

func toPage(kind string, r *object) Row {
	row := Row{}
	for _, k := range plainly[kind] {
		from := k
		if n, ok := renamed[k]; ok {
			from = n
		}
		v := toJSON(r.get(from))
		if s, ok := v.(string); ok && (k == "name" || k == "description") {
			v = clean(s)
		}
		row[k] = v
	}
	if m := moves[kind]; m != "" {
		row["move"] = toJSON(r.get(m))
	}
	if kind != "items" && kind != "clothes" && kind != "enemies" && kind != "pets" {
		row["effects"] = effectsOf(r.get("effect"))
	}
	if kind == "clothes" {
		row["gender"] = 2
		if a, _ := row["asset"].(string); strings.HasSuffix(a, "_0") {
			row["gender"] = 0
		} else if strings.HasSuffix(a, "_1") {
			row["gender"] = 1
		}
	}
	if kind == "enemies" {
		if l, ok := r.get("max_hp").(*object); ok && l != nil {
			for k, from := range curves {
				if c := point(r.get(from)); c != nil {
					row[k] = c
				}
			}
			list := []any{}
			if s, ok := r.get("skill").(*object); ok && s != nil {
				for _, x := range s.arr {
					a, _ := toJSON(x).(Row)
					if a == nil {
						continue
					}
					a["damage"] = point(x.(*object).get("damage"))
					a["effects"] = effectsOf(x.(*object).get("effect"))
					delete(a, "effect")
					list = append(list, a)
				}
			}
			row["attacks"] = list
		}
	}
	return row
}

// apply writes a row of the page into an original one
func apply(kind string, r *object, row Row) {
	put := func(k string, v any) {
		if v != nil {
			r.put(k, fromJSON(v))
		}
	}
	for _, k := range plainly[kind] {
		if v, ok := row[k]; ok {
			if n, ok := renamed[k]; ok {
				put(n, v)
			} else {
				put(k, v)
			}
		}
	}
	if m := moves[kind]; m != "" {
		put(m, row["move"])
	}
	if e, ok := row["effects"].([]any); ok && kind != "enemies" {
		if kind == "jutsu" { // a jutsu has one effect
			if len(e) > 0 {
				put("effect", e[0])
			} else {
				put("effect", Row{"type": "", "duration": 0.0, "amount": 0.0})
			}
		} else {
			put("effect", e)
		}
	}
	if kind == "enemies" {
		for k, to := range curves {
			if c, ok := row[k].(map[string]any); ok {
				put(to, []any{c})
			}
		}
		if l, ok := row["attacks"].([]any); ok {
			list := newList()
			for _, x := range l {
				a, _ := x.(map[string]any)
				o := newObj("lock", false, "priority", 1.0, "cooldown", 0.0, "target", "", "description", "Attack", "action", "attack", "animation", "attack_01", "posType", "melee1")
				for _, k := range sortedKeys(a) {
					switch k {
					case "damage":
						if a[k] != nil {
							o.put(k, fromJSON([]any{a[k]}))
						}
					case "effects":
						if e, ok := a[k].([]any); ok && len(e) > 0 {
							o.put("effect", fromJSON(e))
						}
					default:
						if a[k] != nil {
							o.put(k, fromJSON(a[k]))
						}
					}
				}
				list.arr = append(list.arr, o)
			}
			r.put("skill", list)
			for _, k := range []string{"max_cp", "speed", "fire", "water", "wind", "earth", "lightning"} { // an enemy with its own attacks needs all of these
				if _, ok := r.m[k]; !ok {
					r.put(k, fromJSON([]any{Row{"x": map[bool]float64{true: 10, false: 0}[k == "speed"], "y": map[bool]float64{true: 1, false: 0}[k == "speed"], "z": 0.0}}))
				}
			}
			if _, ok := r.m["max_cp"].(*object); !ok {
				put("max_cp", []any{Row{"x": 300.0, "y": 40.0, "z": 0.0}})
			}
		}
	}
}

// base gives all rows of the original tables that have a picture
func (r *rules) base() (map[string]map[string]Row, error) {
	out, there := map[string]map[string]Row{}, map[string]map[string]bool{}
	for _, f := range folderOf {
		if there[f] != nil {
			continue
		}
		l, err := os.ReadDir(filepath.Join(r.old, f))
		if err != nil {
			return nil, err
		}
		there[f] = map[string]bool{}
		for _, e := range l {
			there[f][strings.TrimSuffix(e.Name(), ".swf")] = true
		}
	}
	names := map[string]string{} // the real names of the mission enemies: the table has only some, the rest comes from their drawings
	if err := readJSON(filepath.Join(filepath.Dir(r.dir), "base", "enemies.json"), &names); err != nil {
		return nil, err
	}
	for kind, table := range tableOf {
		out[kind] = map[string]Row{}
		for _, id := range r.tables[table].keys {
			o, ok := r.tables[table].m[id].(*object)
			if !ok || o == nil {
				continue
			}
			row := toPage(kind, o)
			if a, _ := row["asset"].(string); kind != "items" && !there[folderOf[kind]][a] && !(kind == "clothes" && (there["items"][a+"_0"] || there["items"][a+"_1"])) {
				continue
			}
			if kind == "items" && Row2(row).str("effect") == "" { // tickets and coins of the online shop
				continue
			}
			if kind == "enemies" && toBool(o.get("practice")) {
				row["id"], row["type"] = id, 0.0
				if row["name"] = names[id]; names[id] == "" { // these need more than their own file: they only live in their mission
					continue
				}
			}
			out[kind][id] = row
		}
	}
	for _, id := range r.tables["bodysetGirl"].keys { // a few numbers are used for a boy's and a girl's set: the girl's one gets an f
		if o, ok := r.tables["bodysetGirl"].m[id].(*object); ok && o != nil {
			row := toPage("clothes", o)
			if a, _ := row["asset"].(string); !there["items"][a] && !there["items"][a+"_1"] {
				continue
			}
			if out["clothes"][id] != nil {
				id += "f"
			}
			row["id"], row["gender"] = id, 1
			out["clothes"][id] = row
		}
	}
	return out, nil
}

func number(id string) int {
	n, _ := strconv.Atoi(strings.TrimLeft(id, "abcdefghijklmnopqrstuvwxyz_"))
	return n
}
