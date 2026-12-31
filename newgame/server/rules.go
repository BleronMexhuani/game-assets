package main

import (
	"compress/gzip"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

// The original rules and tables, read once.
type rules struct {
	dir    string // content/rules
	old    string // the folder with the old files: jutsu and enemies bring their own code
	lib    []*swfFile
	tables map[string]*object // "skill", "weapon", ... -> id -> row
	words  *vm
	lang   *object
	mu     sync.Mutex // one fight thinks at a time: the parsed code is shared
	files  map[string]*swfFile
}

func gz(file string) ([]byte, error) {
	f, err := os.Open(file)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	z, err := gzip.NewReader(f)
	if err != nil {
		return nil, err
	}
	return io.ReadAll(z)
}

func loadRules(dir, old string) (*rules, error) {
	r := &rules{dir: dir, old: old, tables: map[string]*object{}, files: map[string]*swfFile{}}
	open := func(n string) (*swfFile, error) {
		b, err := gz(filepath.Join(dir, n+".gz"))
		if err != nil {
			return nil, err
		}
		return readSwf(n, b)
	}
	for _, n := range []string{"library", "network"} {
		f, err := open(n)
		if err != nil {
			return nil, err
		}
		f.lib = true
		r.lib = append(r.lib, f)
	}
	t, err := open("tables")
	if err != nil {
		return nil, err
	}
	v := newVM(1, t)
	lib := v.create("DataLibraryEN")
	for name, get := range map[string]string{"skill": "getSkill", "weapon": "getWeapon", "back": "getBack_item", "accessory": "getAccessory", "gearset": "getGearset", "bodyset": "getBodySet", "bloodline": "getBloodline", "bloodlineSkill": "getBloodlineSkill",
		"senjutsu": "getSenjutsu", "senjutsuSkill": "getSenjutsuSkill", "item": "getItem", "enemy": "getBossEnemy", "pet": "getPet", "mission": "getMissionDetail"} {
		x, _ := v.callMethod(lib, get).(*object)
		if x == nil || len(x.keys) == 0 {
			return nil, errors.New("the table " + name + " is empty")
		}
		r.tables[name] = x
	}
	// Five bosses are listed as three bodies in one, but only one of the three exists: they count as one (the old game's page did the same)
	for _, id := range []string{"enemy501", "enemy533", "enemy546", "enemy561", "enemy570"} {
		if e, ok := r.tables["enemy"].get(id).(*object); ok {
			e.put("limb", 1.0)
		}
	}
	w, err := open("words")
	if err != nil {
		return nil, err
	}
	r.words = newVM(1, w)
	r.lang = r.words.create("LanguageEN")
	return r, nil
}

var fileName = regexp.MustCompile(`^[\w\-]+$`)

// file gives the code of one jutsu ("skills", "skill_813"), enemy or pet
func (r *rules) file(folder, name string) (*swfFile, error) {
	k := folder + "/" + name
	if f := r.files[k]; f != nil {
		return f, nil
	}
	if !fileName.MatchString(name) {
		return nil, errors.New("no such file: " + name)
	}
	f, err := openSwf(filepath.Join(r.old, folder, name+".swf"))
	if err != nil {
		return nil, err
	}
	if len(r.files) > 300 {
		r.files = map[string]*swfFile{}
	}
	r.files[k] = f
	return f, nil
}

var tags = regexp.MustCompile(`<[^>]*>`)

func (r *rules) word(what string, a ...any) any { return r.words.callMethod(r.lang, what, a...) }
func plain(x any) string {
	return strings.TrimSpace(strings.NewReplacer("\r", " ", "\n", " ", "&amp;", "&", "&lt;", "<", "&gt;", ">").Replace(tags.ReplaceAllString(toStr(x), "")))
}

// copyOf copies a row, so that a fight can write in it
func copyOf(x any) any {
	o, ok := x.(*object)
	if !ok || o == nil {
		return x
	}
	c := &object{class: o.class, list: o.list, m: make(map[string]any, len(o.m)), ghost: o.ghost, loose: o.loose}
	for _, e := range o.arr {
		c.arr = append(c.arr, copyOf(e))
	}
	for _, k := range o.keys {
		if k != "" {
			c.put(k, copyOf(o.m[k]))
		}
	}
	return c
}
