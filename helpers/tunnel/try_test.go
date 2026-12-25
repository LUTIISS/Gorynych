package main

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"tailscale.com/tsnet"
)

func TestWhatIsWrongWithADoorIsSaidInOneWord(t *testing.T) {
	for word, err := range map[string]error{
		"busy":        errBusy,
		"name":        &net.OpError{Op: "dial", Err: &net.DNSError{Err: "no such host", IsNotFound: true}},
		"certificate": &tls.CertificateVerificationError{Err: errors.New("expired")},
		"silence":     context.DeadlineExceeded,
	} {
		if why := whyNot(err); why != word {
			t.Errorf("%v: %q", err, why)
		}
	}
	for _, err := range []error{
		refusal("421 Misdirected Request"), errors.New("connect tcp 100.64.0.1:443: connection was refused"),
	} {
		if why := whyNot(err); why != "refused" {
			t.Errorf("%v: %q", err, why)
		}
	}
}

func TestThePersonWaitsAsLongAsTheSlowestDoorAndNotForAllOfThem(t *testing.T) {
	for name, one := range map[string]struct {
		outer, inner, took time.Duration
		doors              [2]door
	}{
		"both are slow":     {8 * time.Second, 9 * time.Second, 9 * time.Second, [2]door{{Took: 8000}, {Took: 9000}}},
		"one never answers": {700 * time.Millisecond, time.Hour, timeToTry, [2]door{{Took: 700}, {Why: "silence"}}},
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				after := func(long time.Duration) func(context.Context) error {
					return func(ctx context.Context) error {
						select {
						case <-time.After(long):
							return nil
						case <-ctx.Done():
							return ctx.Err()
						}
					}
				}
				way := ways{
					others: func(context.Context) bool { time.Sleep(time.Second); return true },
					relay:  func(context.Context) string { return "Frankfurt" },
					outer:  after(one.outer),
					inner:  after(one.inner),
				}
				began := time.Now()
				known := way.try(t.Context())
				if took := time.Since(began); took != one.took {
					t.Fatal(took)
				}
				if known != (trial{Net: true, Relay: "Frankfurt", Outer: one.doors[0], Inner: one.doors[1]}) {
					t.Fatalf("%+v", known)
				}
			})
		})
	}
}

func TestATrialIsWrittenAsTheServiceReadsIt(t *testing.T) {
	written, _ := json.Marshal(map[string]trial{"trial": {Net: true, Relay: "Frankfurt", Outer: door{Took: 612}, Inner: door{Why: "refused"}}})
	if string(written) != `{"trial":{"net":true,"relay":"Frankfurt","outer":{"took":612},"inner":{"why":"refused"}}}` {
		t.Fatal(string(written))
	}
}

func TestOurQuestionSaysWhoAsksAndKnowsTheAnswerOfOurOwnDoor(t *testing.T) {
	said := http.StatusOK
	service := httptest.NewServer(http.HandlerFunc(func(answer http.ResponseWriter, asked *http.Request) {
		if asked.URL.Path != "/api/hello" || asked.UserAgent() != "it is me" {
			t.Error(asked.URL, asked.UserAgent())
		}
		answer.WriteHeader(said)
	}))
	defer service.Close()
	ways := 0
	question := askAt("http://mac.example.ts.net", "it is me", func(ctx context.Context, network, address string) (net.Conn, error) {
		ways++
		return new(net.Dialer).DialContext(ctx, network, strings.TrimPrefix(service.URL, "http://"))
	})
	if err := question(t.Context()); err != nil || ways != 1 {
		t.Fatal(err, ways)
	}
	said = http.StatusServiceUnavailable
	if err := question(t.Context()); err != errBusy {
		t.Fatal(err)
	}
	said = http.StatusMisdirectedRequest
	if err := question(t.Context()); whyNot(err) != "refused" {
		t.Fatal(err)
	}
}

// Until 0.11.0 a phone with the app of Tailscale was refused, and nothing on the Mac could have told.
func TestOneTryShowsThatAPhoneWithTheAppOfTailscaleWouldBeRefused(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	network := newNetwork(t)
	const name = "mac.example.ts.net"
	mac := network.join(ctx, "mac")
	inner := askAt("https://"+name, "it is me", mac.Dial)

	closed, err := openBothWays(mac, tsnet.FunnelTLSConfig(certificateFor(t, name)), tsnet.FunnelOnly())
	if err != nil {
		t.Fatal(err)
	}
	if said := goThrough(ctx, inner); said.Why != "refused" {
		t.Fatalf("%+v", said)
	}
	closed.Close()
	letIn(t, mac, name)
	// Somebody has opened, and only the certificate is made by this test.
	if said := goThrough(ctx, inner); said.Why != "certificate" {
		t.Fatalf("%+v", said)
	}
	client, err := mac.LocalClient()
	if err != nil {
		t.Fatal(err)
	}
	if relay := relayOf(ctx, client); relay == "" {
		t.Fatal("it has a relay, and does not say which")
	}
}
