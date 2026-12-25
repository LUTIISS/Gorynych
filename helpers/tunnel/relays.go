package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"syscall"
	"time"

	"golang.org/x/net/http/httpproxy"
	"tailscale.com/net/tshttpproxy"
)

// openRelays takes over the connections to the relays of Tailscale, through which everybody from outside comes. The
// library calls them over IPv4 and IPv6 at once and keeps what answers first. Behind some VPNs that is IPv6: it says yes
// at once and leads nowhere, so the node never had a relay, and its address never answered.
//
// The library knows one way to let somebody else open a connection for it: a proxy. This one listens on this Mac alone,
// wants a password that only this program knows, and leads nowhere but to the relays.
func openRelays() (*relays, error) {
	door, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	ours := &relays{password: rand.Text(), dial: dialRelay, lines: map[net.Conn]bool{}}
	ours.proxy = &url.URL{Scheme: "http", User: url.UserPassword("gorynych", ours.password), Host: door.Addr().String()}
	go http.Serve(door, ours)
	usual := httpproxy.FromEnvironment().ProxyFunc()
	return ours, tshttpproxy.SetProxyFunc(func(there *url.URL) (*url.URL, error) {
		// Where everything has to go through a proxy of the house, this does, too.
		if house, err := usual(there); house != nil || err != nil || !isRelay(there.Hostname()) {
			return house, err
		}
		return ours.proxy, nil
	})
}

func isRelay(name string) bool {
	return strings.HasPrefix(name, "derp") && strings.HasSuffix(name, ".tailscale.com")
}

type relays struct {
	proxy    *url.URL
	password string
	dial     func(ctx context.Context, name string) (net.Conn, error)
	sync.Mutex
	// Those that are open.
	lines map[net.Conn]bool
}

// cut closes every line to a relay. The library opens another at once, by the way that this Mac has now. When a VPN has changed its
// server, the old line is often dead without a word, and the library would wait for two minutes.
func (r *relays) cut() {
	r.Lock()
	defer r.Unlock()
	for line := range r.lines {
		line.Close()
	}
}

func (r *relays) keep(line net.Conn) {
	r.Lock()
	defer r.Unlock()
	r.lines[line] = true
}

func (r *relays) drop(line net.Conn) {
	line.Close()
	r.Lock()
	defer r.Unlock()
	delete(r.lines, line)
}

func (r *relays) ServeHTTP(answer http.ResponseWriter, asked *http.Request) {
	name, port, err := net.SplitHostPort(asked.Host)
	if asked.Method != http.MethodConnect || err != nil || port != "443" || !isRelay(name) || !r.knows(asked) {
		http.Error(answer, "not here", http.StatusForbidden)
		return
	}
	there, err := r.dial(asked.Context(), name)
	if err != nil {
		http.Error(answer, err.Error(), http.StatusBadGateway)
		return
	}
	r.keep(there)
	defer r.drop(there)
	here, waiting, err := answer.(http.Hijacker).Hijack()
	if err != nil {
		return
	}
	defer here.Close()
	if _, err := io.WriteString(here, "HTTP/1.1 200 Connected\r\n\r\n"); err != nil {
		return
	}
	done := make(chan struct{}, 2)
	pass := func(to io.Writer, from io.Reader) {
		io.Copy(to, from)
		done <- struct{}{}
	}
	go pass(there, waiting)
	go pass(here, there)
	<-done
}

func (r *relays) knows(asked *http.Request) bool {
	// The password comes under a name of its own, but written as for any page.
	asked.Header.Set("Authorization", asked.Header.Get("Proxy-Authorization"))
	_, password, _ := asked.BasicAuth()
	return subtle.ConstantTimeCompare([]byte(password), []byte(r.password)) == 1
}

// timeToAnswer is how long nothing may come back on a line to a relay. By then the network has forgotten it, also when nobody said so.
const timeToAnswer = 30 * time.Second

// dialRelay tries IPv4 first, and IPv6 only when that has failed.
func dialRelay(ctx context.Context, name string) (net.Conn, error) {
	var first error
	for _, kind := range []string{"tcp4", "tcp6"} {
		dialer := net.Dialer{Timeout: 5 * time.Second, KeepAliveConfig: net.KeepAliveConfig{
			Enable: true, Idle: timeToAnswer / 2, Interval: timeToAnswer / 6, Count: 3,
		}}
		conn, err := dialer.DialContext(ctx, kind, net.JoinHostPort(name, "443"))
		if err == nil {
			if err = isThere(conn); err == nil {
				giveUpAfter(conn, timeToAnswer)
				return conn, nil
			}
			conn.Close()
		}
		if first == nil {
			first = err
		}
	}
	return nil, first
}

// isThere looks again a moment later: a connection that was only pretended is gone by then.
func isThere(conn net.Conn) error {
	time.Sleep(20 * time.Millisecond)
	raw, err := conn.(*net.TCPConn).SyscallConn()
	if err != nil {
		return err
	}
	var gone error
	if err := raw.Control(func(socket uintptr) { _, gone = syscall.Getpeername(int(socket)) }); err != nil {
		return err
	}
	if gone != nil {
		return errors.New("the connection was only pretended")
	}
	return nil
}
