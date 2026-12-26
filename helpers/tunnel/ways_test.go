package main

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/sys/unix"
	"tailscale.com/envknob"
	"tailscale.com/ipn/store/mem"
	"tailscale.com/tailcfg"
	"tailscale.com/tailcfg/nodecap"
	"tailscale.com/tsnet"
	"tailscale.com/tstest/integration"
	"tailscale.com/tstest/integration/testcontrol"
	"tailscale.com/types/logger"
)

// network is a small Tailscale of its own on this computer: whoever hands out the names, a relay, and nobody else.
type network struct {
	t       *testing.T
	control *testcontrol.Server
}

func newNetwork(t *testing.T) *network {
	control := &testcontrol.Server{
		DERPMap:        integration.RunDERPAndSTUN(t, logger.Discard, "127.0.0.1"),
		DNSConfig:      &tailcfg.DNSConfig{Proxied: true},
		MagicDNSDomain: "example.ts.net",
		Logf:           logger.Discard,
		// What Tailscale gives to whoever may be reached from outside.
		DefaultNodeCapabilities: &tailcfg.NodeCapMap{
			nodecap.HTTPS: nil, nodecap.Funnel: nil, nodecap.FunnelPorts + "?ports=443,8443,10000": nil,
		},
	}
	control.HTTPTestServer = httptest.NewServer(control)
	t.Cleanup(control.HTTPTestServer.Close)
	return &network{t, control}
}

func (n *network) join(ctx context.Context, name string) *tsnet.Server {
	n.t.Helper()
	node := &tsnet.Server{
		Dir: n.t.TempDir(), ControlURL: n.control.HTTPTestServer.URL, Hostname: name, Store: new(mem.Store), Ephemeral: true,
		Logf: logger.Discard, UserLogf: logger.Discard,
	}
	n.t.Cleanup(func() { node.Close() })
	if _, err := node.Up(ctx); err != nil {
		n.t.Fatal(err)
	}
	return node
}

// entrance joins the network as one of the computers of Tailscale to which whoever comes from the internet is led.
func (n *network) entrance(ctx context.Context) *tsnet.Server {
	n.t.Helper()
	node := n.join(ctx, "entrance")
	status, err := node.Up(ctx)
	if err != nil {
		n.t.Fatal(err)
	}
	n.control.SetUnsignedPeerAPIOnly(status.Self.PublicKey, true)
	return node
}

// byInternet comes to an entrance, which asks the Mac to take the guest over. `address`: with the port.
func byInternet(ctx context.Context, entrance, mac *tsnet.Server, address string) (net.Conn, error) {
	client, err := mac.LocalClient()
	if err != nil {
		return nil, err
	}
	status, err := client.StatusWithoutPeers(ctx)
	if err != nil {
		return nil, err
	}
	there := strings.TrimPrefix(status.Self.PeerAPIURL[0], "http://")
	line, err := entrance.Dial(ctx, "tcp", there)
	if err != nil {
		return nil, err
	}
	until, _ := ctx.Deadline()
	line.SetDeadline(until)
	asked, _ := http.NewRequest("POST", "http://"+there+"/v0/ingress", nil)
	asked.Header.Set("Tailscale-Ingress-Src", "192.0.2.7:1234")
	asked.Header.Set("Tailscale-Ingress-Target", address)
	reader := bufio.NewReader(line)
	if err := asked.Write(line); err != nil {
		return nil, errors.Join(err, line.Close())
	}
	answer, err := http.ReadResponse(reader, asked)
	if err != nil {
		return nil, errors.Join(err, line.Close())
	}
	if answer.StatusCode != http.StatusSwitchingProtocols {
		return nil, errors.Join(errors.New(answer.Status), line.Close())
	}
	return readBy{line, reader}, nil
}

type readBy struct {
	net.Conn
	reader *bufio.Reader
}

func (r readBy) Read(piece []byte) (int, error) { return r.reader.Read(piece) }

// forgetful is the net between the nodes and the relay. Like a VPN that has got another server it can forget the lines that go over
// it, and nobody hears of that.
type forgetful struct {
	sync.Mutex
	relay string
	lines []*overIt
}

