// The way in from outside, for a phone. It is a node of its own in the network of Tailscale and takes what comes to its
// public address (Funnel), and from the devices of the same person in that network. All of it lives inside this program: no
// network interface, no root, nothing to install on the phone, and the VPN of this Mac stays as it is. TLS ends here, so
// the relay on the way sees only sealed bytes.
//
//	gorynych-tunnel <folder with its keys> <socket of the service> <its socket for sites> <name for a new address>
//
// What happens is said in lines of JSON. The program ends when its input is closed: nobody needs it any more. The word
// "forget" on its input takes the node out of the network first, and "try" goes through both doors and tells what came of it.
// "sites" opens a second port for a site that runs on this Mac, and "no sites" closes it (sites.go).
//
// With "near" as its first word it does something else: it keeps a door in the network at home (home.go).
package main

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"tailscale.com/client/local"
	"tailscale.com/envknob"
	"tailscale.com/ipn"
	"tailscale.com/ipn/ipnstate"
	"tailscale.com/net/netns"
	"tailscale.com/tailcfg"
	"tailscale.com/tsnet"
)

type said struct {
	// "starting", "sign_in", "approve", "allow", "opening", "open", "broken"
	Step    string `json:"step"`
	URL     string `json:"url,omitempty"`
	Address string `json:"address,omitempty"`
	// When the sign-in ends. Empty when it does not.
	Until string `json:"until,omitempty"`
	// Why the address does not answer yet: "certificate", "relay", "name", "silence" or "refused".
	Why     string `json:"why,omitempty"`
	Problem string `json:"problem,omitempty"`
}

var (
	saying sync.Mutex
	last   said
)

func say(what said) {
	saying.Lock()
	defer saying.Unlock()
	if what != last {
		last = what
		json.NewEncoder(os.Stdout).Encode(what)
	}
}

// sayPause is said apart from the steps: nobody could come in for a while, and now it is possible again.
func sayPause(one pause) {
	saying.Lock()
	defer saying.Unlock()
	json.NewEncoder(os.Stdout).Encode(map[string]pause{"pause": one})
}

func main() {
	if len(os.Args) == 7 && os.Args[1] == "near" {
		if err := atHome(os.Args[2], os.Args[3], os.Args[4], os.Args[5], os.Args[6]); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) != 5 {
		log.Fatal("usage: gorynych-tunnel <folder> <socket> <socket for sites> <name>")
	}
	// Tailscale would send its log home. Nothing here is their business.
	envknob.SetNoLogsNoSupport()
	log.SetOutput(io.Discard)
	// It would also go around the VPN of this Mac, straight to the network card. Follow the ways of the system.
	netns.SetEnabled(false)
	openNoPorts()
	relays, err := openRelays()
	if err != nil {
		say(said{Step: "broken", Problem: err.Error()})
		os.Exit(1)
	}

	nothing := func(string, ...any) {}
	node := &tsnet.Server{Dir: os.Args[1], Hostname: os.Args[4], Logf: nothing, UserLogf: nothing}
	client, err := node.LocalClient()
	if err != nil {
		say(said{Step: "broken", Problem: err.Error()})
		os.Exit(1)
	}
	guests := newGuests(func() (net.Conn, error) { return net.Dial("unix", os.Args[2]) })
	entrances := readEntrances(filepath.Join(os.Args[1], "entrances.json"))
	sealed := &tls.Config{GetCertificate: (&seal{tell: sayCertificate}).around(client.GetCertificate)}
	shown := &sites{
		open: func() (net.Listener, error) {
			sealed := oneLineForAll(&tls.Config{GetCertificate: client.GetCertificate})
			return node.ListenFunnel("tcp", portOfSites, tsnet.FunnelTLSConfig(sealed))
		},
		lead: func(line net.Conn) {
			guests.lead(line, func() (net.Conn, error) { return net.Dial("unix", os.Args[3]) })
		},
	}
	go listenToTheService(node, client, guests, shown, func() { sayTrial(tryBothDoors(node, client, guests.ours)) })
	// For the entrances of Tailscale this node can be gone while everything looks well from here (tailscale/tailscale#21114), and then
	// only joining the network anew helps. So the program ends as it does with the app, and the service starts another. The address
	// is not closed first: the names of the world would forget it for minutes.
	anew := func() {
		// The service has words for this one, in the language of the person (apps/server/src/outside.rs).
		say(said{Step: "broken", Problem: "silence"})
		time.AfterFunc(10*time.Second, func() { os.Exit(1) })
		guests.sayGoodbye()
		node.Close()
		os.Exit(1)
	}
	say(said{Step: "starting"})
	for wait := 2 * time.Second; ; wait = min(2*wait, time.Minute) {
		began := time.Now()
		if err := serve(node, client, sealed, guests, entrances, relays.cut, anew); err != nil {
			say(said{Step: "broken", Problem: err.Error()})
		}
		if time.Since(began) > 10*time.Minute {
			wait = 2 * time.Second
		}
		time.Sleep(wait)
	}
}

