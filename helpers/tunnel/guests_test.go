package main

import (
	"errors"
	"io"
	"net"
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
	at   time.Time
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
