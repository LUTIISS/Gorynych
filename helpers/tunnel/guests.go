package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"errors"
	"io"
	"net"
	"net/netip"
	"os"
	"sync"
	"sync/atomic"
	"time"

	"tailscale.com/ipn"
)

const (
	mostGuests   = 400
	mostFromOne  = 40
	piecesOfData = 32 * 1024
	// One customer of a provider may have 65536 networks as large as that of a home. Together they get as much as a few homes.
	mostFromAStreet = 4 * mostFromOne
	// An iPhone waits a minute for a page to begin. Whoever has said nothing for longer is not a browser.
	timeToBegin = 75 * time.Second
	// On a Mac that is short of memory everything stands still for a while, the service as well.
	timeToKnock = 30 * time.Second
	// A page that asks whether anybody is here waits for 15 seconds (web/src/state/session.ts), and the way takes its part of them.
	timeToServe = 8 * time.Second
	timeToLeave = 300 * time.Millisecond
	// What it hears when the service has not said a word by then: this Mac is awake, and the way to it is good.
	busy = "HTTP/1.1 503 Service Unavailable\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nConnection: close\r\n" +
		"Content-Length: 15\r\n\r\n{\"code\":\"busy\"}"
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
	// Stands in every question that we ask at our own address (watch.go). Whoever brings it is no guest.
	ours string
	// How many of those have come in here, and whether somebody else has answered the last one.
	asked       atomic.Int64
	isElsewhere atomic.Bool
	// When somebody has last come by way of the internet, counted from the start of the program.
	came atomic.Int64
}

type guest struct {
	// The house and the street, as `placeOf` tells them.
	from, street string
	// Has come through the network of Tailscale, and not by way of the internet.
	isDirect bool
	line     net.Conn
	// When something last went through, counted from the start of the program.
	heard atomic.Int64
}

var born = time.Now()

func (g *guest) isHeard() {
	g.heard.Store(int64(time.Since(born)))
}

func newGuests(open func() (net.Conn, error)) *guests {
	return &guests{inside: map[*guest]bool{}, open: open, reached: make(chan struct{}, 1), ours: rand.Text()}
}

func (g *guests) comeIn(line net.Conn) *guest {
	_, isPublic := unsealed(line).(*ipn.FunnelConn)
	one := &guest{isDirect: !isPublic, line: line}
	one.from, one.street = placeOf(line)
	one.isHeard()
	g.Lock()
	defer g.Unlock()
	var fromThere, fromStreet int
	var silent, silentFromThere, silentFromStreet *guest
	for other := range g.inside {
		silent = moreSilent(silent, other)
		if other.from == one.from {
			fromThere++
			silentFromThere = moreSilent(silentFromThere, other)
		}
		if one.street != "" && other.street == one.street {
			fromStreet++
			silentFromStreet = moreSilent(silentFromStreet, other)
		}
	}
	switch {
	case fromThere >= mostFromOne:
		g.sendAway(silentFromThere)
	case fromStreet >= mostFromAStreet:
		g.sendAway(silentFromStreet)
	case len(g.inside) >= mostGuests:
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

// hasDirect says whether somebody is inside who does not need the address of the internet.
func (g *guests) hasDirect() bool {
	g.Lock()
	defer g.Unlock()
	for one := range g.inside {
		if one.isDirect {
			return true
		}
	}
	return false
}

// lastCame is when somebody has got through by way of the internet, other than ourselves.
func (g *guests) lastCame() time.Time {
	return born.Add(time.Duration(g.came.Load()))
}

// atOurDoor asks, and looks whether the question has come in here. Whoever gets into the account at Tailscale can give our name to a
// machine of their own. A phone would show its cookie and its face there, and an answer alone would look as if all were well.
func (g *guests) atOurDoor(ask func(context.Context) error) func(context.Context) error {
	return func(ctx context.Context) error {
		before := g.asked.Load()
		err := ask(ctx)
		isAnswered := err == nil || errors.Is(err, errBusy)
		g.isElsewhere.Store(isAnswered && g.asked.Load() == before)
		if g.isElsewhere.Load() {
			return refusal("somebody else answers at this address")
		}
		return err
	}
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

// handOver leads a guest to the service.
func (g *guests) handOver(line net.Conn) { g.lead(line, g.open) }

// lead takes a guest through a door of this Mac.
func (g *guests) lead(line net.Conn, open func() (net.Conn, error)) {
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
	first = first[:read]
	if bytes.Contains(first, []byte(g.ours)) {
		g.asked.Add(1)
		g.goOut(one)
	} else if !one.isDirect {
		g.came.Store(int64(time.Since(born)))
	}
	select {
	case g.reached <- struct{}{}:
	default:
	}
	// The question whether anybody is here is answered in any case.
	isHello := bytes.HasPrefix(first, []byte("GET /api/hello "))
	patience := timeToKnock
	if isHello {
		patience = timeToServe
	}
	began := time.Now()
	inside, err := knock(open, patience)
	if err != nil {
		if isHello {
			io.WriteString(line, busy)
		}
		return
	}
	defer inside.Close()
	if _, err := inside.Write(first); err != nil {
		return
	}
	if isHello && !firstWords(line, inside, began.Add(patience)) {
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

func knock(open func() (net.Conn, error), patience time.Duration) (net.Conn, error) {
	for began := time.Now(); ; time.Sleep(200 * time.Millisecond) {
		inside, err := open()
		if err == nil || time.Since(began) > patience {
			return inside, err
		}
	}
}

// firstWords hands over what the service says first. When it says nothing until then, we do it, and that is the end.
func firstWords(line, inside net.Conn, until time.Time) bool {
	words := make([]byte, piecesOfData)
	inside.SetReadDeadline(until)
	read, err := inside.Read(words)
	if errors.Is(err, os.ErrDeadlineExceeded) {
		io.WriteString(line, busy)
		return false
	}
	inside.SetReadDeadline(time.Time{})
	if err != nil {
		return false
	}
	_, err = line.Write(words[:read])
	return err == nil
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

// placeOf is where a guest has really come from, and not the relay on the way. A device of the person's own network has come without
// one, and has no street: all of them are in the same.
func placeOf(line net.Conn) (house, street string) {
	line = unsealed(line)
	if funnel, ok := line.(*ipn.FunnelConn); ok {
		return houseOf(funnel.Src.Addr()), streetOf(funnel.Src.Addr())
	}
	if there, ok := line.RemoteAddr().(*net.TCPAddr); ok {
		return there.AddrPort().Addr().Unmap().String(), ""
	}
	return "", ""
}

// streetOf is the larger network of IPv6 in which a house stands. A provider gives it to one customer, or to some hundreds of homes.
func streetOf(from netip.Addr) string {
	if network, err := from.Unmap().Prefix(48); from.Unmap().Is6() && err == nil {
		return network.String()
	}
	return ""
}

// houseOf counts a whole network of IPv6 as one: that is what everybody gets at home, with more addresses than anybody can count.
func houseOf(from netip.Addr) string {
	from = from.Unmap()
	if network, err := from.Prefix(64); from.Is6() && err == nil {
		return network.String()
	}
	return from.String()
}

func unsealed(line net.Conn) net.Conn {
	if sealed, ok := line.(*tls.Conn); ok {
		return sealed.NetConn()
	}
	return line
}
