package main

import (
	"cmp"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"net"
	"os"
	"strings"
	"sync"
	"time"

	"tailscale.com/client/local"
	"tailscale.com/tsnet"
)

// trial is the way tried from this end, because somebody who sits at the Mac wants to know whether a phone gets in.
type trial struct {
	// Others on the net answer this Mac.
	Net bool `json:"net"`
	// The relay of Tailscale that it is connected to, by its city. Without one nobody comes in from the internet.
	Relay string `json:"relay,omitempty"`
	// A phone comes to the first by way of the internet, and to the second when it has the app of Tailscale.
	Outer door `json:"outer"`
	Inner door `json:"inner"`
}

// door says in how many milliseconds the service behind it has answered, or why it has not.
type door struct {
	Took int64 `json:"took,omitempty"`
	// "name", "certificate", "refused", "busy" or "silence".
	Why string `json:"why,omitempty"`
}

// timeToTry is as long as a person looks at a page that is still at work.
const timeToTry = 12 * time.Second

// ways is what is tried.
type ways struct {
	others       func(context.Context) bool
	relay        func(context.Context) string
	outer, inner func(context.Context) error
}

// try goes all of them at once, so it takes as long as the slowest.
func (w ways) try(ctx context.Context) trial {
	ctx, cancel := context.WithTimeout(ctx, timeToTry)
	defer cancel()
	var known trial
	var all sync.WaitGroup
	all.Go(func() { known.Net = w.others(ctx) })
	all.Go(func() { known.Relay = w.relay(ctx) })
	all.Go(func() { known.Outer = goThrough(ctx, w.outer) })
	all.Go(func() { known.Inner = goThrough(ctx, w.inner) })
	all.Wait()
	return known
}

func goThrough(ctx context.Context, ask func(context.Context) error) door {
	began := time.Now()
	err := ask(ctx)
	if err == nil {
		return door{Took: max(time.Since(began).Milliseconds(), 1)}
	}
	return door{Why: whyNot(err)}
}

// whyNot is the reason in one word.
func whyNot(err error) string {
	var unknown *net.DNSError
	var refusal refusal
	var foreign *tls.CertificateVerificationError
	switch {
	case errors.Is(err, errBusy):
		return "busy"
	case errors.As(err, &unknown):
		return "name"
	case errors.As(err, &foreign):
		return "certificate"
	// The network of Tailscale lives in this program and says it in words of its own.
	case errors.As(err, &refusal), strings.Contains(err.Error(), "refused"):
		return "refused"
	}
	return "silence"
}

// tryBothDoors tries the address as a phone does, and then the same address inside the network of Tailscale, where a phone comes
// that has its app.
func tryBothDoors(node *tsnet.Server, client *local.Client, ours string) trial {
	ctx, cancel := context.WithTimeout(context.Background(), timeToTry)
	defer cancel()
	status, err := client.StatusWithoutPeers(ctx)
	if err != nil || len(status.CertDomains) == 0 {
		// It is not in the network yet, so there is no door.
		return trial{Net: reachesOthers(ctx), Outer: door{Why: "silence"}, Inner: door{Why: "silence"}}
	}
	address := "https://" + status.CertDomains[0]
	return ways{
		others: reachesOthers,
		relay:  func(ctx context.Context) string { return relayOf(ctx, client) },
		outer:  askAt(address, ours, nil),
		inner:  askAt(address, ours, node.Dial),
	}.try(ctx)
}

// relayOf is the city of the relay through which this Mac is reached.
func relayOf(ctx context.Context, client *local.Client) string {
	status, err := client.StatusWithoutPeers(ctx)
	if err != nil || status.Self == nil || status.Self.Relay == "" {
		return ""
	}
	all, err := client.CurrentDERPMap(ctx)
	if err != nil {
		return ""
	}
	for _, region := range all.Regions {
		if region.RegionCode == status.Self.Relay {
			return cmp.Or(region.RegionName, region.RegionCode)
		}
	}
	return ""
}

func sayTrial(one trial) {
	saying.Lock()
	defer saying.Unlock()
	json.NewEncoder(os.Stdout).Encode(map[string]trial{"trial": one})
}
