package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"sync"
	"time"
)

// watch notices when a phone could not have come in, for how long and why. It asks the public address as a phone does, by way
// of the names and the relays of the outside world, and it feels whether this Mac stands still.
type watch struct {
	// Asks the address over a new connection.
	ask func(context.Context) error
	// Whether anything else on the net answers.
	others func(context.Context) bool
	// Somebody is inside.
	visited func() bool
	// How this Mac is: how many programs want to work at once, and how much its memory is pressed.
	state func() (load int, memory pressure)
	tell  func(pause)
	pulse
}

// pressure is what macOS says about its memory.
type pressure int

const (
	warning pressure = 2
	// Now everything waits for the disk: the programs, and with them the VPN and we.
	critical pressure = 4
)

// pause is a time in which nobody could come in.
type pause struct {
	From time.Time `json:"from"`
	To   time.Time `json:"to"`
	// "asleep": the Mac slept. "memory" and "busy": it was on and stood still. "line": nothing else on the net has answered either.
	// "way": only the address was silent.
	Why  string `json:"why"`
	Load int    `json:"load"`
}

const (
	// So often the address is asked.
	whileVisited = 15 * time.Second
	whileQuiet   = time.Minute
	whileSilent  = 3 * time.Second
	// By then a phone says that something is wrong. Anything shorter is not worth a word.
	tooLong = 10 * time.Second
	// The pulse beats once a second. When it was so late, the whole Mac has stood still.
	standstill = 3 * time.Second
	// A pause belongs to the reason that has taken a fifth of it.
	enough = 5
	// No question goes further back.
	remembered = time.Hour
)

func (w *watch) run(ctx context.Context) {
	go func() {
		for ; ctx.Err() == nil; time.Sleep(time.Second) {
			load, memory := w.state()
			if long, ok := w.beat(felt{time.Now().Round(0), load, memory}, time.Since(born)); ok {
				w.say(long.from, long.to, false)
			}
		}
	}()
	for ctx.Err() == nil {
		wait := whileQuiet
		if w.visited() {
			wait = whileVisited
		}
		select {
		case <-ctx.Done():
		case <-time.After(wait):
			w.look(ctx)
		}
	}
}

// look asks until there is an answer.
func (w *watch) look(ctx context.Context) {
	from := time.Now()
	var reached, silent int
	sound := func() {
		if w.others(ctx) {
			reached++
		} else {
			silent++
		}
	}
	for ctx.Err() == nil {
		answer := make(chan error, 1)
		go func() { answer <- w.ask(ctx) }()
		var err error
		for waits := true; waits; {
			select {
			case err = <-answer:
				waits = false
			case <-time.After(tooLong):
				sound()
			}
		}
		// The names of the outside world may be hidden from this Mac by a VPN. Then nothing can be seen from here.
		var name *net.DNSError
		if errors.As(err, &name) && name.IsNotFound {
			return
		}
		if err == nil {
			if to := time.Now(); to.Sub(from) >= tooLong {
				w.say(from, to, silent >= max(reached, 1))
			}
			return
		}
		sound()
		time.Sleep(whileSilent)
	}
}

func (w *watch) say(from, to time.Time, isLine bool) {
	// Without the clock that stands still while the Mac sleeps.
	from, to = from.Round(0), to.Round(0)
	asleep, still := w.stood(from, to)
	load, memory := w.worst(from, to)
	whole := to.Sub(from)
	why := "way"
	switch {
	case enough*asleep >= whole:
		why = "asleep"
	case memory >= critical, enough*still >= whole && memory >= warning:
		why = "memory"
	case enough*still >= whole:
		why = "busy"
	case isLine:
		why = "line"
	}
	w.tell(pause{From: from.UTC().Truncate(time.Second), To: to.UTC().Truncate(time.Second), Why: why, Load: load})
}

// pulse remembers when nothing on this Mac has moved, and how it felt.
type pulse struct {
	sync.Mutex
	felt  []felt
	up    time.Duration
	still []stood
}

type felt struct {
	at     time.Time
	load   int
	memory pressure
}

type stood struct {
	from, to time.Time
	isAsleep bool
}

// beat takes how this Mac is now, and how long it was not asleep. It tells when nobody was served for too long.
func (p *pulse) beat(now felt, up time.Duration) (stood, bool) {
	p.Lock()
	defer p.Unlock()
	awake := up - p.up
	p.up = up
	p.felt = append(p.felt, now)
	if len(p.felt) == 1 {
		return stood{}, false
	}
	last := stood{from: p.felt[len(p.felt)-2].at, to: now.at}
	passed := last.to.Sub(last.from)
	for now.at.Sub(p.felt[0].at) > remembered {
		p.felt = p.felt[1:]
	}
	for len(p.still) > 0 && now.at.Sub(p.still[0].to) > remembered {
		p.still = p.still[1:]
	}
	if max(passed, awake) < standstill {
		return stood{}, false
	}
	last.isAsleep = passed-awake > passed/2
	p.still = append(p.still, last)
	return last, passed >= tooLong
}

// worst is how busy this Mac was and how short of memory, at the worst moment of a time.
func (p *pulse) worst(from, to time.Time) (load int, memory pressure) {
	p.Lock()
	defer p.Unlock()
	for _, one := range p.felt {
		if !one.at.Before(from) && !one.at.After(to) {
			load, memory = max(load, one.load), max(memory, one.memory)
		}
	}
	return load, memory
}

// stood tells how much of a time the Mac was asleep, and how much of it it stood still.
func (p *pulse) stood(from, to time.Time) (asleep, still time.Duration) {
	p.Lock()
	defer p.Unlock()
	for _, one := range p.still {
		begin, end := one.from, one.to
		if begin.Before(from) {
			begin = from
		}
		if end.After(to) {
			end = to
		}
		if !end.After(begin) {
			continue
		}
		if one.isAsleep {
			asleep += end.Sub(begin)
		} else {
			still += end.Sub(begin)
		}
	}
	return asleep, still
}

// askAt opens the page anew, with a connection of its own, and waits as long as an iPhone does.
func askAt(address string) func(context.Context) error {
	browser := &http.Client{Timeout: time.Minute, Transport: &http.Transport{DisableKeepAlives: true}}
	return func(ctx context.Context) error {
		request, err := http.NewRequestWithContext(ctx, "GET", address+"/api/hello", nil)
		if err != nil {
			return err
		}
		answer, err := browser.Do(request)
		if err != nil {
			return err
		}
		answer.Body.Close()
		if answer.StatusCode != http.StatusOK {
			return refusal(answer.Status)
		}
		return nil
	}
}

// refusal is an answer, but not the one that a page needs.
type refusal string

func (r refusal) Error() string { return string(r) }

// reachesOthers tries the people of Tailscale themselves, and no relay of theirs: then nobody new hears of this Mac.
func reachesOthers(ctx context.Context) bool {
	dialer := net.Dialer{Timeout: 5 * time.Second}
	line, err := dialer.DialContext(ctx, "tcp4", "controlplane.tailscale.com:443")
	if err != nil {
		return false
	}
	line.Close()
	return true
}
