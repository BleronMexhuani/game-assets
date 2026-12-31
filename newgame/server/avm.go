package main

import (
	"fmt"
	"math"
	"math/rand"
	"sort"
	"strconv"
	"strings"
)

// Running the rules of the old game. This is a small machine for ActionScript 3: numbers, texts, lists, objects and classes.
// Everything that only drew something on the screen is not here; asking for it gives an empty thing (a "ghost") that does nothing.

type undefT struct{}

var undef = undefT{}

type object struct {
	class *class
	is    *class // this object is a class itself
	m     map[string]any
	keys  []string // dynamic names in the order they came; "" was deleted
	arr   []any
	list  bool
	ghost string // what was missing
	loose bool   // missing methods do nothing
	lazy  func(k string) any
	mc    *clip
}
type function struct {
	name   string
	native func(this any, a []any) any
	meth   *method
	scope  []any
	this   any
	home   *class
}
type member struct {
	trait
	home *class
}
type class struct {
	def     *classDef
	name    string
	super   *class
	all     map[string]member // methods; getters are "get x", setters "set x"
	slots   []member
	types   map[string]string
	self    *object
	clip    *timeline
	display bool // something on the stage
}
type thrown struct{ v any }

type vm struct {
	lib     []*swfFile // its classes are known everywhere; those of other files only inside that file
	own     map[*swfFile]map[string]*class
	host    map[string]any
	rnd     *rand.Rand
	missing map[string]int
	clips   []*clip
	replace map[string]func(this any, a []any) any // "Class.method" that is done here instead
	steps   int
	depth   int
	stack   []string
	now     int // frames since the start
	timers  []*timer
	onLabel func(o *object, label string)
	onChild func(parent *object, child any)
	child   func() string // the name of the thing on a map that was walked into
}

func newVM(seed int64, lib ...*swfFile) *vm {
	v := &vm{lib: lib, own: map[*swfFile]map[string]*class{}, host: map[string]any{}, rnd: rand.New(rand.NewSource(seed)), missing: map[string]int{}, replace: map[string]func(any, []any) any{}}
	v.builtins()
	return v
}
func (v *vm) miss(what string) *object { v.missing[what]++; return &object{ghost: what} }
func (v *vm) fail(format string, a ...any) {
	if n := len(v.stack); n > 0 {
		format += " (in " + strings.ReplaceAll(strings.Join(v.stack[max(0, n-6):], " > "), "%", "%%") + ")"
	}
	panic(&thrown{fmt.Sprintf(format, a...)})
}

func newObj(kv ...any) *object {
	o := &object{m: map[string]any{}}
	for i := 0; i+1 < len(kv); i += 2 {
		o.put(kv[i].(string), kv[i+1])
	}
	return o
}
func newList(a ...any) *object { return &object{list: true, arr: a, m: map[string]any{}} }
func (o *object) put(k string, x any) {
	if o.m == nil {
		o.m = map[string]any{}
	}
	if _, ok := o.m[k]; !ok {
		o.keys = append(o.keys, k)
	}
	o.m[k] = x
}
func (o *object) get(k string) any {
	if o == nil {
		return undef
	}
	if x, ok := o.m[k]; ok {
		return x
	}
	if o.lazy != nil {
		if x := o.lazy(k); x != nil {
			o.put(k, x)
			return x
		}
	}
	return undef
}
func (o *object) num(k string) float64 { return toNum(o.get(k)) }

// --- turning one kind of value into another, with the rules of ActionScript ---
func toNum(x any) float64 {
	switch x := x.(type) {
	case float64:
		return x
	case int:
		return float64(x)
	case bool:
		if x {
			return 1
		}
		return 0
	case nil:
		return 0
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0
		}
		if n, err := strconv.ParseFloat(s, 64); err == nil {
			return n
		}
		if n, err := strconv.ParseInt(s, 0, 64); err == nil {
			return float64(n)
		}
	case *object:
		if x.ghost != "" {
			return 0
		}
		if x.list && len(x.arr) == 1 {
			return toNum(x.arr[0])
		}
	}
	return math.NaN()
}
func toInt(x any) float64 {
	n := toNum(x)
	if math.IsNaN(n) || math.IsInf(n, 0) {
		return 0
	}
	return float64(int32(uint32(int64(math.Mod(math.Trunc(n), 4294967296)))))
}
func toUint(x any) float64 { return float64(uint32(int32(toInt(x)))) }
func toBool(x any) bool {
	switch x := x.(type) {
	case nil, undefT:
		return false
	case bool:
		return x
	case float64:
		return x != 0 && !math.IsNaN(x)
	case string:
		return x != ""
	case *object:
		return x.ghost == "" || x.loose
	}
	return true
}
func toStr(x any) string {
	switch x := x.(type) {
	case nil:
		return "null"
	case undefT:
		return "undefined"
	case bool:
		return strconv.FormatBool(x)
	case string:
		return x
	case int:
		return strconv.Itoa(x)
	case float64:
		switch {
		case math.IsNaN(x):
			return "NaN"
		case math.IsInf(x, 0):
			return map[bool]string{true: "Infinity", false: "-Infinity"}[x > 0]
		case x == math.Trunc(x) && math.Abs(x) < 1e21:
			return strconv.FormatFloat(x, 'f', -1, 64)
		}
		return strconv.FormatFloat(x, 'g', -1, 64)
	case *object:
		switch {
		case x.is != nil:
			return "[class " + x.is.name + "]"
		case x.ghost != "":
			return ""
		case x.list:
			o := make([]string, len(x.arr))
			for i, e := range x.arr {
				if e != nil && e != any(undef) {
					o[i] = toStr(e)
				}
			}
			return strings.Join(o, ",")
		case x.class != nil:
			return "[object " + x.class.name + "]"
		}
		return "[object Object]"
	}
	return "function Function() {}"
}
func empty(x any) bool {
	if x == nil || x == any(undef) {
		return true
	}
	o, ok := x.(*object)
	return ok && (o == nil || o.ghost != "" && !o.loose)
}
func same(a, b any) bool { // ==
	if empty(a) || empty(b) {
		return empty(a) && empty(b)
	}
	switch x := a.(type) {
	case float64:
		return x == toNum(b)
	case bool:
		return toNum(x) == toNum(b)
	case string:
		switch y := b.(type) {
		case string:
			return x == y
		case float64, bool:
			return toNum(x) == toNum(y)
		}
		return x == toStr(b)
	case *object:
		switch y := b.(type) {
		case *object:
			return x == y
		case string:
			return toStr(x) == y
		case float64, bool:
			return toNum(x) == toNum(y)
		}
	case *function:
		y, ok := b.(*function)
		return ok && (x == y || x.meth != nil && x.meth == y.meth && x.this == y.this)
	}
	return a == b
}
func strict(a, b any) bool {
	switch a.(type) {
	case nil:
		return b == nil
	case undefT:
		_, ok := b.(undefT)
		return ok
	case string:
		_, ok := b.(string)
		return ok && same(a, b)
	case float64:
		_, ok := b.(float64)
		return ok && same(a, b)
	case bool:
		_, ok := b.(bool)
		return ok && same(a, b)
	}
	return same(a, b)
}
func add(a, b any) any {
	_, s := a.(string)
	_, t := b.(string)
	_, o := a.(*object)
	_, q := b.(*object)
	if s || t || o || q {
		return toStr(a) + toStr(b)
	}
	return toNum(a) + toNum(b)
}
func less(a, b any) (is, known bool) {
	if s, ok := a.(string); ok {
		if t, ok := b.(string); ok {
			return s < t, true
		}
	}
	x, y := toNum(a), toNum(b)
	return x < y, !(math.IsNaN(x) || math.IsNaN(y))
}
func coerce(x any, typ string) any {
	switch typ {
	case "int":
		return toInt(x)
	case "uint":
		return toUint(x)
	case "Number":
		return toNum(x)
	case "Boolean":
		return toBool(x)
	case "String":
		if x == nil || x == any(undef) {
			return nil
		}
		return toStr(x)
	case "*", "":
		return x
	}
	if x == any(undef) {
		return nil
	}
	return x
}
func zero(typ string) any {
	switch typ {
	case "int", "uint":
		return 0.0
	case "Number":
		return math.NaN()
	case "Boolean":
		return false
	case "*":
		return undef
	}
	return nil
}

