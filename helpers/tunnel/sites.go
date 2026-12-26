package main

import (
	"crypto/tls"
	"encoding/json"
	"net"
	"os"
	"sync"
)

// portOfSites is the second port of our address. Funnel has three of them: 443, this one and 10000.
const portOfSites = ":8443"

// sites is the door behind that port. It leads to a site that runs on this Mac and that somebody wants to see on a phone (apps/server/src/sites.rs), and
// it is there only as long as the service wants it: what nobody looks at needs no door.
type sites struct {
	sync.Mutex
	open func() (net.Listener, error)
	lead func(net.Conn)
	now  net.Listener
}

func (s *sites) turn(on bool) error {
	s.Lock()
	defer s.Unlock()
	switch {
	case on == (s.now != nil):
		return nil
	case !on:
		s.now.Close()
		s.now = nil
		return nil
	}
	door, err := s.open()
	if err != nil {
		return err
	}
	s.now = door
	go s.takeFrom(door)
	return nil
}

func (s *sites) takeFrom(door net.Listener) {
	for {
		line, err := door.Accept()
		if err != nil {
			break
		}
		go s.lead(line)
	}
	// The way was lost, or somebody has closed it. The next wish opens another.
	s.Lock()
	defer s.Unlock()
	if s.now == door {
		s.now = nil
	}
}

// oneLineForAll lets a browser ask for everything over one line. The server of a site in the making hands out hundreds of small files, and every
// one of them goes around half the world.
func oneLineForAll(sealed *tls.Config) *tls.Config {
	sealed = sealed.Clone()
	sealed.NextProtos = []string{"h2", "http/1.1"}
	return sealed
}

func saySites(isOpen bool, problem error) {
	said := struct {
		Sites   bool   `json:"sites"`
		Problem string `json:"problem,omitempty"`
	}{Sites: isOpen && problem == nil}
	if problem != nil {
		said.Problem = problem.Error()
	}
	saying.Lock()
	defer saying.Unlock()
	json.NewEncoder(os.Stdout).Encode(said)
}
