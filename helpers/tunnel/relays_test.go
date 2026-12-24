package main

import (
	"bufio"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"tailscale.com/net/tshttpproxy"
)

// echo is a relay that sends back what it hears.
func echo(t *testing.T) string {
	t.Helper()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer conn.Close()
				io.Copy(conn, conn)
			}()
		}
	}()
	return listener.Addr().String()
}

func ask(t *testing.T, door, method, there, password string) (net.Conn, *bufio.Reader, *http.Response) {
	t.Helper()
	conn, err := net.Dial("tcp4", door)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	secret := base64.StdEncoding.EncodeToString([]byte("gorynych:" + password))
	target := there
	if method != "CONNECT" {
		target = "http://" + there + "/"
	}
	fmt.Fprintf(conn, "%s %s HTTP/1.1\r\nHost: %s\r\nProxy-Authorization: Basic %s\r\n\r\n", method, target, there, secret)
	reader := bufio.NewReader(conn)
	answer, err := http.ReadResponse(reader, nil)
	if err != nil {
		t.Fatal(err)
	}
	return conn, reader, answer
}

func TestOnlyRelaysAreReachedAndOnlyByThisProgram(t *testing.T) {
	relay := echo(t)
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	dial := func(_ context.Context, name string) (net.Conn, error) {
		if name == "derp2.tailscale.com" {
			return nil, errors.New("nobody is there")
		}
		return net.Dial("tcp4", relay)
	}
	go http.Serve(listener, &relays{password: "secret", dial: dial})
	door := listener.Addr().String()

	conn, reader, answer := ask(t, door, "CONNECT", "derp1.tailscale.com:443", "secret")
	if answer.StatusCode != http.StatusOK {
		t.Fatal(answer.Status)
	}
	io.WriteString(conn, "are you there\n")
	if said, err := reader.ReadString('\n'); said != "are you there\n" {
		t.Fatal(said, err)
	}
	for _, refused := range []struct {
		method, there, password string
		status                  int
	}{
		{"CONNECT", "derp1.tailscale.com:443", "guess", http.StatusForbidden},
		{"CONNECT", "derp1.tailscale.com:443", "", http.StatusForbidden},
		{"CONNECT", "example.com:443", "secret", http.StatusForbidden},
		{"CONNECT", "derp1.tailscale.com.example.com:443", "secret", http.StatusForbidden},
		{"CONNECT", "login.tailscale.com:443", "secret", http.StatusForbidden},
		{"CONNECT", "derp1.tailscale.com:22", "secret", http.StatusForbidden},
		{"GET", "derp1.tailscale.com:443", "secret", http.StatusForbidden},
		{"CONNECT", "derp2.tailscale.com:443", "secret", http.StatusBadGateway},
	} {
		if _, _, answer := ask(t, door, refused.method, refused.there, refused.password); answer.StatusCode != refused.status {
			t.Errorf("%+v: %s", refused, answer.Status)
		}
	}
}

func TestTheLibraryAsksUsForItsRelaysAndForNothingElse(t *testing.T) {
	proxy, err := openRelays()
	if err != nil {
		t.Fatal(err)
	}
	host, _, _ := net.SplitHostPort(proxy.Host)
	if password, _ := proxy.User.Password(); host != "127.0.0.1" || len(password) < 20 {
		t.Fatal(proxy.Host)
	}
	for address, isOurs := range map[string]bool{
		"https://derp28b.tailscale.com/":       true,
		"https://controlplane.tailscale.com/":  false,
		"https://acme-v02.api.letsencrypt.org": false,
	} {
		there, _ := url.Parse(address)
		used, err := tshttpproxy.ProxyFromEnvironment(&http.Request{URL: there})
		if err != nil || (used != nil && used.Host == proxy.Host) != isOurs {
			t.Errorf("%s goes through %v, %v", address, used, err)
		}
	}
	// As the library will write it.
	if header, err := tshttpproxy.GetAuthHeader(proxy); err != nil || !strings.HasPrefix(header, "Basic ") {
		t.Fatal(header, err)
	}
}

func TestAConnectionThatWasOnlyPretendedIsNone(t *testing.T) {
	conn, err := net.Dial("tcp4", echo(t))
	if err != nil {
		t.Fatal(err)
	}
	if err := isThere(conn); err != nil {
		t.Fatal(err)
	}
	conn.Close()
	if isThere(conn) == nil {
		t.Fatal("a closed one passes")
	}
}
