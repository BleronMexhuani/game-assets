package main

import "strconv"

// The timelines of the old game, played without a picture: 24 frames a second, and the little scripts on the frames
// ("this is the moment of the hit", "the move is over") run at their moment.

type clip struct {
	o       *object
	line    *timeline
	frame   int
	playing bool
	fresh   bool // the script of this frame has not run yet
	gone    bool
	scripts map[int]any
	started int // when it was last told to go somewhere
}

func (v *vm) stage(o *object) {
	c := &clip{o: o, line: o.class.clip, frame: 1, playing: true, fresh: true, scripts: map[int]any{}}
	if c.line == nil {
		c.line = &timeline{frames: 1, labels: map[string]int{}, parts: map[string]int{}}
	}
	o.mc = c
	v.clips = append(v.clips, c)
}

// part gives a named clip inside a clip, made when the code first asks for it
func (v *vm) part(o *object, name string) *object {
	id, ok := o.mc.line.parts[name]
	if !ok {
		return nil
	}
	t := o.mc.line.file.ids[id]
	if t == nil { // not a clip: a field of words, or a drawing
		if v.child == nil {
			return nil
		}
		p := &object{ghost: name, loose: true, m: map[string]any{}}
		o.put(name, p)
		return p
	}
	c := v.class(t.class, t.file)
	if c == nil || !c.display {
		c = &class{name: "Part", def: &classDef{abc: t.file.abcs[0]}, all: map[string]member{}, types: map[string]string{}, display: true, clip: t}
		p := &object{class: c, m: map[string]any{}}
		v.stage(p)
		p.put("name", name)
		o.put(name, p)
		return p
	}
	p := v.construct(c, nil)
	p.put("name", name)
	o.put(name, p)
	return p
}

var clipMethods map[string]func(v *vm, o *object, a []any) any

func init() {
	nothing := func(v *vm, o *object, a []any) any { return undef }
	jump := func(play bool) func(v *vm, o *object, a []any) any {
		return func(v *vm, o *object, a []any) any {
			n := 0
			switch x := arg(a, 0).(type) {
			case float64:
				n = int(x)
			case string:
				n = o.mc.line.labels[x]
				if n == 0 {
					n, _ = strconv.Atoi(x)
				}
			}
			if v.onLabel != nil && play {
				v.onLabel(o, toStr(arg(a, 0)))
			}
			if n > 0 && n <= max(1, o.mc.line.frames) {
				o.mc.frame, o.mc.fresh = n, true
			}
			o.mc.playing, o.mc.started = play, v.now
			return undef
		}
	}
	clipMethods = map[string]func(v *vm, o *object, a []any) any{
		"gotoAndPlay": jump(true), "gotoAndStop": jump(false),
		"stop": func(v *vm, o *object, a []any) any { o.mc.playing = false; return undef },
		"play": func(v *vm, o *object, a []any) any { o.mc.playing = true; return undef },
		"addFrameScript": func(v *vm, o *object, a []any) any {
			for i := 0; i+1 < len(a); i += 2 {
				o.mc.scripts[int(toInt(a[i]))+1] = a[i+1]
			}
			return undef
		},
		"addChild": func(v *vm, o *object, a []any) any {
			if v.onChild != nil {
				v.onChild(o, arg(a, 0))
			}
			return arg(a, 0)
		},
		"getChildAt": func(v *vm, o *object, a []any) any {
			if v.child != nil {
				return newObj("name", v.child())
			}
			return nil
		},
		"addChildAt": nothing, "removeChild": nothing, "removeChildAt": nothing, "getChildByName": func(v *vm, o *object, a []any) any { return nil },
		"addEventListener": nothing, "removeEventListener": nothing, "contains": func(v *vm, o *object, a []any) any { return false },
		"globalToLocal": func(v *vm, o *object, a []any) any { return arg(a, 0) }, "localToGlobal": func(v *vm, o *object, a []any) any { return arg(a, 0) },
		"setChildIndex": nothing, "startDrag": nothing, "stopDrag": nothing, "dispatchEvent": nothing,
	}
}

type timer struct {
	at int
	do func()
}

// after does something so many frames from now
func (v *vm) after(frames int, do func()) { v.timers = append(v.timers, &timer{v.now + frames, do}) }

// script runs what stands on a frame. As in Flash, a mistake in it ends the script but not the game.
func (v *vm) script(f *function, o *object) {
	depth := v.depth
	defer func() {
		if e := recover(); e != nil {
			t, ok := e.(*thrown)
			if !ok {
				panic(e)
			}
			v.depth, v.stack = depth, v.stack[:depth]
			v.missing["SCRIPT "+toStr(t.v)]++
		}
	}()
	v.call(f, o, nil)
}

// tick is one frame of the game
func (v *vm) tick() {
	v.now++
	v.steps = 0
	due := []*timer{}
	rest := v.timers[:0:0]
	for _, t := range v.timers {
		if t.at <= v.now {
			due = append(due, t)
		} else {
			rest = append(rest, t)
		}
	}
	v.timers = rest
	for _, t := range due {
		t.do()
	}
	for _, c := range append([]*clip{}, v.clips...) {
		if c.fresh {
			c.fresh = false
		} else if c.playing && c.line.frames > 1 {
			if c.frame++; c.frame > c.line.frames {
				c.frame = 1
			}
		} else {
			continue
		}
		if f, ok := c.scripts[c.frame].(*function); ok {
			v.script(f, c.o)
		}
	}
}
