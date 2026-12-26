package main

import (
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"os"
	"sync"
)

// seal notices under which certificate the lines to our address are opened, and tells the service whenever it is another one. Two Macs
// compare what each of them has on the line between them (apps/server/src/mac.rs): a program that opens sealed lines on the way shows a
// certificate of its own.
type seal struct {
	sync.Mutex
	last string
	tell func(certificate string)
}

type getCertificate = func(*tls.ClientHelloInfo) (*tls.Certificate, error)

// around tells before the certificate is handed out, so the service knows it before anything can come over that line.
func (s *seal) around(get getCertificate) getCertificate {
	return func(hello *tls.ClientHelloInfo) (*tls.Certificate, error) {
		shown, err := get(hello)
		if err != nil || shown == nil || len(shown.Certificate) == 0 {
			return shown, err
		}
		sum := sha256.Sum256(shown.Certificate[0])
		s.Lock()
		defer s.Unlock()
		if name := base64.RawURLEncoding.EncodeToString(sum[:]); name != s.last {
			s.last = name
			s.tell(name)
		}
		return shown, nil
	}
}

func sayCertificate(certificate string) {
	saying.Lock()
	defer saying.Unlock()
	json.NewEncoder(os.Stdout).Encode(map[string]string{"certificate": certificate})
}
