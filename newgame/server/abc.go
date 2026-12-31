package main

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"strings"
)

// Reading the compiled rules of the old game. They are kept in blocks called ABC inside its .swf files.
// Only the code is used: classes, methods and constants. avm.go runs them.

type trait struct {
	name string
	kind byte // 0 and 6 variable, 1 method, 2 getter, 3 setter, 4 class, 5 function
	id   int  // method
	typ  string
	val  any
	has  bool
}
type instr struct {
	op   byte
	a, b int
	s    string
	v    any
	jump []int
}
type handler struct{ from, to, target int }
type method struct {
	abc      *abc
	name     string
	params   []string
	defaults []any
	flags    byte
	locals   int
	code     []byte
	ops      []instr
	at       map[int]int // place of a byte in the code -> instruction
	except   []handler
	activ    []trait
}
type classDef struct {
	abc          *abc
	name, super  string
	init, cinit  int
	inst, static []trait
	class        *class
}
type swfFile struct {
	name    string
	abcs    []*abc
	clips   map[string]*timeline // by class
	ids     map[int]*timeline
	lib     bool
	classes map[string]*class
}
type timeline struct {
	frames int
	labels map[string]int
	parts  map[string]int // named clips inside -> their number
	file   *swfFile
	class  string
}
type abc struct {
	file    *swfFile
	ints    []float64
	uints   []float64
	doubles []float64
	strs    []string
	names   []string
	late    []bool // the name is made while running: a[b]
	methods []*method
	classes map[string]*classDef
}

func openSwf(file string) (f *swfFile, err error) {
	b, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	return readSwf(file, b)
}

func readSwf(name string, b []byte) (f *swfFile, err error) {
	defer func() {
		if r := recover(); r != nil {
			f, err = nil, fmt.Errorf("%s is damaged: %v", name, r)
		}
	}()
	if len(b) < 20 {
		return nil, errors.New(name + " is not a swf")
	}
	if b[0] == 'C' {
		z, err := zlib.NewReader(bytes.NewReader(b[8:]))
		if err != nil {
			return nil, err
		}
		rest, err := io.ReadAll(z)
		if err != nil {
			return nil, err
		}
		b = append(append([]byte{}, b[:8]...), rest...)
	}
	f = &swfFile{name: name, clips: map[string]*timeline{}}
	ids, names := map[int]*timeline{}, map[int][]string{}
	u16 := func(i int) int { return int(binary.LittleEndian.Uint16(b[i:])) }
	text := func(i int) string { return string(b[i : i+bytes.IndexByte(b[i:], 0)]) }
	var tags func(i, end int, t *timeline) error
	tags = func(i, end int, t *timeline) error {
		for i+2 <= end {
			h := u16(i)
			l := h & 63
			i += 2
			if l == 63 {
				l = int(binary.LittleEndian.Uint32(b[i:]))
				i += 4
			}
			switch h >> 6 {
			case 0:
				return nil
			case 1:
				t.frames++
			case 43:
				t.labels[text(i)] = t.frames + 1
			case 26, 70:
				if n, id := placed(b[i:i+l], h>>6 == 70); n != "" && id > 0 {
					if _, ok := t.parts[n]; !ok {
						t.parts[n] = id
					}
				}
			case 39:
				c := &timeline{labels: map[string]int{}, parts: map[string]int{}, file: f}
				ids[u16(i)] = c
				if err := tags(i+4, i+l, c); err != nil {
					return err
				}
			case 76:
				p := i + 2
				for n := u16(i); n > 0; n-- {
					s := text(p + 2)
					names[u16(p)] = append(names[u16(p)], s)
					p += 3 + len(s)
				}
			case 82:
				q := i + 4
				for b[q] != 0 {
					q++
				}
				c, err := parseABC(b[q+1 : i+l])
				if err != nil {
					return fmt.Errorf("%s: %w", name, err)
				}
				c.file = f
				f.abcs = append(f.abcs, c)
			}
			i += l
		}
		return nil
	}
	root := &timeline{labels: map[string]int{}, parts: map[string]int{}, file: f}
	ids[0], f.ids = root, ids
	if err := tags(8+(5+4*int(b[8]>>3)+7)>>3+4, len(b), root); err != nil {
		return nil, err
	}
	for id, list := range names {
		for _, n := range list {
			if t := ids[id]; t != nil {
				if i := strings.LastIndexByte(n, '.'); i >= 0 {
					n = n[i+1:]
				}
				f.clips[n] = t
				t.class = n
			}
		}
	}
	if f.abcs == nil {
		return nil, errors.New("no code in " + name)
	}
	return f, nil
}

