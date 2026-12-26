package main

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"reflect"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

// away is an address that nobody can reach in some spans of time, counted in seconds from the beginning.
type away struct {
	*watch
	began time.Time
	// How long a good answer takes.
	takes time.Duration
	// Whoever asks then is refused at once and does not have to wait.
	refuses bool
	heard   []pause
	// For the two below: several questions are out at once.
	one   sync.Mutex
	spans [][2]int
	asked int
	// What was done about it, in seconds from the beginning.
	cuts, begins []int
}

func (a *away) now() int { return int(time.Since(a.began) / time.Second) }

func (a *away) isGone() bool {
	a.one.Lock()
	defer a.one.Unlock()
	now := a.now()
	for _, span := range a.spans {
		if now >= span[0] && now < span[1] {
			return true
		}
	}
	return false
}

// comesBack ends every span, while some still ask.
func (a *away) comesBack() {
	a.one.Lock()
	defer a.one.Unlock()
	a.spans = nil
}

func newAway(spans ...[2]int) *away {
	a := &away{began: time.Now(), spans: spans, takes: time.Second}
	a.watch = &watch{
		ask: func(ctx context.Context) error {
			a.one.Lock()
			a.asked++
			a.one.Unlock()
			for began := time.Now(); time.Since(began) < time.Minute; time.Sleep(time.Second) {
				if !a.isGone() {
					time.Sleep(a.takes)
					return nil
				}
				if a.refuses {
					return errors.New("closed")
				}
			}
			return errors.New("nobody has answered for a minute")
		},
		others:  func(context.Context) bool { return true },
		visited: func() bool { return false },
		came:    func() time.Time { return time.Time{} },
		state:   func() (int, pressure) { return 7, 1 },
		tell:    func(one pause) { a.heard = append(a.heard, one) },
		cut:     func() { a.cuts = append(a.cuts, a.now()) },
		anew:    func() { a.begins = append(a.begins, a.now()) },
		isFree:  func() bool { return true },
		// As when the address has just been opened.
		isTrusted: true,
	}
	return a
}

// passes lets the watch go on for a while.
func (a *away) passes(long time.Duration) {
	ctx, cancel := context.WithCancel(context.Background())
	go a.run(ctx)
	time.Sleep(long)
	cancel()
	time.Sleep(2 * time.Minute)
	synctest.Wait()
}

func (a *away) length(t *testing.T) time.Duration {
	t.Helper()
	if len(a.heard) != 1 {
		t.Fatalf("%+v", a.heard)
	}
	return a.heard[0].To.Sub(a.heard[0].From)
}

func TestAnAddressThatAnswersIsNotWorthAWord(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := newAway()
		a.takes = 6 * time.Second
		a.passes(time.Hour)
		if len(a.heard) > 0 || a.asked < 50 || a.asked > 60 {
			t.Fatal(a.heard, a.asked)
		}
	})
}

func TestWhileSomebodyIsInsideTheAddressIsAskedMoreOften(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := newAway()
		a.visited = func() bool { return true }
		a.passes(time.Hour)
		if a.asked < 200 || a.asked > 240 {
			t.Fatal(a.asked)
		}
	})
}

func TestABreakIsToldWithItsLengthOnceItIsOver(t *testing.T) {
	for name, refuses := range map[string]bool{"in silence": false, "with a refusal": true} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				// The first question comes after a minute, in the middle of it.
				a := newAway([2]int{50, 200})
				a.refuses = refuses
				a.passes(10 * time.Minute)
				if long := a.length(t); long < 135*time.Second || long > 145*time.Second || a.heard[0].Why != "way" || a.heard[0].Load != 7 {
					t.Fatalf("%v %+v", long, a.heard)
				}
				if a.asked > 80 {
					t.Fatal("asked too often", a.asked)
				}
			})
		})
	}
}

func TestAHiccupIsNotABreak(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := newAway([2]int{55, 66})
		a.passes(10 * time.Minute)
		if len(a.heard) > 0 {
			t.Fatalf("%+v", a.heard)
		}
	})
}

func TestTheReasonIsTheLineWhenNothingElseAnswersEither(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := newAway([2]int{50, 200})
		a.others = func(context.Context) bool { return !a.isGone() }
		a.passes(10 * time.Minute)
		if a.length(t); a.heard[0].Why != "line" {
			t.Fatalf("%+v", a.heard)
		}
	})
}

