package main

import (
	"context"
	"crypto/tls"
	"net"
	"strings"
	"testing"
	"time"

	"tailscale.com/tsnet"
)

func TestASiteHasADoorOnlyWhileSomebodyWantsToSeeIt(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	network := newNetwork(t)
	mac, phone, entrance := network.join(ctx, "mac"), network.join(ctx, "phone"), network.entrance(ctx)
	const name = "mac.example.ts.net"
	guests := letIn(t, mac, name)
	certificate := certificateFor(t, name)
	shown := &sites{
		open: func() (net.Listener, error) {
			return mac.ListenFunnel("tcp", portOfSites, tsnet.FunnelTLSConfig(oneLineForAll(certificate)))
		},
		lead: func(line net.Conn) {
			guests.lead(line, func() (net.Conn, error) {
				inside, site := net.Pipe()
				go func() {
					site.Read(make([]byte, 16))
					site.Write([]byte("site"))
				}()
				return inside, nil
			})
		},
	}
	// What is heard at a port, by both ways, and in how many lines a browser would ask there.
	hear := func(port string) (words []string, speech string) {
		for _, come := range []func() (net.Conn, error){
			func() (net.Conn, error) { return byInternet(ctx, entrance, mac, name+port) },
			func() (net.Conn, error) { return phone.Dial(ctx, "tcp", name+port) },
		} {
			line, err := come()
			if err != nil {
				words = append(words, "nobody")
				continue
			}
			page := tls.Client(line, &tls.Config{ServerName: name, InsecureSkipVerify: true, NextProtos: []string{"h2", "http/1.1"}})
			page.SetDeadline(time.Now().Add(5 * time.Second))
			page.Write([]byte("page"))
			heard := make([]byte, 4)
			read, _ := page.Read(heard)
			words, speech = append(words, string(heard[:read])), page.ConnectionState().NegotiatedProtocol
			page.Close()
		}
		return words, speech
	}
	is := func(port, both string) {
		t.Helper()
		if words, _ := hear(port); strings.Join(words, " ") != both {
			t.Fatal(port, words)
		}
	}

	is(portOfSites, "nobody nobody")
	for range 2 {
		if err := shown.turn(true); err != nil {
			t.Fatal(err)
		}
	}
	is(portOfSites, "site site")
	if _, speech := hear(portOfSites); speech != "h2" {
		t.Fatal("a browser would open a line for each file:", speech)
	}
	is(":443", "page page")
	for range 2 {
		if err := shown.turn(false); err != nil {
			t.Fatal(err)
		}
	}
	is(portOfSites, "nobody nobody")
	is(":443", "page page")
	if open := openToOthers(); len(open) > 0 {
		t.Fatal("a port of this Mac is open:", open)
	}
	// It opens again, also when it was lost and nobody has closed it.
	if err := shown.turn(true); err != nil {
		t.Fatal(err)
	}
	shown.now.Close()
	for isLost := false; !isLost; time.Sleep(10 * time.Millisecond) {
		shown.Lock()
		isLost = shown.now == nil
		shown.Unlock()
	}
	if err := shown.turn(true); err != nil {
		t.Fatal(err)
	}
	is(portOfSites, "site site")
}
