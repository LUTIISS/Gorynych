package main

import (
	"crypto/tls"
	"io"
	"net"
	"sync"
	"sync/atomic"
	"time"

	"tailscale.com/ipn"
)

const (
	mostGuests   = 400
	mostFromOne  = 40
	piecesOfData = 32 * 1024
	// An iPhone waits a minute for a page to begin. Whoever has said nothing for longer is not a browser.
	timeToBegin = 75 * time.Second
	// On a Mac that is short of memory everything stands still for a while, the service as well.
	timeToKnock = 30 * time.Second
	timeToLeave = 300 * time.Millisecond
)

// guests are all who are inside. Nobody is turned away at the door: when the first request of a page on the Home Screen is
// cut off, iOS shows "This connection is not secure" and stays there. If the house is full, whoever has been silent for the
// longest time goes instead, so a single stranger can neither take every place nor shut the person out.
type guests struct {
	sync.Mutex
	inside map[*guest]bool
	// Opens the door to the service.
	open func() (net.Conn, error)
	// Somebody has come through: the address works.
	reached chan struct{}
}

type guest struct {
	from string
	line net.Conn
	// When something last went through, counted from the start of the program.
	heard atomic.Int64
}

var born = time.Now()

func (g *guest) isHeard() {
	g.heard.Store(int64(time.Since(born)))
}

func newGuests(open func() (net.Conn, error)) *guests {
	return &guests{inside: map[*guest]bool{}, open: open, reached: make(chan struct{}, 1)}
}

func (g *guests) comeIn(line net.Conn) *guest {
	one := &guest{from: addressOf(line), line: line}
	one.isHeard()
	g.Lock()
	defer g.Unlock()
	var fromThere int
	var silent, silentFromThere *guest
	for other := range g.inside {
		silent = moreSilent(silent, other)
		if other.from == one.from {
			fromThere++
			silentFromThere = moreSilent(silentFromThere, other)
		}
	}
	if fromThere >= mostFromOne {
		g.sendAway(silentFromThere)
	} else if len(g.inside) >= mostGuests {
		g.sendAway(silent)
	}
	g.inside[one] = true
	return one
}

func moreSilent(one, other *guest) *guest {
	if one == nil || other.heard.Load() < one.heard.Load() {
		return other
	}
	return one
}

// sendAway is to be called with the lock. Closing says goodbye first, and that can take a while.
func (g *guests) sendAway(one *guest) {
	delete(g.inside, one)
	go one.line.Close()
}

func (g *guests) areThere() bool {
	g.Lock()
	defer g.Unlock()
	return len(g.inside) > 0
}

func (g *guests) goOut(one *guest) {
	g.Lock()
	defer g.Unlock()
	delete(g.inside, one)
}

// sayGoodbye closes every line properly before the program ends. So a page hears of it at once and asks until the next of us is
// there, instead of waiting for a word from this one.
func (g *guests) sayGoodbye() {
	if !g.areThere() {
		return
	}
	g.Lock()
	for one := range g.inside {
		g.sendAway(one)
	}
	g.Unlock()
	time.Sleep(timeToLeave)
}

func (g *guests) handOver(line net.Conn) {
	defer line.Close()
	one := g.comeIn(line)
	defer g.goOut(one)
	// The first words are also the end of the greeting that seals the line.
	line.SetDeadline(time.Now().Add(timeToBegin))
	first := make([]byte, piecesOfData)
	read, err := line.Read(first)
	if err != nil {
		return
	}
	line.SetDeadline(time.Time{})
	select {
	case g.reached <- struct{}{}:
	default:
	}
	inside, err := g.knock()
	if err != nil {
		return
	}
	defer inside.Close()
	if _, err := inside.Write(first[:read]); err != nil {
		return
	}
	done := make(chan struct{}, 2)
	pass := func(to, from net.Conn) {
		io.Copy(&noted{to, one}, from)
		done <- struct{}{}
	}
	go pass(inside, line)
	go pass(line, inside)
	<-done
}

func (g *guests) knock() (net.Conn, error) {
	for began := time.Now(); ; time.Sleep(200 * time.Millisecond) {
		inside, err := g.open()
		if err == nil || time.Since(began) > timeToKnock {
			return inside, err
		}
	}
}

// noted remembers that this guest has not been silent.
type noted struct {
	io.Writer
	guest *guest
}

func (n *noted) Write(data []byte) (int, error) {
	n.guest.isHeard()
	return n.Writer.Write(data)
}

// addressOf is who has really come, and not the relay on the way. A device of the same network has come without one.
func addressOf(line net.Conn) string {
	line = unsealed(line)
	if funnel, ok := line.(*ipn.FunnelConn); ok {
		return funnel.Src.Addr().String()
	}
	if there, ok := line.RemoteAddr().(*net.TCPAddr); ok {
		return there.AddrPort().Addr().Unmap().String()
	}
	return ""
}

func unsealed(line net.Conn) net.Conn {
	if sealed, ok := line.(*tls.Conn); ok {
		return sealed.NetConn()
	}
	return line
}