// --- classes ---
func (v *vm) class(name string, from *swfFile) *class {
	files := v.lib
	if from != nil {
		files = append(append([]*swfFile{}, v.lib...), from)
	}
	for _, f := range files {
		if c := v.own[f][name]; c != nil {
			return c
		}
		if d := f.find(name); d != nil {
			c := &class{def: d, name: name, all: map[string]member{}, types: map[string]string{}}
			if v.own[f] == nil {
				v.own[f] = map[string]*class{}
			}
			v.own[f][name] = c
			if d.super != "" && d.super != "*" && d.super != "Object" && v.host[d.super] == nil {
				c.super = v.class(d.super, f)
			}
			c.clip = f.clips[name]
			c.display = c.super != nil && c.super.display || c.super == nil && d.super != "" && d.super != "*" && d.super != "Object"
			if c.super != nil {
				for k, x := range c.super.all {
					c.all[k] = x
				}
				c.slots = append(c.slots, c.super.slots...)
				for k, t := range c.super.types {
					c.types[k] = t
				}
			}
			for _, t := range d.inst {
				switch t.kind {
				case 0, 6:
					c.slots = append(c.slots, member{t, c})
					c.types[t.name] = t.typ
				case 1:
					c.all[t.name] = member{t, c}
				case 2:
					c.all["get "+t.name] = member{t, c}
				case 3:
					c.all["set "+t.name] = member{t, c}
				}
			}
			c.self = &object{is: c, m: map[string]any{}}
			for _, t := range d.static {
				if t.kind == 0 || t.kind == 6 {
					if c.self.m[t.name] = zero(t.typ); t.has {
						c.self.m[t.name] = t.val
					}
				}
			}
			v.call(&function{name: name + " (static)", meth: d.abc.methods[d.cinit], scope: []any{c.self}, home: c}, c.self, nil)
			return c
		}
	}
	return nil
}
func (f *swfFile) find(name string) *classDef {
	for _, a := range f.abcs {
		if d := a.classes[name]; d != nil {
			return d
		}
	}
	return nil
}
func (c *class) staticTrait(name string, kind byte) (member, bool) {
	for x := c; x != nil; x = x.super {
		for _, t := range x.def.static {
			if t.name == name && t.kind == kind {
				return member{t, x}, true
			}
		}
	}
	return member{}, false
}
func (c *class) extends(name string) bool {
	for x := c; x != nil; x = x.super {
		if x.name == name || x.def.super == name {
			return true
		}
	}
	return false
}

func (v *vm) alloc(c *class) *object {
	o := &object{class: c, m: map[string]any{}}
	for _, s := range c.slots {
		if o.m[s.name] = zero(s.typ); s.has {
			o.m[s.name] = s.val
		}
	}
	return o
}
func (v *vm) create(name string, a ...any) *object {
	c := v.class(name, nil)
	if c == nil {
		v.fail("no class %s", name)
	}
	return v.construct(c, a)
}
func (v *vm) construct(c *class, a []any) *object {
	o := v.alloc(c)
	if c.display {
		v.stage(o)
	}
	v.call(&function{name: c.name, meth: c.def.abc.methods[c.def.init], scope: []any{c.self}, home: c}, o, a)
	return o
}
func (v *vm) bind(t member, this any, scope any) *function {
	f := &function{name: t.home.name + "." + t.name, meth: t.home.def.abc.methods[t.id], scope: []any{t.home.self}, this: this, home: t.home}
	if r := v.replace[f.name]; r != nil {
		f.native = r
	}
	return f
}