func listenToTheService(node *tsnet.Server, client *local.Client, guests *guests, shown *sites, try func()) {
	lines, forget := bufio.NewScanner(os.Stdin), false
	for !forget && lines.Scan() {
		switch lines.Text() {
		case "forget":
			forget = true
		case "try":
			go try()
		case "sites":
			// It may take a while, and "forget" does not wait for it.
			go func() { saySites(true, shown.turn(true)) }()
		case "no sites":
			go func() { saySites(false, shown.turn(false)) }()
		}
	}
	guests.sayGoodbye()
	if forget {
		soon, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		client.Logout(soon)
		cancel()
	}
	node.Close()
	os.Exit(0)
}

// serve opens the public address and hands over what comes, until something breaks. `cut` and `anew` are what may help when the
// address falls silent (watch.go).
func serve(node *tsnet.Server, client *local.Client, sealed *tls.Config, guests *guests, entrances *entrances, cut, anew func()) error {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	name, err := getReady(ctx, client)
	if err != nil {
		return err
	}
	outside, err := openBothWays(node, tsnet.FunnelTLSConfig(sealed))
	if err != nil {
		return err
	}
	defer outside.Close()
	address := "https://" + name
	say(said{Step: "opening", Address: address})
	go entrances.greet(ctx, func(ctx context.Context, there netip.Addr) { client.Ping(ctx, there, tailcfg.PingTSMP) })
	// Whoever came before it was opened says nothing about it.
	select {
	case <-guests.reached:
	default:
	}
	go func() {
		ask := guests.atOurDoor(askAt(address, guests.ours, nil))
		isAnswered := sayWhenOpen(ctx, client, name, address, ask, guests.reached)
		watch := &watch{
			ask: ask, others: reachesOthers, visited: guests.areThere, came: guests.lastCame, state: howItIs, tell: sayPause,
			// Whoever has taken the name comes to us from inside of the network, and must not keep us from beginning anew under our own.
			cut: cut, anew: anew, isFree: func() bool { return guests.isElsewhere.Load() || !guests.hasDirect() }, isTrusted: isAnswered,
		}
		watch.run(ctx)
	}()
	go func() {
		// The key of the node lives for half a year. Then the person has to sign in again, or has taken the end away before.
		for ctx.Err() == nil {
			time.Sleep(20 * time.Second)
			status, err := client.StatusWithoutPeers(ctx)
			if err != nil {
				continue
			}
			if status.BackendState == "NeedsLogin" {
				outside.Close()
			}
			sayUntil(endOf(status))
		}
	}()
	for {
		line, err := outside.Accept()
		if err != nil {
			return err
		}
		go entrances.note(line)
		go guests.handOver(line)
	}
}

// openBothWays takes whoever comes to the address. A phone without the app of Tailscale comes by way of the relays. One that
// has the app, signed in to the same account, is told another address for the same name and comes straight to this node.
// With the public way alone (tsnet.FunnelOnly) it is refused, whatever the person tries. Both have to show a face.
func openBothWays(node *tsnet.Server, options ...tsnet.FunnelOption) (net.Listener, error) {
	return node.ListenFunnel("tcp", ":443", options...)
}

