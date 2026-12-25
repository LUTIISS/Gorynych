package main

import (
	"errors"
	"net"
	"net/netip"
	"syscall"
	_ "unsafe" // for go:linkname

	_ "tailscale.com/ipn/ipnlocal"
)

// The library asks the system for a port at which the nodes of its network talk to each other, and everybody in the house could knock
// there. It does not need one: what comes for it never leaves its own network stack, and without a port it goes on as well
// ("harmless", says peerAPIServer.listen; on Linux it shuts that port in itself). There is no option for that, only this hook.
//
//go:linkname initListenConfig tailscale.com/ipn/ipnlocal.initListenConfig
var initListenConfig func(*net.ListenConfig, netip.Addr, int) error

// openNoPorts leaves only what this program opens itself, and that is for this Mac alone (relays.go). A socket for UDP stays, as every
// browser has one: through it a phone is reached without a relay, and it does not answer strangers.
func openNoPorts() {
	initListenConfig = func(config *net.ListenConfig, _ netip.Addr, _ int) error {
		config.Control = func(string, string, syscall.RawConn) error { return errors.New("no port for anybody") }
		return nil
	}
}
