// The way in from outside, for a phone. It is a node of its own in the network of Tailscale and takes what comes to its
// public address (Funnel). All of it lives inside this program: no network interface, no root, nothing to install on
// the phone, and the VPN of this Mac stays as it is. TLS ends here, so the relay on the way sees only sealed bytes.
//
//	fugue-tunnel <folder with its keys> <socket of the service>
//
// What happens is said in lines of JSON. The program ends when its input is closed: nobody needs it any more. The word
// "forget" on its input takes the node out of the network first.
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
	"net/http"
	"os"
	"sync"
	"time"

	"tailscale.com/client/local"
	"tailscale.com/envknob"
	"tailscale.com/ipn"
	"tailscale.com/ipn/ipnstate"
	"tailscale.com/net/netns"
	"tailscale.com/tsnet"
)

type said struct {
	// "starting", "sign_in", "approve", "allow", "opening", "open", "broken"
	Step    string `json:"step"`
	URL     string `json:"url,omitempty"`
	Address string `json:"address,omitempty"`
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

func main() {
	if len(os.Args) != 3 {
		log.Fatal("usage: fugue-tunnel <folder> <socket>")
	}
	// Tailscale would send its log home. Nothing here is their business.
	envknob.SetNoLogsNoSupport()
	log.SetOutput(io.Discard)
	// It would also go around the VPN of this Mac, straight to the network card. Follow the ways of the system.
	netns.SetEnabled(false)

	nothing := func(string, ...any) {}
	node := &tsnet.Server{Dir: os.Args[1], Hostname: "fugue", Logf: nothing, UserLogf: nothing}
	client, err := node.LocalClient()
	if err != nil {
		say(said{Step: "broken", Problem: err.Error()})
		os.Exit(1)
	}
	go listenToTheService(node, client)
	say(said{Step: "starting"})
	for wait := 2 * time.Second; ; wait = min(2*wait, time.Minute) {
		began := time.Now()
		if err := serve(node, client, os.Args[2]); err != nil {
			say(said{Step: "broken", Problem: err.Error()})
		}
		if time.Since(began) > 10*time.Minute {
			wait = 2 * time.Second
		}
		time.Sleep(wait)
	}
}

func listenToTheService(node *tsnet.Server, client *local.Client) {
	lines := bufio.NewScanner(os.Stdin)
	for lines.Scan() {
		if lines.Text() == "forget" {
			soon, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			client.Logout(soon)
			cancel()
			break
		}
	}
	node.Close()
	os.Exit(0)
}

// serve opens the public address and hands over what comes, until something breaks.
func serve(node *tsnet.Server, client *local.Client, door string) error {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	name, err := getReady(ctx, client)
	if err != nil {
		return err
	}
	outside, err := node.ListenFunnel("tcp", ":443", tsnet.FunnelOnly())
	if err != nil {
		return err
	}
	defer outside.Close()
	address := "https://" + name
	say(said{Step: "opening", Address: address})
	go sayWhenOpen(ctx, client, name, address)
	go func() {
		// The key of the node lives for half a year. Then the person has to sign in again.
		for ctx.Err() == nil {
			time.Sleep(20 * time.Second)
			if status, err := client.StatusWithoutPeers(ctx); err == nil && status.BackendState == "NeedsLogin" {
				outside.Close()
			}
		}
	}()
	guests := newGuests()
	for {
		conn, err := outside.Accept()
		if err != nil {
			return err
		}
		go guests.handOver(conn, door)
	}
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
// takes a minute, and until the name is known everywhere it can take ten.
func sayWhenOpen(ctx context.Context, client *local.Client, name, address string) {
	client.CertPair(ctx, name)
	browser := &http.Client{Timeout: 20 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
	for ctx.Err() == nil {
		request, _ := http.NewRequestWithContext(ctx, "GET", address+"/api/hello", nil)
		if answer, err := browser.Do(request); err == nil {
			answer.Body.Close()
			if answer.StatusCode == http.StatusOK {
				say(said{Step: "open", Address: address})
				return
			}
		}
		time.Sleep(3 * time.Second)
	}
}

// guests counts who is inside, so that a single stranger cannot take every place and shut the person out.
type guests struct {
	sync.Mutex
	all  int
	from map[string]int
}

const (
	mostGuests   = 400
	mostFromOne  = 40
	timeToBegin  = 20 * time.Second
	piecesOfData = 32 * 1024
)

func newGuests() *guests { return &guests{from: map[string]int{}} }

func (g *guests) comeIn(from string) bool {
	g.Lock()
	defer g.Unlock()
	if g.all >= mostGuests || g.from[from] >= mostFromOne {
		return false
	}
	g.all++
	g.from[from]++
	return true
}

func (g *guests) goOut(from string) {
	g.Lock()
	defer g.Unlock()
	g.all--
	if g.from[from]--; g.from[from] <= 0 {
		delete(g.from, from)
	}
}

func (g *guests) handOver(outside net.Conn, door string) {
	defer outside.Close()
	from := addressOf(outside)
	if !g.comeIn(from) {
		return
	}
	defer g.goOut(from)
	// Whoever says nothing is not a browser.
	outside.SetDeadline(time.Now().Add(timeToBegin))
	first := make([]byte, piecesOfData)
	read, err := outside.Read(first)
	if err != nil {
		return
	}
	outside.SetDeadline(time.Time{})
	inside, err := net.Dial("unix", door)
	if err != nil {
		return
	}
	defer inside.Close()
	if _, err := inside.Write(first[:read]); err != nil {
		return
	}
	done := make(chan struct{}, 2)
	pass := func(to, from net.Conn) {
		io.Copy(to, from)
		done <- struct{}{}
	}
	go pass(inside, outside)
	go pass(outside, inside)
	<-done
}

// addressOf is who has really come, and not the relay on the way.
func addressOf(conn net.Conn) string {
	if sealed, ok := conn.(*tls.Conn); ok {
		conn = sealed.NetConn()
	}
	if funnel, ok := conn.(*ipn.FunnelConn); ok {
		return funnel.Src.Addr().String()
	}
	return ""
}