// getReady waits until the node is in the network and may be reached from outside. It gives the public name.
func getReady(ctx context.Context, client *local.Client) (string, error) {
	for ; ; time.Sleep(time.Second) {
		status, err := client.StatusWithoutPeers(ctx)
		if err != nil {
			return "", err
		}
		switch status.BackendState {
		case "NeedsLogin":
			if status.AuthURL == "" {
				client.StartLoginInteractive(ctx)
			} else {
				say(said{Step: "sign_in", URL: status.AuthURL})
			}
		case "NeedsMachineAuth":
			say(said{Step: "approve", URL: "https://login.tailscale.com/admin/machines"})
		case "Running":
			if ready, err := mayBeReached(ctx, client, status); err != nil {
				return "", err
			} else if ready {
				return status.CertDomains[0], nil
			}
		}
	}
}

func mayBeReached(ctx context.Context, client *local.Client, status *ipnstate.Status) (bool, error) {
	if ipn.CheckFunnelAccess(443, status.Self) == nil && len(status.CertDomains) > 0 {
		return true, nil
	}
	saying.Lock()
	asked := last.Step == "allow"
	saying.Unlock()
	if asked {
		return false, nil
	}
	feature, err := client.QueryFeature(ctx, "funnel")
	switch {
	case err != nil:
		return false, err
	case feature.URL != "":
		say(said{Step: "allow", URL: feature.URL})
	case !feature.Complete:
		return false, errors.New(feature.Text)
	}
	return false, nil
}

// sayWhenOpen asks the way a phone does, through the names and the relay of the outside world. The first certificate
// takes a minute, and until the name is known everywhere it can take ten. This Mac may be the last to know: a VPN has a
// memory of its own for names that were not there. So whoever comes in from outside is as good a sign as our own answer,
// and until then the reason is told. It gives whether the address has answered us.
func sayWhenOpen(
	ctx context.Context, client *local.Client, name, address string, ask func(context.Context) error, reached <-chan struct{},
) bool {
	for wait := 3 * time.Second; ctx.Err() == nil; wait = min(wait+time.Second, 15*time.Second) {
		why, err := look(ctx, client, name, ask)
		if err == nil {
			sayOpen(ctx, client, address)
			return true
		}
		say(said{Step: "opening", Address: address, Why: why, Problem: err.Error()})
		select {
		case <-reached:
			sayOpen(ctx, client, address)
			return false
		case <-ctx.Done():
		case <-time.After(wait):
		}
	}
	return false
}

func sayOpen(ctx context.Context, client *local.Client, address string) {
	open := said{Step: "open", Address: address}
	if status, err := client.StatusWithoutPeers(ctx); err == nil {
		open.Until = endOf(status)
	}
	say(open)
}

// sayUntil says once more that the address is open, when the end of the sign-in has changed.
func sayUntil(end string) {
	saying.Lock()
	defer saying.Unlock()
	if last.Step == "open" && last.Until != end {
		last.Until = end
		json.NewEncoder(os.Stdout).Encode(last)
	}
}

func endOf(status *ipnstate.Status) string {
	if status.Self == nil || status.Self.KeyExpiry == nil {
		return ""
	}
	return status.Self.KeyExpiry.UTC().Format(time.RFC3339)
}

// look gives the reason in one word, and in the words of the program.
func look(ctx context.Context, client *local.Client, name string, ask func(context.Context) error) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	// Kept once it is there. Without it nobody gets through, and everybody who tries waits for it here.
	if _, _, err := client.CertPair(ctx, name); err != nil {
		return "certificate", err
	}
	// The world outside comes through a relay, and only this Mac knows whether it has one.
	if status, err := client.StatusWithoutPeers(ctx); err == nil {
		for _, trouble := range status.Health {
			if strings.Contains(trouble, "relay server") {
				return "relay", errors.New(trouble)
			}
		}
	}
	err := ask(ctx)
	var unknown *net.DNSError
	var refusal refusal
	switch {
	case err == nil, errors.Is(err, errBusy):
		return "", nil
	case errors.As(err, &unknown):
		return "name", err
	case errors.As(err, &refusal):
		return "refused", err
	}
	return "silence", err
}
