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
// of the names and the relays of the outside world, and it feels whether this Mac stands still. When only the address is silent it
// also does what may help.
type watch struct {
	// Asks the address over a new connection.
	ask func(context.Context) error
	// Whether anything else on the net answers.
	others func(context.Context) bool
	// Somebody is inside.
	visited func() bool
	// When somebody else has last come in by the address.
	came func() time.Time
	// How this Mac is: how many programs want to work at once, and how much its memory is pressed.
	state func() (load int, memory pressure)
	tell  func(pause)
	// Closes the lines to the relays, so that new ones are opened.
	cut func()
	// Joins the network of Tailscale anew. That would send away whoever is inside by the other door, and `isFree` says that nobody is.
	anew   func()
	isFree func() bool
	// The address has answered this Mac. Behind some VPNs it never does, while phones come in, and then nothing has to be repaired.
	isTrusted bool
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
	// "asleep": the Mac slept. "memory" and "busy": it was on and stood still. "service": the way was good, and the service has not
	// answered. "line": nothing else on the net has answered either. "way": only the address was silent.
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
	// So long only the address has to be silent before something is done about it.
	timeToCut       = 20 * time.Second
	timeToBeginAnew = 3 * time.Minute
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
				w.say(long.from, long.to, "way")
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

// errSilent is no answer until now.
var errSilent = errors.New("silent")

// errBusy is an answer of our own door (guests.go): the way is good, and only the service is silent.
var errBusy = errors.New("the service does not answer")

// signs are what was heard while the address did not answer: whether the others on the net did, and what our own door has said.
type signs struct {
	reached, silent, busy int
}

func (s signs) why() string {
	switch {
	case s.busy > 0:
		return "service"
	case s.silent >= max(s.reached, 1):
		return "line"
	}
	return "way"
}

// look asks until there is an answer. Another question goes out every ten seconds, none is called off for it, and the first answer
// counts, as on a phone.
func (w *watch) look(ctx context.Context) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	from := time.Now()
	answers := make(chan error)
	ask := func() {
		err := w.ask(ctx)
		select {
		case answers <- err:
		case <-ctx.Done():
		}
	}
	var heard signs
	// Since when the others answer and only the address does not. After a time without a net it begins again when that is back.
	alone, isCut := from, false
	for ctx.Err() == nil {
		go ask()
		err := errSilent
		select {
		case err = <-answers:
		case <-time.After(tooLong):
		case <-ctx.Done():
			return
		}
		// The names of the outside world may be hidden from this Mac by a VPN. Then nothing can be seen from here.
		var name *net.DNSError
		if errors.As(err, &name) && name.IsNotFound {
			return
		}
		if err == nil {
			w.isTrusted = true
			if to := time.Now(); to.Sub(from) >= tooLong {
				w.say(from, to, heard.why())
			}
			return
		}
		if came := w.came(); came.After(from) {
			// Somebody else gets through and we do not, so what we see says nothing until we are answered again.
			if w.isTrusted && came.Sub(from) >= tooLong {
				w.say(from, came, heard.why())
			}
			w.isTrusted = false
			return
		}
		switch {
		case errors.Is(err, errBusy):
			heard.busy++
		case !w.others(ctx):
			heard.silent++
			alone, isCut = time.Time{}, false
		default:
			heard.reached++
			if alone.IsZero() {
				alone = time.Now()
			}
			switch long := time.Since(alone); {
			case !w.isTrusted || heard.busy > 0:
			case long >= timeToBeginAnew && w.isFree() && w.isWell():
				w.say(from, time.Now(), heard.why())
				w.anew()
				return
			case long >= timeToCut && !isCut:
				w.cut()
				isCut = true
			}
		}
		if err != errSilent {
			select {
			case <-time.After(whileSilent):
			case <-ctx.Done():
			}
		}
	}
}

// isWell says that this Mac has not run out of memory lately. Otherwise it only needs time, and not more work.
func (w *watch) isWell() bool {
	now := time.Now().Round(0)
	_, memory := w.worst(now.Add(-timeToBeginAnew), now)
	return memory < critical
}

// say tells of a pause. What this Mac itself has gone through is behind everything else: `why` counts when that was nothing.
func (w *watch) say(from, to time.Time, why string) {
	// Without the clock that stands still while the Mac sleeps.
	from, to = from.Round(0), to.Round(0)
	asleep, still := w.stood(from, to)
	load, memory := w.worst(from, to)
	whole := to.Sub(from)
	switch {
	case enough*asleep >= whole:
		why = "asleep"
	case memory >= critical, enough*still >= whole && memory >= warning:
		why = "memory"
	case enough*still >= whole:
		why = "busy"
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

// askAt opens the page anew, with a connection of its own, and waits as long as an iPhone does. `ours` tells our own door who asks.
// The way there is the usual one of this Mac, or another that is given.
func askAt(address, ours string, dial func(ctx context.Context, network, address string) (net.Conn, error)) func(context.Context) error {
	browser := &http.Client{Timeout: time.Minute, Transport: &http.Transport{DisableKeepAlives: true, DialContext: dial}}
	return func(ctx context.Context) error {
		request, err := http.NewRequestWithContext(ctx, "GET", address+"/api/hello", nil)
		if err != nil {
			return err
		}
		request.Header.Set("User-Agent", ours)
		answer, err := browser.Do(request)
		if err != nil {
			return err
		}
		answer.Body.Close()
		switch answer.StatusCode {
		case http.StatusOK:
			return nil
		case http.StatusServiceUnavailable:
			return errBusy
		}
		return refusal(answer.Status)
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
