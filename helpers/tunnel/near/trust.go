// Package near is the way in through the network at home, for a phone whose owner cannot or does not want to use Tailscale. Nothing of it leaves the flat: this
// Mac listens there itself, only in networks where the person has said so (network.go), and signs for itself, because nobody public signs a name that
// ends with `.local`. Who may come in is decided by the service, as with the address on the internet.
package near

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"errors"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const (
	rootLives = 10 * 365 * 24 * time.Hour
	// Apple takes a certificate for a server only when it lives no longer than 398 days, and one of a root that somebody has added for 825.
	leafLives = 397 * 24 * time.Hour
	renewed   = 30 * 24 * time.Hour
	// The clock of a phone may be a little behind.
	early = 24 * time.Hour
)

// Trust is what a device has to believe once (`root.pem` in the folder, which the service hands out), and what this Mac shows it every time.
type Trust struct {
	Name string
	root *x509.Certificate
	key  *ecdsa.PrivateKey
	leaf tls.Certificate
	// When the leaf has to be another one.
	ends time.Time
}

// Read gives what lies in the folder, and makes what is not there. A root is good for one name only, so with another name all of it is made anew, and
// every device has to believe it once more.
func Read(folder, name string, now time.Time) (*Trust, error) {
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return nil, err
	}
	trust, err := readRoot(folder, name, now)
	if err != nil {
		if trust, err = newRoot(folder, name, now); err != nil {
			return nil, err
		}
	}
	return trust, trust.renew(now)
}

func readRoot(folder, name string, now time.Time) (*Trust, error) {
	pair, err := tls.LoadX509KeyPair(filepath.Join(folder, "root.pem"), filepath.Join(folder, "root.key"))
	if err != nil {
		return nil, err
	}
	key, isOurs := pair.PrivateKey.(*ecdsa.PrivateKey)
	root := pair.Leaf
	if !isOurs || len(root.PermittedDNSDomains) != 1 || root.PermittedDNSDomains[0] != name || now.After(root.NotAfter.Add(-leafLives)) {
		return nil, errors.New("it is for another name, or too old")
	}
	return &Trust{Name: name, root: root, key: key}, nil
}

// newRoot makes a root that can sign for this name and for nothing else in the world. Whoever steals it can pretend to be this Mac at home, but no bank
// and no other machine: every device refuses that, because the limits stand in the root itself and are critical.
func newRoot(folder, name string, now time.Time) (*Trust, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	number, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 126))
	if err != nil {
		return nil, err
	}
	everything := []*net.IPNet{{IP: net.IPv4zero.To4(), Mask: net.CIDRMask(0, 32)}, {IP: net.IPv6zero, Mask: net.CIDRMask(0, 128)}}
	root := &x509.Certificate{
		SerialNumber: number,
		// Under this name it stands among the certificates of a phone, where somebody may look for it in order to throw it away.
		Subject:               pkix.Name{CommonName: "Gorynych, " + name},
		NotBefore:             now.Add(-early),
		NotAfter:              now.Add(rootLives),
		IsCA:                  true,
		BasicConstraintsValid: true,
		MaxPathLenZero:        true,
		KeyUsage:              x509.KeyUsageCertSign,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},

		PermittedDNSDomainsCritical: true,
		PermittedDNSDomains:         []string{name},
		ExcludedIPRanges:            everything,
	}
	signed, err := x509.CreateCertificate(rand.Reader, root, root, &key.PublicKey, key)
	if err != nil {
		return nil, err
	}
	if root, err = x509.ParseCertificate(signed); err != nil {
		return nil, err
	}
	secret, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return nil, err
	}
	// The key first: a certificate without its key would be believed by a phone and be of no use to us.
	if err := keep(folder, "root.key", "PRIVATE KEY", secret); err != nil {
		return nil, err
	}
	return &Trust{Name: name, root: root, key: key}, keep(folder, "root.pem", "CERTIFICATE", signed)
}

func keep(folder, name, kind string, what []byte) error {
	coming := filepath.Join(folder, "."+name)
	if err := os.WriteFile(coming, pem.EncodeToMemory(&pem.Block{Type: kind, Bytes: what}), 0o600); err != nil {
		return err
	}
	return os.Rename(coming, filepath.Join(folder, name))
}

// renew makes the certificate that is shown. It lives only in memory: the root signs another one at every start.
func (t *Trust) renew(now time.Time) error {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	number, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 126))
	if err != nil {
		return err
	}
	leaf := &x509.Certificate{
		SerialNumber: number,
		Subject:      pkix.Name{CommonName: t.Name},
		DNSNames:     []string{t.Name},
		NotBefore:    now.Add(-early),
		NotAfter:     now.Add(leafLives),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	signed, err := x509.CreateCertificate(rand.Reader, leaf, t.root, &key.PublicKey, t.key)
	if err != nil {
		return err
	}
	t.leaf = tls.Certificate{Certificate: [][]byte{signed, t.root.Raw}, PrivateKey: key}
	t.ends = leaf.NotAfter
	return nil
}

// Config is how a line is sealed. A Mac that is never restarted shows another certificate before the last one ends.
func (t *Trust) Config(now func() time.Time) *tls.Config {
	var one sync.Mutex
	return &tls.Config{
		MinVersion: tls.VersionTLS12,
		// Of HTTP/2 one line would carry two hundred questions of a stranger at once, as with the address on the internet.
		NextProtos: []string{"http/1.1"},
		GetCertificate: func(*tls.ClientHelloInfo) (*tls.Certificate, error) {
			one.Lock()
			defer one.Unlock()
			if now().After(t.ends.Add(-renewed)) {
				if err := t.renew(now()); err != nil {
					return nil, err
				}
			}
			shown := t.leaf
			return &shown, nil
		},
	}
}
