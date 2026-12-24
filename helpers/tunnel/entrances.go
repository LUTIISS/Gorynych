package main

import (
	"context"
	"encoding/json"
	"net"
	"net/netip"
	"os"
	"slices"
	"sync"
	"time"

	"tailscale.com/ipn"
)

const (
	mostEntrances = 8
	timeToGreet   = 30 * time.Second
)

// entrances are the computers of Tailscale through which guests have come lately. Each of them keeps a sealed session with this
// program. When the program starts anew nothing is left of it here, and an entrance finds that out only after 15 seconds
// without an answer. So all of them are greeted at the start: that begins a new session, and a phone is back at once.
type entrances struct {
	sync.Mutex
	file string
	// The last used one first.
	known []netip.Addr
}

func readEntrances(file string) *entrances {
	e := &entrances{file: file}
	if kept, err := os.ReadFile(file); err == nil {
		json.Unmarshal(kept, &e.known)
	}
	return e
}

// note is called for every guest, so it writes only when an entrance is new.
func (e *entrances) note(line net.Conn) {
	there, ok := entranceOf(line)
	if !ok {
		return
	}
	e.Lock()
	defer e.Unlock()
	place := slices.Index(e.known, there)
	if place >= 0 {
		e.known = slices.Delete(e.known, place, place+1)
	}
	e.known = slices.Insert(e.known, 0, there)
	e.known = e.known[:min(len(e.known), mostEntrances)]
	if place < 0 {
		kept, _ := json.Marshal(e.known)
		// Without the file the next start is only slower.
		os.WriteFile(e.file, kept, 0o600)
	}
}

// greet says a word to each of them. The library tries it again by itself until the time is up.
func (e *entrances) greet(ctx context.Context, say func(context.Context, netip.Addr)) {
	ctx, cancel := context.WithTimeout(ctx, timeToGreet)
	defer cancel()
	e.Lock()
	known := slices.Clone(e.known)
	e.Unlock()
	var all sync.WaitGroup
	for _, there := range known {
		all.Go(func() { say(ctx, there) })
	}
	all.Wait()
}

func entranceOf(line net.Conn) (netip.Addr, bool) {
	funnel, ok := unsealed(line).(*ipn.FunnelConn)
	if !ok {
		return netip.Addr{}, false
	}
	there, ok := funnel.Conn.RemoteAddr().(*net.TCPAddr)
	if !ok {
		return netip.Addr{}, false
	}
	return there.AddrPort().Addr().Unmap(), true
}
