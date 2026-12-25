package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"io"
	"math/big"
	"net"
	"net/http/httptest"
	"testing"
	"time"

	"tailscale.com/ipn/store/mem"
	"tailscale.com/net/netns"
	"tailscale.com/tailcfg"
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
	netns.SetEnabled(false)
	control := &testcontrol.Server{
		DERPMap:        integration.RunDERPAndSTUN(t, logger.Discard, "127.0.0.1"),
		DNSConfig:      &tailcfg.DNSConfig{Proxied: true},
		MagicDNSDomain: "example.ts.net",
		Logf:           logger.Discard,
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

	outside, err := openBothWays(mac, tsnet.FunnelTLSConfig(certificateFor(t, name)))
	if err != nil {
		t.Fatal(err)
	}
	defer outside.Close()
	guests := newGuests(func() (net.Conn, error) {
		inside, service := net.Pipe()
		go io.Copy(service, service)
		return inside, nil
	})
	go func() {
		for {
			line, err := outside.Accept()
			if err != nil {
				return
			}
			go guests.handOver(line)
		}
	}()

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