// --- properties ---
func index(k string) (int, bool) {
	if k == "" || k[0] < '0' || k[0] > '9' {
		return 0, false
	}
	n, err := strconv.Atoi(k)
	return n, err == nil
}
func (v *vm) get(x any, k string) any {
	switch o := x.(type) {
	case nil, undefT:
		v.fail("cannot read %q of %s", k, toStr(x))
	case string:
		if k == "length" {
			return float64(len([]rune(o)))
		}
		if f := stringMethods[k]; f != nil {
			return &function{name: "String." + k, native: f, this: x}
		}
		return undef
	case float64, bool:
		if f := numberMethods[k]; f != nil {
			return &function{name: "Number." + k, native: f, this: x}
		}
		return undef
	case *function:
		if k == "call" || k == "apply" {
			return &function{name: k, native: func(_ any, a []any) any {
				if len(a) == 0 {
					return v.call(o, nil, nil)
				}
				if k == "apply" {
					if len(a) > 1 {
						if l, ok := a[1].(*object); ok {
							return v.call(o, a[0], l.arr)
						}
					}
					return v.call(o, a[0], nil)
				}
				return v.call(o, a[0], a[1:])
			}}
		}
		return undef
	case *object:
		if o.ghost != "" && !o.loose {
			return &object{ghost: o.ghost + "." + k}
		}
		if o.list {
			if n, ok := index(k); ok {
				if n < len(o.arr) {
					return o.arr[n]
				}
				return undef
			}
			if k == "length" {
				return float64(len(o.arr))
			}
			if f := listMethods[k]; f != nil {
				return &function{name: "Array." + k, native: func(this any, a []any) any { return f(v, this.(*object), a) }, this: o}
			}
		}
		if r, ok := o.m[k]; ok {
			if r == nil && o.mc != nil { // declared in the class, placed on the timeline
				if x := v.part(o, k); x != nil {
					return x
				}
			}
			return r
		}
		if o.lazy != nil {
			if x := o.lazy(k); x != nil {
				o.put(k, x)
				return x
			}
			return undef
		}
		if o.is != nil {
			if t, ok := o.is.staticTrait(k, 2); ok {
				return v.call(v.bind(t, o, nil), o, nil)
			}
			if t, ok := o.is.staticTrait(k, 1); ok {
				return v.bind(t, o, nil)
			}
			for c := o.is.super; c != nil; c = c.super {
				if r, ok := c.self.m[k]; ok {
					return r
				}
			}
			return undef
		}
		if o.class != nil {
			if t, ok := o.class.all["get "+k]; ok {
				return v.call(v.bind(t, o, nil), o, nil)
			}
			if t, ok := o.class.all[k]; ok {
				return v.bind(t, o, nil)
			}
			if k == "constructor" {
				return o.class.self
			}
			if o.class.display {
				if f := clipMethods[k]; f != nil {
					return &function{name: k, native: func(_ any, a []any) any { return f(v, o, a) }}
				}
				if o.mc != nil {
					if x := v.part(o, k); x != nil {
						return x
					}
					switch k {
					case "currentFrame":
						return float64(o.mc.frame)
					case "totalFrames":
						return float64(o.mc.line.frames)
					case "width", "height":
						return 100.0
					case "numChildren", "x", "y":
						return 0.0
					case "scaleX", "scaleY", "alpha":
						return 1.0
					}
				}
			}
		}
		if f := objectMethods[k]; f != nil {
			return &function{name: k, native: f, this: o}
		}
		return undef
	}
	return undef
}
func (v *vm) set(x any, k string, y any) {
	o, ok := x.(*object)
	if !ok || o == nil {
		if empty(x) {
			v.fail("cannot set %q of %s", k, toStr(x))
		}
		return
	}
	if o.ghost != "" && !o.loose {
		return
	}
	if o.list {
		if n, ok := index(k); ok {
			for len(o.arr) <= n && n < 1e6 {
				o.arr = append(o.arr, undef)
			}
			o.arr[n] = y
			return
		}
		if k == "length" {
			n := int(toInt(y))
			for len(o.arr) < n {
				o.arr = append(o.arr, undef)
			}
			o.arr = o.arr[:n]
			return
		}
	}
	if o.class != nil {
		if t, ok := o.class.all["set "+k]; ok {
			v.call(v.bind(t, o, nil), o, []any{y})
			return
		}
		if t, ok := o.class.types[k]; ok {
			o.m[k] = coerce(y, t)
			return
		}
	}
	if o.is != nil {
		if t, ok := o.is.staticTrait(k, 3); ok {
			v.call(v.bind(t, o, nil), o, []any{y})
			return
		}
		if _, ok := o.m[k]; ok {
			o.m[k] = y
			return
		}
	}
	o.put(k, y)
}
func (o *object) remove(k string) {
	if o.list {
		if n, ok := index(k); ok && n < len(o.arr) {
			o.arr[n] = undef
			return
		}
	}
	if _, ok := o.m[k]; ok {
		for i, x := range o.keys {
			if x == k {
				o.keys[i] = ""
			}
		}
		delete(o.m, k)
	}
}

// next gives the place of the next name after place i, or 0
func (o *object) next(i int) int {
	if o == nil {
		return 0
	}
	if i < len(o.arr) {
		return i + 1
	}
	for j := i - len(o.arr); j < len(o.keys); j++ {
		if o.keys[j] != "" {
			return j + len(o.arr) + 1
		}
	}
	return 0
}
func (o *object) nameAt(i int) any {
	if i <= len(o.arr) {
		return float64(i - 1)
	}
	return o.keys[i-len(o.arr)-1]
}

func (v *vm) callMethod(x any, k string, a ...any) any {
	if o, ok := x.(*object); ok && o != nil {
		if o.ghost != "" && !o.loose {
			return &object{ghost: o.ghost + "." + k + "()"}
		}
	}
	f := v.get(x, k)
	switch g := f.(type) {
	case *function:
		return v.call(g, x, a)
	case *object:
		if g != nil && g.is != nil && len(a) == 1 { // Type(value)
			return a[0]
		}
		if g != nil && g.ghost != "" {
			return g
		}
	}
	name := "?"
	if o, ok := x.(*object); ok {
		if o.class != nil {
			name = o.class.name
		} else if o.is != nil {
			name = "class " + o.is.name
		} else if o.loose {
			name = o.ghost
		}
	}
	v.missing[name+"."+k+"()"]++
	if o, ok := x.(*object); ok && (o.loose || o.class != nil || o.is != nil) {
		return &object{ghost: name + "." + k + "()"}
	}
	v.fail("%s is not a method of %s", k, toStr(x))
	return undef
}

