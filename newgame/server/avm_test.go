package main

import (
	"os"
	"sort"
	"strings"
	"testing"
)

const oldSwf = "../../KodaAsset/web/cdn/swf/latest/swf/"

func brief(x any, depth int) string {
	o, ok := x.(*object)
	if !ok || o == nil {
		s := toStr(x)
		if len(s) > 60 {
			s = s[:60]
		}
		return s
	}
	if depth == 0 {
		return "…"
	}
	b := []string{}
	for _, e := range o.arr {
		if len(b) < 3 {
			b = append(b, brief(e, depth-1))
		}
	}
	for _, k := range o.keys {
		if k != "" && len(b) < 24 {
			b = append(b, k+":"+brief(o.m[k], depth-1))
		}
	}
	return "{" + strings.Join(b, " ") + "}"
}

func TestTables(t *testing.T) {
	if os.Getenv("TABLES") == "" {
		t.Skip()
	}
	code, err := openSwf(oldSwf + "language/data_library_en.swf")
	if err != nil {
		t.Fatal(err)
	}
	v := newVM(1, code)
	c := v.class("DataLibraryEN", nil)
	o := v.create("DataLibraryEN")
	names := []string{}
	for _, m := range append(c.def.inst, c.def.static...) {
		if m.kind == 1 || m.kind == 2 {
			names = append(names, m.name)
		}
	}
	sort.Strings(names)
	for _, n := range names {
		func() {
			defer func() {
				if e := recover(); e != nil {
					t.Log(n, "FAIL", e)
				}
			}()
			x := v.get(o, n)
			if f, ok := x.(*function); ok {
				x = v.call(f, o, nil)
			}
			r, _ := x.(*object)
			if r == nil {
				t.Log(n, toStr(x))
				return
			}
			first := any(nil)
			if len(r.arr) > 0 {
				first = r.arr[0]
			} else if len(r.keys) > 0 {
				first = r.m[r.keys[0]]
			}
			t.Log(n, len(r.arr), len(r.keys), r.ghost, brief(first, 3))
		}()
	}
	t.Log(v.missing)
}
