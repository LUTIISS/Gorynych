package main

import (
	"bufio"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"testing"
	"testing/synctest"
	"time"

	"tailscale.com/ipn"
)

// house is where guests come to. Its service says "welcome" to everybody who has said something, and then repeats what it hears.
type house struct {
	*guests
	t *testing.T
	// How long the service does not open its door.
	busy time.Duration
	// It opens and says nothing.
	isMute bool
	at     time.Time
}

func newHouse(t *testing.T) *house {
	h := &house{t: t, at: time.Now()}
	h.guests = newGuests(func() (net.Conn, error) {
		if time.Since(h.at) < h.busy {
			return nil, errors.New("nobody opens")
		}
		inside, service := net.Pipe()
		go func() {
			defer service.Close()
			if h.isMute {
				io.Copy(io.Discard, service)
			}
			io.Copy(service, service)
		}()
		return inside, nil
	})
	return h
}

// comes gives the end of the line that the guest holds.
func (h *house) comes(from string) net.Conn {
	theirs, ours := net.Pipe()
	h.t.Cleanup(func() { theirs.Close() })
	go h.handOver(&ipn.FunnelConn{Conn: ours, Src: netip.AddrPortFrom(netip.MustParseAddr(from), 1)})
	synctest.Wait()
	return theirs
}

// isInside says a word and hears whether it comes back.
func isInside(line net.Conn) bool {
	line.SetDeadline(time.Now().Add(time.Second))
	if _, err := io.WriteString(line, "x"); err != nil {
		return false
	}
	_, err := io.ReadFull(line, make([]byte, 1))
	return err == nil
}

func TestAPhoneOnASlowLineIsNotSentAwayAsLongAsItWaitsItself(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		slow := newHouse(t).comes("192.0.2.1")
		// iOS gives up after 60 seconds, and then it is not us who has closed the line.
		time.Sleep(61 * time.Second)
		if !isInside(slow) {
			t.Fatal("a connection that was closed on an iPhone is \"not secure\"")
		}
		time.Sleep(24 * time.Hour)
		if !isInside(slow) {
			t.Fatal("an open page may be silent for as long as it wants")
		}
	})
}

func TestAnOpenPageHearsAtOnceThatTheProgramEnds(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		house := newHouse(t)
		page := house.comes("192.0.2.1")
		if !isInside(page) {
			t.Fatal("nobody has come yet")
		}
		began := time.Now()
		heard := make(chan time.Duration, 1)
		go func() {
			page.SetDeadline(time.Time{})
			io.ReadFull(page, make([]byte, 1))
			heard <- time.Since(began)
		}()
		house.sayGoodbye()
		select {
		case after := <-heard:
			if after > 0 || time.Since(began) > time.Second {
				t.Fatal(after, time.Since(began))
			}
		default:
			t.Fatal("it still waits for a word")
		}
		// Nobody is inside any more, so nobody has to be waited for.
		began = time.Now()
		if house.sayGoodbye(); time.Since(began) > 0 {
			t.Fatal(time.Since(began))
		}
	})
}

func TestWhoeverNeverSaysAnythingLeaves(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		house := newHouse(t)
		silent := house.comes("192.0.2.1")
		time.Sleep(2 * time.Minute)
		synctest.Wait()
		if isInside(silent) || len(house.inside) > 0 {
			t.Fatal("the place is still taken")
		}
	})
}

func TestTheServiceMayTakeItsTimeToOpen(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		house := newHouse(t)
		house.busy = 20 * time.Second
		early := house.comes("192.0.2.1")
		early.SetDeadline(time.Now().Add(time.Minute))
		go io.WriteString(early, "x")
		if _, err := io.ReadFull(early, make([]byte, 1)); err != nil {
			t.Fatal(err)
		}
	})
}

// asksWhetherAnybodyIsHere is what a page does when it opens. It gives the answer and how long it has taken.
func asksWhetherAnybodyIsHere(t *testing.T, line net.Conn) (*http.Response, time.Duration) {
	t.Helper()
	began := time.Now()
	// As long as the page waits (web/src/state/session.ts).
	line.SetDeadline(began.Add(15 * time.Second))
	asked, _ := http.NewRequest("GET", "https://mac.example.ts.net/api/hello", nil)
	go asked.Write(line)
	answer, err := http.ReadResponse(bufio.NewReader(line), asked)
	if err != nil {
		t.Fatalf("after %v: %v", time.Since(began), err)
	}
	return answer, time.Since(began)
}