// placed reads the name and the number of a thing that is put on the stage
func placed(b []byte, three bool) (name string, id int) {
	fl, p := b[0], 1
	fl2 := byte(0)
	if three {
		fl2, p = b[1], 2
	}
	p += 2
	if fl2&8 != 0 || fl2&16 != 0 && fl&2 != 0 { // class name
		p += bytes.IndexByte(b[p:], 0) + 1
	}
	if fl&2 != 0 {
		id = int(binary.LittleEndian.Uint16(b[p:]))
		p += 2
	}
	if fl&32 == 0 {
		return "", id
	}
	bit := p * 8
	bits := func(n int) (x int) {
		for ; n > 0; n-- {
			x = x<<1 | int(b[bit>>3]>>(7-bit&7)&1)
			bit++
		}
		return
	}
	if fl&4 != 0 { // matrix
		for k := 0; k < 2; k++ {
			if bits(1) == 1 {
				n := bits(5)
				bits(2 * n)
			}
		}
		n := bits(5)
		bits(2 * n)
		bit = (bit + 7) &^ 7
	}
	if fl&8 != 0 { // colour change
		more, mult := bits(1), bits(1)
		n := bits(4)
		bits(4 * n * (more + mult))
		bit = (bit + 7) &^ 7
	}
	p = bit >> 3
	if fl&16 != 0 {
		p += 2
	}
	return string(b[p : p+bytes.IndexByte(b[p:], 0)]), id
}

func parseABC(a []byte) (c *abc, err error) {
	defer func() {
		if r := recover(); r != nil {
			c, err = nil, fmt.Errorf("damaged code: %v", r)
		}
	}()
	p := 4
	u := func() int {
		r, s := uint32(0), 0
		for {
			c := a[p]
			p++
			r |= uint32(c&127) << s
			s += 7
			if c&128 == 0 || s >= 35 {
				return int(r)
			}
		}
	}
	count := func() int { return max(u(), 1) }
	c = &abc{ints: []float64{0}, uints: []float64{0}, doubles: []float64{math.NaN()}, strs: []string{""}, names: []string{"*"}, late: []bool{false}, classes: map[string]*classDef{}}
	for n := count(); n > 1; n-- {
		c.ints = append(c.ints, float64(int32(u())))
	}
	for n := count(); n > 1; n-- {
		c.uints = append(c.uints, float64(uint32(u())))
	}
	for n := count(); n > 1; n-- {
		c.doubles = append(c.doubles, math.Float64frombits(binary.LittleEndian.Uint64(a[p:])))
		p += 8
	}
	for n := count(); n > 1; n-- {
		l := u()
		c.strs = append(c.strs, string(a[p:p+l]))
		p += l
	}
	for n := count(); n > 1; n-- {
		p++
		u()
	}
	for n := count(); n > 1; n-- {
		for k := u(); k > 0; k-- {
			u()
		}
	}
	for n := count(); n > 1; n-- {
		k := a[p]
		p++
		name, late := "*", false
		switch k {
		case 7, 13:
			u()
			name = c.strs[u()]
		case 9, 14:
			name = c.strs[u()]
			u()
		case 15, 16:
			name = c.strs[u()]
		case 17, 18, 27, 28:
			late = true
			if k > 18 {
				u()
			}
		case 29:
			name = c.names[u()]
			for j := u(); j > 0; j-- {
				u()
			}
		}
		c.names, c.late = append(c.names, name), append(c.late, late)
	}
	value := func(i int, k byte) any {
		switch k {
		case 1:
			return c.strs[i]
		case 3:
			return c.ints[i]
		case 4:
			return c.uints[i]
		case 6:
			return c.doubles[i]
		case 10:
			return false
		case 11:
			return true
		case 0:
			return undef
		}
		return nil
	}
	for n := u(); n > 0; n-- {
		m := &method{abc: c}
		pc := u()
		u()
		for j := 0; j < pc; j++ {
			m.params = append(m.params, c.names[u()])
		}
		m.name = c.strs[u()]
		m.flags = a[p]
		p++
		if m.flags&8 != 0 {
			for o := u(); o > 0; o-- {
				i := u()
				m.defaults = append(m.defaults, value(i, a[p]))
				p++
			}
		}
		if m.flags&128 != 0 {
			for j := 0; j < pc; j++ {
				u()
			}
		}
		c.methods = append(c.methods, m)
	}
	for n := u(); n > 0; n-- {
		u()
		for k := 2 * u(); k > 0; k-- {
			u()
		}
	}
	traits := func() (o []trait) {
		for n := u(); n > 0; n-- {
			t := trait{name: c.names[u()]}
			k := a[p]
			p++
			t.kind = k & 15
			x, y := u(), u()
			_ = x
			t.id = y
			if t.kind == 0 || t.kind == 6 {
				t.typ = c.names[y]
				if i := u(); i != 0 {
					t.val, t.has = value(i, a[p]), true
					p++
				}
			}
			if k&64 != 0 {
				for j := u(); j > 0; j-- {
					u()
				}
			}
			o = append(o, t)
		}
		return
	}
	defs := make([]*classDef, u())
	for i := range defs {
		d := &classDef{abc: c, name: c.names[u()], super: c.names[u()]}
		f := a[p]
		p++
		if f&8 != 0 {
			u()
		}
		for j := u(); j > 0; j-- {
			u()
		}
		d.init, d.inst = u(), traits()
		defs[i] = d
	}
	for _, d := range defs {
		d.cinit, d.static = u(), traits()
		if _, twice := c.classes[d.name]; !twice || d.name != "SingletonBlocker" {
			c.classes[d.name] = d
		}
	}
	for n := u(); n > 0; n-- {
		u()
		traits()
	}
	for n := u(); n > 0; n-- {
		m := c.methods[u()]
		u()
		m.locals = u()
		u()
		u()
		l := u()
		m.code = a[p : p+l]
		p += l
		for x := u(); x > 0; x-- {
			m.except = append(m.except, handler{u(), u(), u()})
			u()
			u()
		}
		m.activ = traits()
	}
	return c, nil
}

