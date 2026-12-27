package main

import (
	"bufio"
	"context"
	"encoding/json"
	"net"
	"os"
	"strconv"

	"gorynych-tunnel/near"
)

// atHome keeps the door in the network at home (near/door.go). It is a program of its own beside the one with the address on the internet: each of them can be
// there without the other, and this one needs no Tailscale.
//
//	gorynych-tunnel near <folder with its keys> <socket of the service> <its socket for the steps> <name of this Mac in the network> <port>
//
// "here" on its input means that the network of this moment is a home as well. It ends when its input is closed.
func atHome(folder, app, steps, name, port string) error {
	number, err := strconv.Atoi(port)
	if err != nil {
		return err
	}
	through := func(socket string) func() (net.Conn, error) {
		return func() (net.Conn, error) { return net.Dial("unix", socket) }
	}
	guests := newGuests(through(app))
	toTheSteps := func(line net.Conn) { guests.lead(line, through(steps)) }
	door, err := near.New(folder, name, number, guests.handOver, toTheSteps, sayNear())
	if err != nil {
		return err
	}
	ctx, end := context.WithCancel(context.Background())
	defer end()
	here := make(chan struct{}, 1)
	go door.Keep(ctx, here)
	for orders := bufio.NewScanner(os.Stdin); orders.Scan(); {
		if orders.Text() == "here" {
			here <- struct{}{}
		}
	}
	guests.sayGoodbye()
	return nil
}

// sayNear says how the door is, once for every change.
func sayNear() func(near.State) {
	var last near.State
	return func(now near.State) {
		if now != last {
			last = now
			json.NewEncoder(os.Stdout).Encode(now)
		}
	}
}