func TestAPhoneHearsThatTheMacIsAwakeWhenOnlyTheServiceIsStuck(t *testing.T) {
	for name, stuck := range map[string]func(*house){
		"it opens and says nothing": func(h *house) { h.isMute = true },
		"it does not even open":     func(h *house) { h.busy = time.Hour },
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				house := newHouse(t)
				stuck(house)
				answer, took := asksWhetherAnybodyIsHere(t, house.comes("192.0.2.1"))
				said, _ := io.ReadAll(answer.Body)
				if answer.StatusCode != http.StatusServiceUnavailable || string(said) != `{"code":"busy"}` {
					t.Fatal(answer.Status, string(said))
				}
				if took < 5*time.Second || took > 10*time.Second {
					t.Fatal(took)
				}
			})
		})
	}
}

func TestAServiceThatAnswersIsNotInterrupted(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		line := newHouse(t).comes("192.0.2.1")
		line.SetDeadline(time.Now().Add(time.Second))
		const asked = "GET /api/hello HTTP/1.1\r\n\r\n"
		go io.WriteString(line, asked)
		// This service repeats what it hears.
		if _, err := io.ReadFull(line, make([]byte, len(asked))); err != nil {
			t.Fatal(err)
		}
		time.Sleep(time.Hour)
		if !isInside(line) {
			t.Fatal("the same line has to serve what the page asks next")
		}
	})
}

func TestOurOwnQuestionIsNoGuest(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		house := newHouse(t)
		house.isMute = true
		never := house.lastCame()
		time.Sleep(time.Minute)
		ours := house.comes("192.0.2.1")
		io.WriteString(ours, "GET /api/hello HTTP/1.1\r\nUser-Agent: "+house.ours+"\r\n\r\n")
		synctest.Wait()
		if house.areThere() || !house.lastCame().Equal(never) {
			t.Fatal("it counts as somebody")
		}
		phone := house.comes("192.0.2.2")
		io.WriteString(phone, "GET / HTTP/1.1\r\n\r\n")
		synctest.Wait()
		if !house.areThere() || !house.lastCame().Equal(time.Now()) || house.hasDirect() {
			t.Fatal("nobody has come", house.lastCame())
		}
		phone.Close()
		synctest.Wait()
		before := house.lastCame()
		time.Sleep(time.Minute)
		// With the app of Tailscale one comes by another door, which says nothing about the address in the internet.
		theirs, there := net.Pipe()
		go house.handOver(there)
		io.WriteString(theirs, "GET / HTTP/1.1\r\n\r\n")
		synctest.Wait()
		if !house.hasDirect() || !house.lastCame().Equal(before) {
			t.Fatal(house.hasDirect(), house.lastCame())
		}
		theirs.Close()
	})
}

// Everybody with IPv6 has more addresses than there are places here, and can speak from each of them now and then.
func TestAStrangerWithANetworkOfHisOwnTakesNoMorePlacesThanAnybody(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		house := newHouse(t)
		page := house.comes("2001:db8:1:1::1")
		if !isInside(page) {
			t.Fatal("nobody has come yet")
		}
		network := netip.MustParseAddr("2001:db8:bad:bad::").As16()
		for n := range 2 * mostGuests {
			time.Sleep(time.Millisecond)
			network[14], network[15] = byte(n>>8), byte(n)
			if !isInside(house.comes(netip.AddrFrom16(network).String())) {
				t.Fatal("the last one that comes is let in", n)
			}
		}
		if len(house.inside) != 1+mostFromOne {
			t.Error("so many are inside:", len(house.inside))
		}
		if !isInside(page) {
			t.Fatal("the page of the person was closed")
		}
	})
}