// --- running ---
func (v *vm) call(f *function, this any, a []any) (result any) {
	if f.native != nil {
		if f.this != nil {
			this = f.this
		}
		return f.native(this, a)
	}
	m := f.meth
	if f.this != nil {
		this = f.this
	}
	if len(m.code) == 0 {
		return undef
	}
	if m.ops == nil {
		m.decode()
	}
	if v.depth++; v.depth > 200 {
		v.depth--
		v.fail("too deep: %s", f.name)
	}
	v.stack = append(v.stack, f.name)
	defer func() { v.depth--; v.stack = v.stack[:v.depth] }()
	reg := make([]any, max(m.locals, len(m.params)+2))
	for i := range reg {
		reg[i] = undef
	}
	reg[0] = this
	for i, t := range m.params {
		switch {
		case i < len(a):
			reg[i+1] = coerce(a[i], t)
		case i >= len(m.params)-len(m.defaults):
			reg[i+1] = coerce(m.defaults[i-len(m.params)+len(m.defaults)], t)
		default:
			reg[i+1] = coerce(undef, t)
		}
	}
	if m.flags&4 != 0 { // ...rest
		if len(a) > len(m.params) {
			reg[len(m.params)+1] = newList(append([]any{}, a[len(m.params):]...)...)
		} else {
			reg[len(m.params)+1] = newList()
		}
	} else if m.flags&1 != 0 {
		reg[len(m.params)+1] = newList(append([]any{}, a...)...)
	}
	r := &run{v: v, f: f, m: m, reg: reg, depth: v.depth}
	for {
		done, res := r.go_()
		if done {
			return res
		}
	}
}

type run struct {
	v     *vm
	f     *function
	m     *method
	reg   []any
	st    []any
	scope []any
	pc    int
	depth int
}

func (r *run) go_() (done bool, result any) {
	if len(r.m.except) > 0 {
		defer func() {
			if e := recover(); e != nil {
				t, ok := e.(*thrown)
				if !ok {
					panic(e)
				}
				for _, h := range r.m.except {
					if r.pc-1 >= r.m.at[h.from] && r.pc-1 < r.m.at[h.to] {
						x := t.v
						if text, ok := x.(string); ok { // an error of the machine: scripts want to read its message
							e := newObj("message", text)
							e.put("getStackTrace", &function{name: "getStackTrace", native: func(any, []any) any { return text }})
							x = e
						}
						r.v.depth, r.st, r.scope, r.pc = r.depth, []any{x}, nil, r.m.at[h.target]
						done = false
						return
					}
				}
				panic(e)
			}
		}()
	}
	return true, r.loop()
}

func (r *run) pop() any {
	if len(r.st) == 0 {
		r.v.fail("empty stack in %s", r.f.name)
	}
	x := r.st[len(r.st)-1]
	r.st = r.st[:len(r.st)-1]
	return x
}
func (r *run) push(x any) { r.st = append(r.st, x) }
func (r *run) args(n int) []any {
	a := append([]any{}, r.st[len(r.st)-n:]...)
	r.st = r.st[:len(r.st)-n]
	return a
}
func (r *run) name(i *instr) string { // the name of a property; for a[b] it is on the stack
	if i.v == nil {
		return i.s
	}
	return toStr(r.pop())
}
func has(x any, k string) bool {
	o, ok := x.(*object)
	if !ok || o == nil || o.ghost != "" && !o.loose {
		return false
	}
	if _, ok := o.m[k]; ok {
		return true
	}
	if o.list {
		n, ok := index(k)
		return ok && n < len(o.arr) || k == "length" || listMethods[k] != nil
	}
	if o.lazy != nil {
		return o.get(k) != any(undef)
	}
	if o.class != nil {
		_, a := o.class.all[k]
		_, b := o.class.all["get "+k]
		_, c := o.class.all["set "+k]
		return a || b || c || o.class.display && clipMethods[k] != nil
	}
	if o.is != nil {
		for _, kind := range []byte{1, 2, 3} {
			if _, ok := o.is.staticTrait(k, kind); ok {
				return true
			}
		}
	}
	return false
}
func (r *run) find(k string) (any, bool) {
	for i := len(r.scope) - 1; i >= 0; i-- {
		if has(r.scope[i], k) {
			return r.scope[i], true
		}
	}
	for i := len(r.f.scope) - 1; i >= 0; i-- {
		if has(r.f.scope[i], k) {
			return r.f.scope[i], true
		}
	}
	return nil, false
}
func (v *vm) global(k string, from *swfFile) any {
	if x, ok := v.host[k]; ok {
		return x
	}
	if c := v.class(k, from); c != nil {
		return c.self
	}
	return v.miss(k)
}

type globalScope struct{}

func (r *run) invoke(x any, k string, a []any) any {
	if _, ok := x.(globalScope); ok {
		switch g := r.v.global(k, r.m.abc.file).(type) {
		case *function:
			return r.v.call(g, nil, a)
		case *object:
			if g.is != nil && len(a) > 0 {
				return a[0]
			}
			return &object{ghost: k + "()"}
		}
		return undef
	}
	return r.v.callMethod(x, k, a...)
}
func (r *run) newOf(c any, a []any) any {
	switch g := c.(type) {
	case *object:
		if g != nil && g.is != nil {
			return r.v.construct(g.is, a)
		}
		if g != nil && g.ghost != "" {
			return &object{ghost: "new " + g.ghost, loose: true, m: map[string]any{}}
		}
	case *function:
		if g.native != nil {
			return g.native(nil, a)
		}
	}
	r.v.fail("cannot make a new %s", toStr(c))
	return nil
}

