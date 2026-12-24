package main

import (
	"context"
	"crypto/tls"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"tailscale.com/ipn"
)

// through is the line of a phone that has come by way of an entrance.
type through struct {
	net.Conn
	entrance string
}

func (t through) RemoteAddr() net.Addr {
	return net.TCPAddrFromAddrPort(netip.AddrPortFrom(netip.MustParseAddr(t.entrance), 40123))
}

func lineBy(entrance string) net.Conn {
	funnel := &ipn.FunnelConn{Conn: through{entrance: entrance}, Src: netip.MustParseAddrPort("192.0.2.1:1234")}
	return tls.Server(funnel, &tls.Config{})
}

// greeted are those who are greeted when the program starts with this file.
func greeted(t *testing.T, file string) []string {
	t.Helper()
	var all []string
	var one sync.Mutex
	readEntrances(file).greet(t.Context(), func(_ context.Context, there netip.Addr) {
		one.Lock()
		defer one.Unlock()
		all = append(all, there.String())
	})
	slices.Sort(all)
	return all
}

func TestWhereAPhoneHasComeInItIsLetInAtOnceAfterARestart(t *testing.T) {
	file := filepath.Join(t.TempDir(), "entrances.json")
	if first := greeted(t, file); len(first) > 0 {
		t.Fatal("nobody has ever come", first)
	}
	entrances := readEntrances(file)
	for _, entrance := range []string{"100.100.0.1", "fd7a:115c:a1e0::2", "100.100.0.1"} {
		entrances.note(lineBy(entrance))
	}
	// Not the address of the phone, which nobody here can call.
	if all := greeted(t, file); !slices.Equal(all, []string{"100.100.0.1", "fd7a:115c:a1e0::2"}) {
		t.Fatal(all)
	}
}

func TestOnlyTheEntrancesThatWereUsedLastAreRemembered(t *testing.T) {
	file := filepath.Join(t.TempDir(), "entrances.json")
	entrances := readEntrances(file)
	entrance := func(n byte) string { return netip.AddrFrom4([4]byte{100, 100, 0, n}).String() }
	for n := range byte(mostEntrances) {
		entrances.note(lineBy(entrance(n)))
	}
	// The first is in use again and again, so the second goes when another comes.
	for range 20 {
		entrances.note(lineBy(entrance(0)))
	}
	entrances.note(lineBy(entrance(100)))
	all := greeted(t, file)
	if slices.Contains(all, entrance(1)) || !slices.Contains(all, entrance(0)) || !slices.Contains(all, entrance(2)) {
		t.Fatal(all)
	}
	if len(all) != mostEntrances {
		t.Fatal(len(all))
	}
}

func TestAGuestWritesNothingToTheDiskWhenItsEntranceIsKnown(t *testing.T) {
	file := filepath.Join(t.TempDir(), "entrances.json")
	entrances := readEntrances(file)
	entrances.note(lineBy("100.100.0.1"))
	entrances.note(lineBy("100.100.0.2"))
	os.Remove(file)
	entrances.note(lineBy("100.100.0.1"))
	if _, err := os.Stat(file); err == nil {
		t.Fatal("it was written again")
	}
}

func TestAnEntranceThatIsGoneIsNotWaitedForForever(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		entrances := &entrances{known: []netip.Addr{netip.MustParseAddr("100.100.0.1"), netip.MustParseAddr("100.100.0.2")}}
		began := time.Now()
		entrances.greet(t.Context(), func(ctx context.Context, _ netip.Addr) { <-ctx.Done() })
		if took := time.Since(began); took != timeToGreet {
			t.Fatal(took)
		}
	})
}

func TestAFileThatNobodyCanReadKeepsNobodyOut(t *testing.T) {
	file := filepath.Join(t.TempDir(), "entrances.json")
	os.WriteFile(file, []byte(`["100.100.`), 0o600)
	if all := greeted(t, file); len(all) > 0 {
		t.Fatal(all)
	}
	readEntrances(file).note(lineBy("100.100.0.1"))
	if all := greeted(t, file); !slices.Equal(all, []string{"100.100.0.1"}) {
		t.Fatal(all)
	}
}