type overIt struct {
	net.Conn
	isForgotten atomic.Bool
}

func (o *overIt) Write(piece []byte) (int, error) {
	if o.isForgotten.Load() {
		return len(piece), nil
	}
	return o.Conn.Write(piece)
}

func (o *overIt) Read(piece []byte) (int, error) {
	for {
		read, err := o.Conn.Read(piece)
		if err != nil || !o.isForgotten.Load() {
			return read, err
		}
	}
}

func (f *forgetful) dial(ctx context.Context, _ string) (net.Conn, error) {
	line, err := new(net.Dialer).DialContext(ctx, "tcp4", f.relay)
	if err != nil {
		return nil, err
	}
	one := &overIt{Conn: line}
	f.Lock()
	defer f.Unlock()
	f.lines = append(f.lines, one)
	return one, nil
}

func (f *forgetful) forget() {
	f.Lock()
	defer f.Unlock()
	for _, one := range f.lines {
		one.isForgotten.Store(true)
	}
}

// overOurLines lets everybody in this network speak through the relay alone, on the lines that our program opens.
func (n *network) overOurLines() *forgetful {
	node := n.control.DERPMap.Regions[1].Nodes[0]
	between := &forgetful{relay: net.JoinHostPort("127.0.0.1", strconv.Itoa(node.DERPPort))}
	node.HostName, node.DERPPort = "derp1.tailscale.com", 0
	ours.dial = between.dial
	envknob.Setenv("TS_DEBUG_NEVER_DIRECT_UDP", "true")
	n.t.Cleanup(func() {
		ours.dial = dialRelay
		envknob.Setenv("TS_DEBUG_NEVER_DIRECT_UDP", "")
	})
	return between
}

// letIn opens both doors of the Mac under this name. Whoever comes in hears what they have said.
func letIn(t *testing.T, mac *tsnet.Server, name string) *guests {
	t.Helper()
	outside, err := openBothWays(mac, tsnet.FunnelTLSConfig(certificateFor(t, name)))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { outside.Close() })
	guests := newGuests(sayAgain)
	go func() {
		for {
			line, err := outside.Accept()
			if err != nil {
				return
			}
			go guests.handOver(line)
		}
	}()
	return guests
}

// sayAgain leads to a service that says whatever it has heard.
func sayAgain() (net.Conn, error) {
	inside, service := net.Pipe()
	go io.Copy(service, service)
	return inside, nil
}

func certificateFor(t *testing.T, name string) *tls.Config {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	about := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: []string{name}, NotAfter: time.Now().Add(time.Hour)}
	made, err := x509.CreateCertificate(rand.Reader, about, about, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	return &tls.Config{Certificates: []tls.Certificate{{Certificate: [][]byte{made}, PrivateKey: key}}}
}

// On 25 December the person had installed the app of Tailscale on the phone, as one does after signing in to it on the Mac. The
// phone then knew the address inside the network, came straight to the Mac and was refused there.
func TestAPhoneWithTheAppOfTailscaleComesInToo(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	network := newNetwork(t)
	mac, phone := network.join(ctx, "mac"), network.join(ctx, "phone")
	const name = "mac.example.ts.net"

	guests := letIn(t, mac, name)
	line, err := phone.Dial(ctx, "tcp", name+":443")
	if err != nil {
		t.Fatal("the phone does not come in:", err)
	}
	page := tls.Client(line, &tls.Config{ServerName: name, InsecureSkipVerify: true})
	defer page.Close()
	if !isInside(page) {
		t.Fatal("the phone has come, and nobody answers")
	}
	status, err := phone.Up(ctx)
	if err != nil {
		t.Fatal(err)
	}
	guests.Lock()
	defer guests.Unlock()
	for one := range guests.inside {
		if one.from != status.TailscaleIPs[0].String() {
			t.Fatalf("it counts as %q, and is %v", one.from, status.TailscaleIPs[0])
		}
	}
	if len(guests.inside) != 1 {
		t.Fatal("guests inside:", len(guests.inside))
	}
}

