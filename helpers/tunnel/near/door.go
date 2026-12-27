package near

import (
	"bufio"
	"context"
	"crypto/tls"
	"errors"
	"net"
	"net/netip"
	"strconv"
	"time"
)

const (
	// So soon the door is where this Mac is, when it has been carried somewhere else.
	often = 3 * time.Second
	// A browser says something at once. Whoever says nothing for so long only holds a place.
	timeToSpeak = 10 * time.Second
	// The first byte of every line that is to be sealed (RFC 8446, 5.1). No word of HTTP begins with it.
	sealed = 0x16
)

// State is how the door is, for the service.
type State struct {
	// "open"; "elsewhere": there is a network, and the person has not said yet that it is a home; "offline"; "broken".
	Near    string `json:"near"`
	Address string `json:"address,omitempty"`
	Problem string `json:"problem,omitempty"`
}

// Door stands open in the networks at home. One port is for everybody: whoever speaks sealed comes to the app, and whoever does not is only shown how to
// believe this Mac.
type Door struct {
	Trust *Trust
	Port  int
	homes *homes
	// Where both of them are led.
	App, Steps func(net.Conn)
	Say        func(State)

	look  func() ([]Network, error)
	now   func() time.Time
	often time.Duration
}

func New(folder, name string, port int, app, steps func(net.Conn), say func(State)) (*Door, error) {
	trust, err := Read(folder, name, time.Now())
	if err != nil {
		return nil, err
	}
	return &Door{Trust: trust, Port: port, homes: readHomes(folder), App: app, Steps: steps, Say: say, look: Networks, now: time.Now, often: often}, nil
}

// Keep looks where this Mac is and opens and closes. Whatever comes over `here` means: this is a home as well.
func (d *Door) Keep(ctx context.Context, here <-chan struct{}) {
	open := map[netip.Addr]net.Listener{}
	defer func() {
		for _, one := range open {
			one.Close()
		}
	}()
	config := d.Trust.Config(d.now)
	clock := time.NewTicker(d.often)
	defer clock.Stop()
	for isWanted := false; ; {
		around, err := d.look()
		if err == nil && isWanted {
			err = d.homes.add(around)
			isWanted = err != nil || len(around) == 0
		}
		d.Say(d.stand(open, around, err, config))
		select {
		case <-ctx.Done():
			return
		case <-here:
			isWanted = true
		case <-clock.C:
		}
	}
}

// stand opens where the door is to be open, closes everything else, and says how it is.
func (d *Door) stand(open map[netip.Addr]net.Listener, around []Network, err error, config *tls.Config) State {
	at := map[netip.Addr]Network{}
	for _, one := range around {
		if d.homes.has(one) {
			at[one.Here] = one
		}
	}
	for here, one := range open {
		if _, isStill := at[here]; !isStill {
			one.Close()
			delete(open, here)
		}
	}
	for here, network := range at {
		if open[here] != nil {
			continue
		}
		// Only at the address in this network: a VPN and every other card of this Mac have none of it.
		door, problem := net.Listen("tcp4", netip.AddrPortFrom(here, uint16(d.Port)).String())
		if problem != nil {
			err = problem
			continue
		}
		open[here] = door
		go d.takeFrom(door, network.Within, config)
	}
	switch {
	case len(open) > 0:
		return State{Near: "open", Address: "https://" + net.JoinHostPort(d.Trust.Name, strconv.Itoa(d.Port))}
	case err != nil:
		return State{Near: "broken", Problem: err.Error()}
	case len(around) > 0:
		return State{Near: "elsewhere"}
	}
	return State{Near: "offline"}
}

func (d *Door) takeFrom(door net.Listener, within netip.Prefix, config *tls.Config) {
	for {
		line, err := door.Accept()
		if errors.Is(err, net.ErrClosed) {
			return
		}
		if err != nil {
			time.Sleep(200 * time.Millisecond)
			continue
		}
		there, isTCP := line.RemoteAddr().(*net.TCPAddr)
		// A router may send somebody here from the internet, if it was told to. That is not the way in.
		if !isTCP || !within.Contains(there.AddrPort().Addr().Unmap()) {
			line.Close()
			continue
		}
		go d.meet(line, config)
	}
}

// meet hears how somebody begins, and leads them to where that belongs.
func (d *Door) meet(line net.Conn, config *tls.Config) {
	line.SetReadDeadline(time.Now().Add(timeToSpeak))
	begun := &begun{Conn: line, words: bufio.NewReader(line)}
	first, err := begun.words.Peek(1)
	if err != nil {
		line.Close()
		return
	}
	line.SetReadDeadline(time.Time{})
	if first[0] == sealed {
		d.App(tls.Server(begun, config))
		return
	}
	d.Steps(begun)
}

// begun is a line whose first word was heard already.
type begun struct {
	net.Conn
	words *bufio.Reader
}

func (b *begun) Read(into []byte) (int, error) { return b.words.Read(into) }