func (r *run) loop() any {
	v, ops := r.v, r.m.ops
	for r.pc < len(ops) {
		i := &ops[r.pc]
		r.pc++
		if v.steps++; v.steps > 20_000_000 {
			v.steps = 0
			panic(fmt.Errorf("the rules do not come to an end in %s", r.f.name))
		}
		switch op := i.op; op {
		case 0x02, 0x09, 0x08, 0x78, 0x82, 0xf0, 0xf1, 0xef, 0x06, 0x07, 0xf2:
		case 0x03:
			panic(&thrown{r.pop()})
		case 0x04:
			k := r.name(i)
			x := r.pop()
			if c := r.f.home.super; c != nil {
				if t, ok := c.all["get "+k]; ok {
					r.push(v.call(v.bind(t, x, nil), x, nil))
					break
				}
				if t, ok := c.all[k]; ok {
					r.push(v.bind(t, x, nil))
					break
				}
			}
			r.push(v.get(x, k))
		case 0x05:
			y := r.pop()
			k := r.name(i)
			x := r.pop()
			if c := r.f.home.super; c != nil {
				if t, ok := c.all["set "+k]; ok {
					v.call(v.bind(t, x, nil), x, []any{y})
					break
				}
			}
			v.set(x, k, y)
		case 0x10:
			r.pc = i.jump[0]
		case 0x11:
			if toBool(r.pop()) {
				r.pc = i.jump[0]
			}
		case 0x12:
			if !toBool(r.pop()) {
				r.pc = i.jump[0]
			}
		case 0x0c, 0x0d, 0x0e, 0x0f, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a:
			y, x := r.pop(), r.pop()
			go2 := false
			switch op {
			case 0x13:
				go2 = same(x, y)
			case 0x14:
				go2 = !same(x, y)
			case 0x19:
				go2 = strict(x, y)
			case 0x1a:
				go2 = !strict(x, y)
			case 0x15, 0x0c, 0x18, 0x0f: // < and not <, >= and not >=
				l, k := less(x, y)
				switch op {
				case 0x15:
					go2 = l && k
				case 0x0c:
					go2 = !(l && k)
				case 0x18:
					go2 = !l && k
				default:
					go2 = l || !k
				}
			default:
				l, k := less(y, x) // x > y
				switch op {
				case 0x17:
					go2 = l && k
				case 0x0e:
					go2 = !(l && k)
				case 0x16:
					go2 = !l && k
				default:
					go2 = l || !k
				}
			}
			if go2 {
				r.pc = i.jump[0]
			}
		case 0x1b:
			n := int(toInt(r.pop()))
			if n >= 0 && n < len(i.jump)-1 {
				r.pc = i.jump[n+1]
			} else {
				r.pc = i.jump[0]
			}
		case 0x1c, 0x30:
			r.scope = append(r.scope, r.pop())
		case 0x1d:
			r.scope = r.scope[:len(r.scope)-1]
		case 0x1e, 0x23:
			n := int(toInt(r.pop()))
			o, _ := r.pop().(*object)
			if o == nil || n < 1 {
				r.push(undef)
				break
			}
			k := o.nameAt(n)
			if op == 0x1e {
				r.push(k)
			} else {
				r.push(v.get(o, toStr(k)))
			}
		case 0x1f:
			n := int(toInt(r.pop()))
			o, _ := r.pop().(*object)
			r.push(float64(o.next(n)))
		case 0x32:
			n := int(toInt(r.reg[i.b]))
			o, _ := r.reg[i.a].(*object)
			n = o.next(n)
			r.reg[i.b] = float64(n)
			r.push(n != 0)
		case 0x20:
			r.push(nil)
		case 0x21:
			r.push(undef)
		case 0x24, 0x25, 0x2c, 0x2d, 0x2e, 0x2f:
			r.push(i.v)
		case 0x26:
			r.push(true)
		case 0x27:
			r.push(false)
		case 0x28:
			r.push(math.NaN())
		case 0x29:
			r.pop()
		case 0x2a:
			r.push(r.st[len(r.st)-1])
		case 0x2b:
			n := len(r.st)
			r.st[n-1], r.st[n-2] = r.st[n-2], r.st[n-1]
		case 0x40:
			r.push(&function{name: r.f.name + "/inner", meth: r.m.abc.methods[i.a], scope: append(append([]any{}, r.f.scope...), r.scope...), home: r.f.home})
		case 0x41:
			a := r.args(i.a)
			this := r.pop()
			switch f := r.pop().(type) {
			case *function:
				r.push(v.call(f, this, a))
			case *object:
				if f != nil && f.is != nil && len(a) > 0 {
					r.push(a[0])
				} else {
					r.push(&object{ghost: "call"})
				}
			default:
				v.fail("not a function in %s", r.f.name)
			}
		case 0x42:
			a := r.args(i.a)
			r.push(r.newOf(r.pop(), a))
		case 0x45, 0x4e:
			a := r.args(i.a)
			k := r.name(i)
			x := r.pop()
			var res any = undef
			if c := r.f.home.super; c != nil {
				if t, ok := c.all[k]; ok {
					res = v.call(v.bind(t, x, nil), x, a)
				}
			}
			if op == 0x45 {
				r.push(res)
			}
		case 0x46, 0x4c, 0x4f:
			a := r.args(i.a)
			k := r.name(i)
			res := r.invoke(r.pop(), k, a)
			if op != 0x4f {
				r.push(res)
			}
		case 0x47:
			return undef
		case 0x48:
			return r.pop()
		case 0x49:
			a := r.args(i.a)
			x := r.pop()
			if c := r.f.home.super; c != nil {
				v.call(&function{name: c.name, meth: c.def.abc.methods[c.def.init], scope: []any{c.self}, home: c}, x, a)
			}
		case 0x4a:
			a := r.args(i.a)
			k := r.name(i)
			x := r.pop()
			if _, ok := x.(globalScope); ok {
				r.push(r.newOf(v.global(k, r.m.abc.file), a))
			} else {
				r.push(r.newOf(v.get(x, k), a))
			}
		case 0x53:
			r.args(i.a)
		case 0x55:
			a := r.args(2 * i.a)
			r.push(newObj())
			o := r.st[len(r.st)-1].(*object)
			for k := 0; k < len(a); k += 2 {
				o.put(toStr(a[k]), a[k+1])
			}
		case 0x56:
			r.push(newList(r.args(i.a)...))
		case 0x57:
			o := newObj()
			for _, t := range r.m.activ {
				o.m[t.name] = zero(t.typ)
			}
			r.push(o)
		case 0x5a:
			r.push(newObj())
		case 0x58:
			r.pop()
			r.push(nil)
		case 0x5d, 0x5e:
			k := r.name(i)
			if x, ok := r.find(k); ok {
				r.push(x)
			} else {
				r.push(globalScope{})
			}
		case 0x60, 0x5f:
			if x, ok := r.find(i.s); ok {
				r.push(v.get(x, i.s))
			} else {
				r.push(v.global(i.s, r.m.abc.file))
			}
		case 0x61, 0x68:
			y := r.pop()
			k := r.name(i)
			x := r.pop()
			if _, ok := x.(globalScope); !ok {
				v.set(x, k, y)
			}
		case 0x62:
			r.push(r.reg[i.a])
		case 0x63:
			r.reg[i.a] = r.pop()
		case 0x64:
			r.push(globalScope{})
		case 0x65:
			if i.a < len(r.scope) {
				r.push(r.scope[i.a])
			} else {
				r.push(undef)
			}
		case 0x66:
			k := r.name(i)
			x := r.pop()
			if _, ok := x.(globalScope); ok {
				r.push(v.global(k, r.m.abc.file))
			} else {
				r.push(v.get(x, k))
			}
		case 0x59:
			r.pop()
			r.push(undef)
		case 0x6a:
			k := r.name(i)
			if o, ok := r.pop().(*object); ok && o != nil {
				o.remove(k)
			}
			r.push(true)
		case 0x6c, 0x6d:
			var y any
			if op == 0x6d {
				y = r.pop()
			}
			o, _ := r.pop().(*object)
			k := "slot" + strconv.Itoa(i.a)
			for _, t := range r.m.activ {
				if t.kind == 0 && r.slot(t.name) == i.a {
					k = t.name
				}
			}
			if op == 0x6c {
				r.push(o.get(k))
			} else if o != nil {
				o.m[k] = y
			}
		case 0x70, 0x85:
			x := r.pop()
			if op == 0x85 && (x == nil || x == any(undef)) {
				r.push(nil)
			} else {
				r.push(toStr(x))
			}
		case 0x73:
			r.push(toInt(r.pop()))
		case 0x74:
			r.push(toUint(r.pop()))
		case 0x75:
			r.push(toNum(r.pop()))
		case 0x76:
			r.push(toBool(r.pop()))
		case 0x77:
			x := r.pop()
			if x == nil || x == any(undef) {
				v.fail("nothing where a thing is needed in %s", r.f.name)
			}
			r.push(x)
		case 0x80:
			r.push(coerce(r.pop(), i.s))
		case 0x86:
			x := r.pop()
			if v.isType(x, i.s) {
				r.push(x)
			} else {
				r.push(nil)
			}
		case 0x87:
			t := r.pop()
			x := r.pop()
			if v.isType(x, typeName(t)) {
				r.push(x)
			} else {
				r.push(nil)
			}
		case 0x90, 0xc4:
			r.push(-toNum(r.pop()))
		case 0x91:
			r.push(toNum(r.pop()) + 1)
		case 0xc0:
			r.push(toInt(r.pop()) + 1)
		case 0x93:
			r.push(toNum(r.pop()) - 1)
		case 0xc1:
			r.push(toInt(r.pop()) - 1)
		case 0x92, 0xc2:
			r.reg[i.a] = toNum(r.reg[i.a]) + 1
		case 0x94, 0xc3:
			r.reg[i.a] = toNum(r.reg[i.a]) - 1
		case 0x95:
			r.push(typeOf(r.pop()))
		case 0x96:
			r.push(!toBool(r.pop()))
		case 0x97:
			r.push(float64(^int32(toInt(r.pop()))))
		case 0xa0:
			y, x := r.pop(), r.pop()
			r.push(add(x, y))
		case 0xa1, 0xa2, 0xa3, 0xa4, 0xc5, 0xc6, 0xc7:
			y, x := toNum(r.pop()), toNum(r.pop())
			var z float64
			switch op {
			case 0xa1:
				z = x - y
			case 0xa2:
				z = x * y
			case 0xa3:
				z = x / y
			case 0xa4:
				z = math.Mod(x, y)
			case 0xc5:
				z = toInt(x + y)
			case 0xc6:
				z = toInt(x - y)
			case 0xc7:
				z = toInt(x * y)
			}
			r.push(z)
		case 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa:
			y, x := int32(toInt(r.pop())), int32(toInt(r.pop()))
			var z int32
			switch op {
			case 0xa5:
				z = x << (uint(y) & 31)
			case 0xa6:
				z = x >> (uint(y) & 31)
			case 0xa7:
				r.push(float64(uint32(x) >> (uint(y) & 31)))
				continue
			case 0xa8:
				z = x & y
			case 0xa9:
				z = x | y
			case 0xaa:
				z = x ^ y
			}
			r.push(float64(z))
		case 0xab:
			y, x := r.pop(), r.pop()
			r.push(same(x, y))
		case 0xac:
			y, x := r.pop(), r.pop()
			r.push(strict(x, y))
		case 0xad, 0xb0:
			y, x := r.pop(), r.pop()
			l, k := less(x, y)
			r.push(k && l == (op == 0xad))
		case 0xaf, 0xae:
			y, x := r.pop(), r.pop()
			l, k := less(y, x)
			r.push(k && l == (op == 0xaf))
		case 0xb1, 0xb3:
			t := r.pop()
			r.push(v.isType(r.pop(), typeName(t)))
		case 0xb2:
			r.push(v.isType(r.pop(), i.s))
		case 0xb4:
			o := r.pop()
			r.push(has(o, toStr(r.pop())))
		case 0xd0, 0xd1, 0xd2, 0xd3:
			r.push(r.reg[op-0xd0])
		case 0xd4, 0xd5, 0xd6, 0xd7:
			r.reg[op-0xd4] = r.pop()
		default:
			panic(fmt.Errorf("unknown instruction %#x in %s", op, r.f.name))
		}
	}
	return undef
}
func (r *run) slot(name string) int { // variables of an inner scope are numbered from 1 in the order they are listed
	n := 0
	for _, t := range r.m.activ {
		n++
		if t.name == name {
			return n
		}
	}
	return 0
}
func typeName(t any) string {
	if o, ok := t.(*object); ok && o != nil {
		if o.is != nil {
			return o.is.name
		}
		return o.ghost
	}
	if f, ok := t.(*function); ok {
		return f.name
	}
	return ""
}
func (v *vm) isType(x any, t string) bool {
	switch y := x.(type) {
	case float64:
		return t == "Number" || t == "Object" || (t == "int" || t == "uint") && y == math.Trunc(y)
	case string:
		return t == "String" || t == "Object"
	case bool:
		return t == "Boolean" || t == "Object"
	case *function:
		return t == "Function" || t == "Object"
	case *object:
		return y != nil && (t == "Object" || y.list && t == "Array" || y.class != nil && y.class.extends(t) || y.is != nil && t == "Class")
	}
	return false
}
func typeOf(x any) string {
	switch x.(type) {
	case float64:
		return "number"
	case string:
		return "string"
	case bool:
		return "boolean"
	case undefT:
		return "undefined"
	case *function:
		return "function"
	}
	return "object"
}