// Whoever rents a server gets a network of 2^80 addresses for nothing, and in it 65536 of the size that a home has.
func TestAStrangerWithManyNetworksDoesNotFillTheHouse(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		house := newHouse(t)
		page := house.comes("2001:db8:1:1::1")
		neighbour := house.comes("2001:db8:bad:ffff::1")
		if !isInside(page) || !isInside(neighbour) {
			t.Fatal("nobody has come yet")
		}
		network := netip.MustParseAddr("2001:db8:bad::1").As16()
		for n := range 2 * mostGuests {
			time.Sleep(time.Millisecond)
			network[6], network[7] = byte(n>>8), byte(n)
			if !isInside(house.comes(netip.AddrFrom16(network).String())) {
				t.Fatal("the last one that comes is let in", n)
			}
			// A page that is open hears a word every 15 seconds. This one lives in the same large network.
			if n%mostFromOne == 0 && !isInside(neighbour) {
				t.Fatal("a neighbour was shut out", n)
			}
		}
		if len(house.inside) != 1+4*mostFromOne {
			t.Error("so many are inside:", len(house.inside))
		}
		if !isInside(page) {
			t.Fatal("the page of the person was closed")
		}
	})
}

// The person's own devices are all in one such network when they come with the app of Tailscale.
func TestTheNetworkOfThePersonIsNotCountedAsAStreet(t *testing.T) {
	own := netip.MustParseAddr("fd7a:115c:a1e0::1")
	line := &alongside{address: net.TCPAddrFromAddrPort(netip.AddrPortFrom(own, 1))}
	if house, street := placeOf(line); house != own.String() || street != "" {
		t.Fatal(house, street)
	}
	from := netip.AddrPortFrom(netip.MustParseAddr("2001:db8:1:2::3"), 1)
	if house, street := placeOf(&ipn.FunnelConn{Src: from}); house != "2001:db8:1:2::/64" || street != "2001:db8:1::/48" {
		t.Fatal(house, street)
	}
	from = netip.AddrPortFrom(netip.MustParseAddr("::ffff:192.0.2.1"), 1)
	if house, street := placeOf(&ipn.FunnelConn{Src: from}); house != "192.0.2.1" || street != "" {
		t.Fatal(house, street)
	}
}

type alongside struct {
	net.Conn
	address net.Addr
}

func (a *alongside) RemoteAddr() net.Addr { return a.address }

func TestAFullHouseMakesRoomForWhoeverComes(t *testing.T) {
	for name, one := range map[string]struct {
		places int
		from   func(n int) string
	}{
		"one address": {mostFromOne, func(int) string { return "192.0.2.1" }},
		"many": {mostGuests, func(n int) string {
			return netip.AddrFrom4([4]byte{198, 51, byte(n >> 8), byte(n)}).String()
		}},
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				house := newHouse(t)
				var lines []net.Conn
				for n := range one.places {
					lines = append(lines, house.comes(one.from(n)))
					time.Sleep(time.Millisecond)
				}
				// The page of the person was the first, and it is the one that speaks.
				if !isInside(lines[0]) {
					t.Fatal("nobody has come yet")
				}
				phone := house.comes(one.from(0))
				if !isInside(phone) {
					t.Fatal("whoever comes last is shut out")
				}
				if !isInside(lines[0]) {
					t.Fatal("a page in use was closed")
				}
				if isInside(lines[1]) || len(house.inside) != one.places {
					t.Fatal("the most silent one is still here", len(house.inside))
				}
			})
		})
	}
}

func TestSomebodyElseWhoAnswersAtOurAddressIsNoAnswer(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		house := newHouse(t)
		var said error
		here := house.atOurDoor(func(context.Context) error {
			io.WriteString(house.comes("192.0.2.1"), "GET /api/hello HTTP/1.1\r\nUser-Agent: "+house.ours+"\r\n\r\n")
			synctest.Wait()
			return said
		})
		elsewhere := house.atOurDoor(func(context.Context) error { return said })
		for _, said = range []error{nil, errBusy} {
			if err := here(t.Context()); err != said || house.isElsewhere.Load() {
				t.Fatal("our own door has answered, and it is not believed:", err)
			}
			if err := elsewhere(t.Context()); whyNot(err) != "refused" || !house.isElsewhere.Load() {
				t.Fatal("somebody else passes for us:", err)
			}
		}
		if said = errors.New("nobody answers"); elsewhere(t.Context()) != said {
			t.Fatal("silence is silence")
		}
	})
}
