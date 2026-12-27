package near

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"io"
	"net"
	"net/netip"
	"strings"
	"sync"
	"testing"
	"time"
)

// flat is a Mac that is carried around: the test says in which network it is.
type flat struct {
	sync.Mutex
	around []Network
	said   chan State
	door   *Door
	here   chan struct{}
}

func home(router string) Network {
	return Network{Router: router, Here: netip.MustParseAddr("127.0.0.1"), Within: netip.MustParsePrefix("127.0.0.0/8")}
}

func (f *flat) carry(around ...Network) {
	f.Lock()
	defer f.Unlock()
	f.around = around
}

func (f *flat) until(t *testing.T, near string) State {
	t.Helper()
	late := time.After(5 * time.Second)
	for {
		select {
		case now := <-f.said:
			if now.Near == near {
				return now
			}
		case <-late:
			t.Fatal("never:", near)
		}
	}
}

func begin(t *testing.T, folder string, around ...Network) *flat {
	t.Helper()
	free, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := free.Addr().(*net.TCPAddr).Port
	free.Close()
	f := &flat{around: around, said: make(chan State, 100), here: make(chan struct{}, 1)}
	answers := func(words string) func(net.Conn) {
		return func(line net.Conn) {
			defer line.Close()
			heard := make([]byte, 64)
			read, err := line.Read(heard)
			if err != nil {
				return
			}
			io.WriteString(line, words+": "+string(heard[:read]))
		}
	}
	door, err := New(folder, name, port, answers("the app"), answers("the steps"), func(now State) { f.said <- now })
	if err != nil {
		t.Fatal(err)
	}
	door.look = func() ([]Network, error) {
		f.Lock()
		defer f.Unlock()
		return f.around, nil
	}
	door.often = 20 * time.Millisecond
	f.door = door
	ctx, end := context.WithCancel(context.Background())
	t.Cleanup(end)
	go door.Keep(ctx, f.here)
	return f
}

func (f *flat) at() string {
	return netip.AddrPortFrom(netip.MustParseAddr("127.0.0.1"), uint16(f.door.Port)).String()
}

func says(t *testing.T, line net.Conn, words string) string {
	t.Helper()
	defer line.Close()
	line.SetDeadline(time.Now().Add(5 * time.Second))
	if _, err := io.WriteString(line, words); err != nil {
		t.Fatal(err)
	}
	heard, err := io.ReadAll(line)
	if err != nil {
		t.Fatal(err)
	}
	return string(heard)
}

func TestOnePortLeadsWhoeverSpeaksSealedToTheAppAndEverybodyElseToTheSteps(t *testing.T) {
	f := begin(t, t.TempDir(), home("ours"))
	f.until(t, "elsewhere")
	f.here <- struct{}{}
	open := f.until(t, "open")
	if !strings.HasPrefix(open.Address, "https://"+name+":") {
		t.Fatal(open)
	}
	plain, err := net.Dial("tcp4", f.at())
	if err != nil {
		t.Fatal(err)
	}
	if heard := says(t, plain, "GET / HTTP/1.1"); heard != "the steps: GET / HTTP/1.1" {
		t.Fatal(heard)
	}
	roots := x509.NewCertPool()
	roots.AddCert(f.door.Trust.root)
	line, err := tls.Dial("tcp4", f.at(), &tls.Config{RootCAs: roots, ServerName: name, NextProtos: []string{"h2", "http/1.1"}})
	if err != nil {
		t.Fatal(err)
	}
	if spoken := line.ConnectionState().NegotiatedProtocol; spoken != "http/1.1" {
		t.Fatal(spoken)
	}
	if heard := says(t, line, "GET /api/hello HTTP/1.1"); heard != "the app: GET /api/hello HTTP/1.1" {
		t.Fatal(heard)
	}
	// Whoever does not believe it does not get in.
	if _, err := tls.Dial("tcp4", f.at(), &tls.Config{ServerName: name}); err == nil {
		t.Fatal("somebody has believed it without the root")
	}
}

func TestInACafeNothingListensUntilThePersonSaysSo(t *testing.T) {
	folder := t.TempDir()
	f := begin(t, folder, home("ours"))
	f.here <- struct{}{}
	f.until(t, "open")
	f.carry(home("of a café"))
	f.until(t, "elsewhere")
	if line, err := net.Dial("tcp4", f.at()); err == nil {
		line.Close()
		t.Fatal("it is open in a café")
	}
	f.carry()
	f.until(t, "offline")
	f.carry(home("ours"))
	f.until(t, "open")
	// The home is known after a new start as well, and a café still is none.
	again := begin(t, folder, home("ours"))
	again.until(t, "open")
	other := begin(t, folder, home("of a café"))
	other.until(t, "elsewhere")
}

func TestSomebodyFromOutsideOfTheNetworkHearsNothing(t *testing.T) {
	far := home("ours")
	far.Within = netip.MustParsePrefix("192.168.7.0/24")
	f := begin(t, t.TempDir(), far)
	f.here <- struct{}{}
	f.until(t, "open")
	line, err := net.Dial("tcp4", f.at())
	if err != nil {
		t.Fatal(err)
	}
	line.SetDeadline(time.Now().Add(5 * time.Second))
	io.WriteString(line, "GET / HTTP/1.1")
	if heard, _ := io.ReadAll(line); len(heard) > 0 {
		t.Fatal(string(heard))
	}
}

func TestAPortThatSomebodyElseHasIsTold(t *testing.T) {
	f := begin(t, t.TempDir(), home("ours"))
	f.until(t, "elsewhere")
	taken, err := net.Listen("tcp4", f.at())
	if err != nil {
		t.Fatal(err)
	}
	f.here <- struct{}{}
	if broken := f.until(t, "broken"); !strings.Contains(broken.Problem, "address already in use") {
		t.Fatal(broken)
	}
	taken.Close()
	f.until(t, "open")
}

func TestOnlyANetworkBehindARouterIsAHome(t *testing.T) {
	for at, is := range map[string]bool{"192.168.1.20": true, "10.0.0.7": true, "172.20.10.2": true, "169.254.3.4": true, "8.8.8.8": false, "100.64.0.1": false, "fd00::1": false} {
		if isPrivate(netip.MustParseAddr(at)) != is {
			t.Error(at)
		}
	}
}