// --- what the language brings along ---
func arg(a []any, i int) any {
	if i < len(a) {
		return a[i]
	}
	return undef
}
func (v *vm) builtins() {
	fn := func(name string, f func(a []any) any) *function {
		return &function{name: name, native: func(_ any, a []any) any { return f(a) }}
	}
	h := v.host
	h["int"] = fn("int", func(a []any) any { return toInt(arg(a, 0)) })
	h["uint"] = fn("uint", func(a []any) any { return toUint(arg(a, 0)) })
	h["Number"] = fn("Number", func(a []any) any {
		if len(a) == 0 {
			return 0.0
		}
		return toNum(a[0])
	})
	h["String"] = fn("String", func(a []any) any {
		if len(a) == 0 {
			return ""
		}
		return toStr(a[0])
	})
	h["Boolean"] = fn("Boolean", func(a []any) any { return toBool(arg(a, 0)) })
	h["Object"] = fn("Object", func(a []any) any {
		if len(a) > 0 && !empty(a[0]) {
			return a[0]
		}
		return newObj()
	})
	h["Array"] = fn("Array", func(a []any) any {
		if len(a) == 1 {
			if n, ok := a[0].(float64); ok {
				l := newList()
				for i := 0.0; i < n; i++ {
					l.arr = append(l.arr, undef)
				}
				return l
			}
		}
		return newList(append([]any{}, a...)...)
	})
	h["Error"] = fn("Error", func(a []any) any { return newObj("message", arg(a, 0)) })
	h["isNaN"] = fn("isNaN", func(a []any) any { return math.IsNaN(toNum(arg(a, 0))) })
	h["trace"] = fn("trace", func(a []any) any { return undef })
	h["parseFloat"] = h["Number"]
	h["parseInt"] = fn("parseInt", func(a []any) any {
		s := strings.TrimSpace(toStr(arg(a, 0)))
		n := 0
		for n < len(s) && (s[n] >= '0' && s[n] <= '9' || n == 0 && s[n] == '-') {
			n++
		}
		x, err := strconv.Atoi(s[:n])
		if err != nil {
			return math.NaN()
		}
		return float64(x)
	})
	h["NaN"], h["Infinity"], h["undefined"] = math.NaN(), math.Inf(1), undef
	one := func(f func(float64) float64) *function {
		return fn("Math", func(a []any) any { return f(toNum(arg(a, 0))) })
	}
	h["Math"] = newObj("PI", math.Pi, "floor", one(math.Floor), "ceil", one(math.Ceil), "round", one(func(x float64) float64 { return math.Floor(x + .5) }), "abs", one(math.Abs), "sqrt", one(math.Sqrt), "sin", one(math.Sin), "cos", one(math.Cos), "log", one(math.Log),
		"random", fn("random", func(a []any) any { return v.rnd.Float64() }), "pow", fn("pow", func(a []any) any { return math.Pow(toNum(arg(a, 0)), toNum(arg(a, 1))) }),
		"max", fn("max", func(a []any) any {
			m := math.Inf(-1)
			for _, x := range a {
				m = math.Max(m, toNum(x))
			}
			return m
		}), "min", fn("min", func(a []any) any {
			m := math.Inf(1)
			for _, x := range a {
				m = math.Min(m, toNum(x))
			}
			return m
		}))
	h["Date"] = fn("Date", func(a []any) any { return newObj("time", 0.0) })
	h["getTimer"] = fn("getTimer", func(a []any) any { return 0.0 })
}