// what follows each instruction: m a name, u a number, b a byte, j a jump, s i n d a constant
var shape = map[byte]string{4: "m", 5: "m", 8: "u", 0x25: "h", 0x24: "b", 0x2c: "s", 0x2d: "i", 0x2e: "n", 0x2f: "d", 0x31: "u", 0x32: "uu", 0x40: "u", 0x41: "u", 0x42: "u", 0x43: "uu", 0x44: "uu", 0x45: "mu", 0x46: "mu", 0x49: "u", 0x4a: "mu", 0x4c: "mu", 0x4e: "mu", 0x4f: "mu", 0x53: "u", 0x55: "u", 0x56: "u", 0x58: "u", 0x59: "m", 0x5a: "u", 0x5d: "m", 0x5e: "m", 0x5f: "m", 0x60: "m", 0x61: "m", 0x62: "u", 0x63: "u", 0x65: "b", 0x66: "m", 0x68: "m", 0x6a: "m", 0x6c: "u", 0x6d: "u", 0x6e: "u", 0x6f: "u", 0x80: "m", 0x86: "m", 0x92: "u", 0x94: "u", 0xb2: "m", 0xc2: "u", 0xc3: "u", 0xf0: "u", 0xf1: "u", 0xf2: "u"}

func (m *method) decode() {
	c, a, p := m.abc, m.code, 0
	u := func() int {
		r, s := uint32(0), 0
		for {
			c := a[p]
			p++
			r |= uint32(c&127) << s
			s += 7
			if c&128 == 0 || s >= 35 {
				return int(r)
			}
		}
	}
	s24 := func() int {
		v := int(a[p]) | int(a[p+1])<<8 | int(int8(a[p+2]))<<16
		p += 3
		return v
	}
	m.at = map[int]int{}
	ops := []instr{}
	for p < len(a) {
		at := p
		m.at[at] = len(ops)
		i := instr{op: a[p]}
		p++
		switch {
		case i.op >= 0x0c && i.op <= 0x1a:
			v := s24()
			i.jump = []int{p + v}
		case i.op == 0x1b:
			i.jump = []int{at + s24()}
			for n := u() + 1; n > 0; n-- {
				i.jump = append(i.jump, at+s24())
			}
		case i.op == 0xef:
			p++
			u()
			p++
			u()
		default:
			first := true
			for _, k := range shape[i.op] {
				n := 0
				switch k {
				case 'b':
					n = int(int8(a[p]))
					p++
				case 'h':
					n = int(int16(u()))
				default:
					n = u()
				}
				switch k {
				case 'm':
					i.s = c.names[n]
					if c.late[n] {
						i.s, i.v = "", true
					}
				case 's':
					i.v = c.strs[n]
				case 'i':
					i.v = c.ints[n]
				case 'n':
					i.v = c.uints[n]
				case 'd':
					i.v = c.doubles[n]
				}
				if k == 'm' {
					continue
				}
				if first {
					i.a = n
					first = false
				} else {
					i.b = n
				}
			}
			if i.op == 0x24 || i.op == 0x25 {
				i.v = float64(i.a)
			}
		}
		ops = append(ops, i)
	}
	m.at[len(a)] = len(ops)
	for k := range ops {
		for j, t := range ops[k].jump {
			ops[k].jump[j] = m.at[t]
		}
	}
	m.ops = ops
}
