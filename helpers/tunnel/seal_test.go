package main

import (
	"crypto/tls"
	"errors"
	"slices"
	"testing"
)

func TestAnotherCertificateIsToldOnceAndBeforeItIsShown(t *testing.T) {
	var told []string
	shown, problem := &tls.Certificate{Certificate: [][]byte{[]byte("first"), []byte("whoever has signed it")}}, error(nil)
	get := (&seal{tell: func(one string) { told = append(told, one) }}).around(
		func(*tls.ClientHelloInfo) (*tls.Certificate, error) { return shown, problem },
	)
	for range 3 {
		if one, err := get(nil); one != shown || err != nil {
			t.Fatal(one, err)
		}
	}
	// The sum of "first", as the other side makes it of what it is shown (apps/server/src/way.rs).
	if !slices.Equal(told, []string{"p5N7ZLjKpY8Dchu2us9ceMsjX-vg5wsbhM2ZVBRhoI4"}) {
		t.Fatal(told)
	}
	shown = &tls.Certificate{Certificate: [][]byte{[]byte("the next one")}}
	if get(nil); len(told) != 2 || told[0] == told[1] {
		t.Fatal(told)
	}
	shown, problem = nil, errors.New("there is none yet")
	if _, err := get(nil); err == nil || len(told) != 2 {
		t.Fatal(err, told)
	}
}