var objectMethods map[string]func(this any, a []any) any

func init() {
	objectMethods = map[string]func(this any, a []any) any{
		"hasOwnProperty": func(this any, a []any) any { return has(this, toStr(arg(a, 0))) },
		"toString":       func(this any, a []any) any { return toStr(this) },
	}
}

var numberMethods = map[string]func(this any, a []any) any{
	"toString": func(this any, a []any) any { return toStr(this) },
	"toFixed":  func(this any, a []any) any { return strconv.FormatFloat(toNum(this), 'f', int(toInt(arg(a, 0))), 64) },
}
var stringMethods = map[string]func(this any, a []any) any{
	"toString":    func(this any, a []any) any { return this },
	"toLowerCase": func(this any, a []any) any { return strings.ToLower(this.(string)) },
	"toUpperCase": func(this any, a []any) any { return strings.ToUpper(this.(string)) },
	"indexOf":     func(this any, a []any) any { return float64(strings.Index(this.(string), toStr(arg(a, 0)))) },
	"lastIndexOf": func(this any, a []any) any { return float64(strings.LastIndex(this.(string), toStr(arg(a, 0)))) },
	"charAt": func(this any, a []any) any {
		if s, n := this.(string), int(toInt(arg(a, 0))); n >= 0 && n < len(s) {
			return s[n : n+1]
		}
		return ""
	},
	"split": func(this any, a []any) any {
		l := newList()
		for _, s := range strings.Split(this.(string), toStr(arg(a, 0))) {
			l.arr = append(l.arr, s)
		}
		return l
	},
	"replace": func(this any, a []any) any {
		return strings.Replace(this.(string), toStr(arg(a, 0)), toStr(arg(a, 1)), 1)
	},
	"substr": func(this any, a []any) any {
		s := this.(string)
		from := int(toInt(arg(a, 0)))
		if from < 0 {
			from = max(0, len(s)+from)
		}
		from = min(from, len(s))
		if len(a) > 1 {
			return s[from:min(len(s), from+max(0, int(toInt(a[1]))))]
		}
		return s[from:]
	},
	"substring": func(this any, a []any) any {
		s := this.(string)
		x, y := min(max(0, int(toInt(arg(a, 0)))), len(s)), len(s)
		if len(a) > 1 {
			y = min(max(0, int(toInt(a[1]))), len(s))
		}
		return s[min(x, y):max(x, y)]
	},
}
var listMethods map[string]func(v *vm, o *object, a []any) any

