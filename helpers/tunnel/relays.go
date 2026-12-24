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
func openRelays() (*url.URL, error) {
	door, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	password := rand.Text()
	go http.Serve(door, &relays{password: password, dial: dialRelay})
	proxy := &url.URL{Scheme: "http", User: url.UserPassword("gorynych", password), Host: door.Addr().String()}
	usual := httpproxy.FromEnvironment().ProxyFunc()
	return proxy, tshttpproxy.SetProxyFunc(func(there *url.URL) (*url.URL, error) {
		// Where everything has to go through a proxy of the house, this does, too.
		if house, err := usual(there); house != nil || err != nil || !isRelay(there.Hostname()) {
			return house, err
		}
		return proxy, nil
	})
}

func isRelay(name string) bool {
	return strings.HasPrefix(name, "derp") && strings.HasSuffix(name, ".tailscale.com")
}

type relays struct {
	password string
	dial     func(ctx context.Context, name string) (net.Conn, error)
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
	defer there.Close()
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

// dialRelay tries IPv4 first, and IPv6 only when that has failed.
func dialRelay(ctx context.Context, name string) (net.Conn, error) {
	var first error
	for _, kind := range []string{"tcp4", "tcp6"} {
		dialer := net.Dialer{Timeout: 5 * time.Second}
		conn, err := dialer.DialContext(ctx, kind, net.JoinHostPort(name, "443"))
		if err == nil {
			if err = isThere(conn); err == nil {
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