// On 25 December the service did not answer for a minute, and the page said that it was Tailscale.
func TestWhenOnlyTheServiceIsSilentItIsNamedAndTheWayIsLeftAlone(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := newAway([2]int{50, 500})
		asks := a.ask
		a.ask = func(ctx context.Context) error {
			if a.isGone() {
				time.Sleep(timeToServe)
				return errBusy
			}
			return asks(ctx)
		}
		a.passes(time.Hour)
		if a.length(t); a.heard[0].Why != "service" || len(a.cuts)+len(a.begins) > 0 {
			t.Fatalf("%+v, new lines %v, anew %v", a.heard, a.cuts, a.begins)
		}
	})
}

func TestAnAddressThatFallsSilentGetsNewLinesSoonAndBeginsAnewOnlyWhenThatHasNotHelped(t *testing.T) {
	for name, one := range map[string]struct {
		helps        string
		cuts, begins int
		// The length of the break in seconds.
		least, most int
	}{
		"new lines help":     {"cut", 1, 0, 20, 45},
		"only the beginning": {"anew", 1, 1, 180, 200},
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				a := newAway([2]int{50, 100_000})
				cut, anew := a.cut, a.anew
				a.cut = func() {
					if cut(); one.helps == "cut" {
						a.comesBack()
					}
				}
				a.anew = func() {
					anew()
					a.comesBack()
				}
				a.passes(time.Hour)
				if len(a.cuts) != one.cuts || len(a.begins) != one.begins {
					t.Fatalf("new lines %v, anew %v, %+v", a.cuts, a.begins, a.heard)
				}
				if long := int(a.length(t).Seconds()); long < one.least || long > one.most || a.heard[0].Why != "way" {
					t.Fatalf("%d s: %+v", long, a.heard)
				}
			})
		})
	}
}

func TestWhatWouldNotHelpOrWouldDoHarmIsNotDone(t *testing.T) {
	for name, one := range map[string]struct {
		change       func(a *away)
		cuts, begins int
	}{
		"nothing else on the net answers":                              {func(a *away) { a.others = func(context.Context) bool { return false } }, 0, 0},
		"the address has never answered this Mac, as behind some VPNs": {func(a *away) { a.isTrusted = false }, 0, 0},
		"a phone is inside by the other door":                          {func(a *away) { a.isFree = func() bool { return false } }, 1, 0},
		"the Mac is at the end of its memory":                          {func(a *away) { a.state = func() (int, pressure) { return 300, critical } }, 1, 0},
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				a := newAway([2]int{50, 1800})
				one.change(a)
				a.passes(time.Hour)
				if len(a.cuts) != one.cuts || len(a.begins) != one.begins {
					t.Fatalf("new lines %v, anew %v", a.cuts, a.begins)
				}
			})
		})
	}
}

func TestWhenTheNetIsBackTheAddressGetsTimeToComeBackByItself(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := newAway([2]int{50, 1212})
		a.others = func(context.Context) bool { return a.now() >= 1200 }
		a.passes(time.Hour)
		if a.length(t); a.heard[0].Why != "line" || len(a.cuts)+len(a.begins) > 0 {
			t.Fatalf("%+v, new lines %v, anew %v", a.heard, a.cuts, a.begins)
		}
	})
}

// Behind some VPNs this Mac does not reach its own address, and the phones do.
func TestAPhoneThatComesInMeanwhileShowsThatTheAddressWorks(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := newAway([2]int{50, 100_000})
		a.came = func() time.Time { return a.began.Add(time.Since(a.began).Truncate(5 * time.Second)) }
		a.passes(time.Hour)
		// Once it cannot know that yet, and from then on it says nothing.
		if len(a.heard) > 1 || a.heard[0].To.Sub(a.heard[0].From) > 20*time.Second {
			t.Fatalf("%+v", a.heard)
		}
		if len(a.cuts)+len(a.begins) > 0 {
			t.Fatal(a.cuts, a.begins)
		}
	})
}