// On 25 December the net of the Mac was gone for twenty seconds. When a VPN comes back with another server, the line to the relay is
// dead and nobody says so: the library notices after two minutes. Until then nobody comes in, by neither door.
func TestAPhoneIsBackSoonWhenTheNetHasForgottenTheLineToTheRelay(t *testing.T) {
	network := newNetwork(t)
	between := network.overOurLines()
	begin, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	const name = "mac.example.ts.net"
	mac, phone, entrance := network.join(begin, "mac"), network.join(begin, "phone"), network.entrance(begin)
	letIn(t, mac, name)

	doors := map[string]func(context.Context) (net.Conn, error){
		"by way of the internet":    func(ctx context.Context) (net.Conn, error) { return byInternet(ctx, entrance, mac, name+":443") },
		"with the app of Tailscale": func(ctx context.Context) (net.Conn, error) { return phone.Dial(ctx, "tcp", name+":443") },
	}
	comesIn := func(door string, patience time.Duration) error {
		ctx, cancel := context.WithTimeout(t.Context(), patience)
		defer cancel()
		line, err := doors[door](ctx)
		if err != nil {
			return err
		}
		defer line.Close()
		page := tls.Client(line, &tls.Config{ServerName: name, InsecureSkipVerify: true})
		until, _ := ctx.Deadline()
		page.SetDeadline(until)
		if _, err := io.WriteString(page, "x"); err != nil {
			return err
		}
		_, err = io.ReadFull(page, make([]byte, 1))
		return err
	}
	isIn := func(door string, most time.Duration) (err error) {
		for began := time.Now(); time.Since(began) < most; time.Sleep(200 * time.Millisecond) {
			if err = comesIn(door, 3*time.Second); err == nil {
				return nil
			}
		}
		return err
	}
	for door := range doors {
		if err := isIn(door, 20*time.Second); err != nil {
			t.Fatal(door, err)
		}
	}
	between.forget()
	for door := range doors {
		if comesIn(door, 2*time.Second) == nil {
			t.Fatal(door, "somebody comes in over a line that is dead")
		}
	}
	// What the watch does by itself (watch.go).
	ours.cut()
	for door := range doors {
		if err := isIn(door, 20*time.Second); err != nil {
			t.Fatal(door, err)
		}
	}
}

// openToOthers are the ports of this program at which somebody on another computer could knock.
func openToOthers() (all []netip.AddrPort) {
	for socket := range 1024 {
		kind, err := unix.GetsockoptInt(socket, unix.SOL_SOCKET, unix.SO_TYPE)
		if _, other := unix.Getpeername(socket); err != nil || kind != unix.SOCK_STREAM || other == nil {
			continue
		}
		var there netip.AddrPort
		switch at, _ := unix.Getsockname(socket); at := at.(type) {
		case *unix.SockaddrInet4:
			there = netip.AddrPortFrom(netip.AddrFrom4(at.Addr), uint16(at.Port))
		case *unix.SockaddrInet6:
			there = netip.AddrPortFrom(netip.AddrFrom16(at.Addr).Unmap(), uint16(at.Port))
		}
		if there.Port() != 0 && !there.Addr().IsLoopback() {
			all = append(all, there)
		}
	}
	return all
}

// "So that no ports are opened that are not needed" was the first wish for this way.
func TestNobodyInTheHouseCanKnockAtThisProgram(t *testing.T) {
	// It has a port and does not listen: otherwise the firewall would ask whoever sits at this Mac.
	everywhere, err := unix.Socket(unix.AF_INET, unix.SOCK_STREAM, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := unix.Bind(everywhere, &unix.SockaddrInet4{}); err != nil {
		t.Fatal(err)
	}
	if open := openToOthers(); len(open) != 1 {
		t.Fatal("this test would not see an open port:", open)
	}
	unix.Close(everywhere)

	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	network := newNetwork(t)
	letIn(t, network.join(ctx, "mac"), "mac.example.ts.net")
	if open := openToOthers(); len(open) > 0 {
		t.Fatal(open)
	}
}