func init() {
	listMethods = map[string]func(v *vm, o *object, a []any) any{
		"push": func(v *vm, o *object, a []any) any { o.arr = append(o.arr, a...); return float64(len(o.arr)) },
		"pop": func(v *vm, o *object, a []any) any {
			if len(o.arr) == 0 {
				return undef
			}
			x := o.arr[len(o.arr)-1]
			o.arr = o.arr[:len(o.arr)-1]
			return x
		},
		"shift": func(v *vm, o *object, a []any) any {
			if len(o.arr) == 0 {
				return undef
			}
			x := o.arr[0]
			o.arr = append([]any{}, o.arr[1:]...)
			return x
		},
		"unshift": func(v *vm, o *object, a []any) any {
			o.arr = append(append([]any{}, a...), o.arr...)
			return float64(len(o.arr))
		},
		"indexOf": func(v *vm, o *object, a []any) any {
			for i, x := range o.arr {
				if strict(x, arg(a, 0)) {
					return float64(i)
				}
			}
			return -1.0
		},
		"join": func(v *vm, o *object, a []any) any {
			s := make([]string, len(o.arr))
			for i, x := range o.arr {
				s[i] = toStr(x)
			}
			sep := ","
			if len(a) > 0 {
				sep = toStr(a[0])
			}
			return strings.Join(s, sep)
		},
		"concat": func(v *vm, o *object, a []any) any {
			l := newList(append([]any{}, o.arr...)...)
			for _, x := range a {
				if q, ok := x.(*object); ok && q != nil && q.list {
					l.arr = append(l.arr, q.arr...)
				} else {
					l.arr = append(l.arr, x)
				}
			}
			return l
		},
		"slice": func(v *vm, o *object, a []any) any {
			n := len(o.arr)
			at := func(i, d int) int {
				if i >= len(a) {
					return d
				}
				k := int(toInt(a[i]))
				if k < 0 {
					k += n
				}
				return min(max(k, 0), n)
			}
			x, y := at(0, 0), at(1, n)
			return newList(append([]any{}, o.arr[x:max(x, y)]...)...)
		},
		"splice": func(v *vm, o *object, a []any) any {
			n := len(o.arr)
			x := int(toInt(arg(a, 0)))
			if x < 0 {
				x = max(0, n+x)
			}
			x = min(x, n)
			c := n - x
			if len(a) > 1 {
				c = min(max(0, int(toInt(a[1]))), n-x)
			}
			out := newList(append([]any{}, o.arr[x:x+c]...)...)
			rest := append([]any{}, o.arr[x+c:]...)
			o.arr = o.arr[:x]
			if len(a) > 2 {
				o.arr = append(o.arr, a[2:]...)
			}
			o.arr = append(o.arr, rest...)
			return out
		},
		"sort": func(v *vm, o *object, a []any) any {
			f, ok := arg(a, 0).(*function)
			sort.SliceStable(o.arr, func(i, j int) bool {
				if ok {
					return toNum(v.call(f, nil, []any{o.arr[i], o.arr[j]})) < 0
				}
				return toStr(o.arr[i]) < toStr(o.arr[j])
			})
			return o
		},
		"sortOn": func(v *vm, o *object, a []any) any {
			k, opt := arg(a, 0), int(toInt(arg(a, 1)))
			keys := []any{k}
			if l, ok := k.(*object); ok && l.list {
				keys = l.arr
			}
			sort.SliceStable(o.arr, func(i, j int) bool {
				for _, k := range keys {
					x, y := v.get(o.arr[i], toStr(k)), v.get(o.arr[j], toStr(k))
					if opt&16 != 0 {
						x, y = toNum(x), toNum(y)
					}
					if opt&2 != 0 {
						x, y = y, x
					}
					if l, _ := less(x, y); l {
						return true
					}
					if l, _ := less(y, x); l {
						return false
					}
				}
				return false
			})
			return o
		},
		"reverse": func(v *vm, o *object, a []any) any {
			for i, j := 0, len(o.arr)-1; i < j; i, j = i+1, j-1 {
				o.arr[i], o.arr[j] = o.arr[j], o.arr[i]
			}
			return o
		},
		"toString": func(v *vm, o *object, a []any) any { return toStr(o) },
	}
}