func TestANameThatThisMacCannotFindSaysNothingAboutThePhone(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := newAway([2]int{0, 200})
		a.ask = func(context.Context) error {
			if a.isGone() {
				return &net.DNSError{Err: "no such host", IsNotFound: true}
			}
			return nil
		}
		a.passes(time.Hour)
		if len(a.heard) > 0 {
			t.Fatalf("%+v", a.heard)
		}
	})
}

func TestAMacThatHasStoodStillOrSleptIsNamedAsTheReason(t *testing.T) {
	noon := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	for _, one := range []struct {
		name string
		// Seconds between two beats, on the wall and of being awake.
		passed, awake int
		memory        pressure
		// Seconds of the break around it, before and after.
		before, after int
		why           string
		isTold        bool
	}{
		{"awake all the time", 1, 1, warning, 30, 30, "way", false},
		{"a moment", 2, 2, warning, 30, 30, "way", false},
		{"short of memory", 17, 17, warning, 10, 10, "memory", true},
		{"only busy", 17, 17, 1, 10, 10, "busy", true},
		{"short, and in the middle of a long break", 5, 5, warning, 60, 60, "way", false},
		// Then the VPN stands still, and only what is right in the memory goes on.
		{"at the end of its memory, and we have hardly felt it", 5, 5, critical, 60, 60, "memory", false},
		{"asleep", 3600, 1, critical, 0, 10, "asleep", true},
	} {
		t.Run(one.name, func(t *testing.T) {
			var heard []pause
			w := &watch{tell: func(p pause) { heard = append(heard, p) }}
			w.beat(felt{noon, 20, 1}, time.Hour)
			end := noon.Add(time.Duration(one.passed) * time.Second)
			up := time.Hour + time.Duration(one.awake)*time.Second
			_, isTold := w.beat(felt{end, 132, one.memory}, up)
			// When it is told, all is well again.
			w.beat(felt{end.Add(time.Second), 3, 1}, up+time.Second)
			if isTold != one.isTold {
				t.Fatal("told by itself:", isTold)
			}
			w.say(noon.Add(-time.Duration(one.before)*time.Second), end.Add(time.Duration(one.after)*time.Second), "way")
			if heard[0].Why != one.why || heard[0].Load != 132 {
				t.Fatalf("%+v", heard[0])
			}
		})
	}
}

func TestAPauseIsWrittenAsTheServiceReadsIt(t *testing.T) {
	at := time.Date(2026, 12, 24, 19, 30, 5, 700, time.FixedZone("here", 3600))
	var heard pause
	w := &watch{tell: func(one pause) { heard = one }}
	w.beat(felt{at.Add(time.Second).Round(0), 132, 1}, time.Hour)
	w.say(at, at.Add(71*time.Second), "line")
	written, _ := json.Marshal(map[string]pause{"pause": heard})
	var read, wanted any
	json.Unmarshal(written, &read)
	json.Unmarshal([]byte(`{"pause":{"from":"2026-12-24T18:30:05Z","to":"2026-12-24T18:31:16Z","why":"line","load":132}}`), &wanted)
	if !reflect.DeepEqual(read, wanted) {
		t.Fatal(string(written))
	}
}

func TestABreakIsNotBlamedOnWhatWasBeforeOrAfterIt(t *testing.T) {
	noon := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	var heard pause
	w := &watch{tell: func(one pause) { heard = one }}
	for second := range 120 {
		one := felt{noon.Add(time.Duration(second) * time.Second), 300, critical}
		if second >= 30 && second <= 60 {
			one.load, one.memory = 5, 1
		}
		w.beat(one, time.Duration(second)*time.Second)
	}
	w.say(noon.Add(31*time.Second), noon.Add(59*time.Second), "line")
	if heard.Why != "line" || heard.Load != 5 {
		t.Fatalf("%+v", heard)
	}
}

func TestTheWatchDoesNotGrowWithTheTime(t *testing.T) {
	var p pulse
	at := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	for second := range 3 * 3600 {
		// Every tenth beat is late.
		at = at.Add(time.Second)
		if second%10 == 0 {
			at = at.Add(4 * time.Second)
		}
		p.beat(felt{at, 1, 1}, at.Sub(time.Time{}))
	}
	if len(p.felt) > 3601 || len(p.still) > 361 {
		t.Fatal(len(p.felt), len(p.still))
	}
}
