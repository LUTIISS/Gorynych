package near

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"
)

const name = "the-mac.local"

func made(t *testing.T, folder, name string, now time.Time) *Trust {
	t.Helper()
	trust, err := Read(folder, name, now)
	if err != nil {
		t.Fatal(err)
	}
	return trust
}

// believes is a device that has taken in the root and nothing else.
func believes(trust *Trust, shown []byte, name string, now time.Time) error {
	roots := x509.NewCertPool()
	roots.AddCert(trust.root)
	leaf, err := x509.ParseCertificate(shown)
	if err != nil {
		return err
	}
	_, err = leaf.Verify(x509.VerifyOptions{Roots: roots, DNSName: name, CurrentTime: now, KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}})
	return err
}

func TestADeviceThatHasTakenInTheRootBelievesThisMacAndTheRootStays(t *testing.T) {
	folder, now := t.TempDir(), time.Now()
	first := made(t, folder, name, now)
	if err := believes(first, first.leaf.Certificate[0], name, now); err != nil {
		t.Fatal(err)
	}
	again := made(t, folder, name, now.Add(300*24*time.Hour))
	if !again.root.Equal(first.root) {
		t.Fatal("every device would have to believe another one after each start")
	}
	if err := believes(first, again.leaf.Certificate[0], name, now.Add(300*24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if other := made(t, folder, "another.local", now); other.root.Equal(first.root) {
		t.Fatal("it is good for one name only")
	}
	for _, file := range []string{"root.key", "root.pem"} {
		if about, err := os.Stat(filepath.Join(folder, file)); err != nil || about.Mode().Perm() != 0o600 {
			t.Fatal(file, about, err)
		}
	}
}

// Whoever steals the root may sign with it whatever they like. Nobody believes it for anything but this Mac.
func TestAStolenRootIsOfNoUseForAnybodyElse(t *testing.T) {
	now := time.Now()
	trust := made(t, t.TempDir(), name, now)
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	forged := func(change func(*x509.Certificate)) []byte {
		leaf := &x509.Certificate{SerialNumber: big.NewInt(7), NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour)}
		change(leaf)
		signed, err := x509.CreateCertificate(rand.Reader, leaf, trust.root, &key.PublicKey, trust.key)
		if err != nil {
			t.Fatal(err)
		}
		return signed
	}
	server := []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}
	for what, one := range map[string]struct {
		shown []byte
		name  string
	}{
		"a bank":           {forged(func(leaf *x509.Certificate) { leaf.DNSNames, leaf.ExtKeyUsage = []string{"bank.example"}, server }), "bank.example"},
		"another Mac":      {forged(func(leaf *x509.Certificate) { leaf.DNSNames, leaf.ExtKeyUsage = []string{"other.local"}, server }), "other.local"},
		"a name beside us": {forged(func(leaf *x509.Certificate) { leaf.DNSNames, leaf.ExtKeyUsage = []string{name, "bank.example"}, server }), name},
		"an address": {forged(func(leaf *x509.Certificate) {
			leaf.IPAddresses, leaf.ExtKeyUsage = []net.IP{net.IPv4(1, 1, 1, 1)}, server
		}), "1.1.1.1"},
	} {
		if believes(trust, one.shown, one.name, now) == nil {
			t.Error("believed:", what)
		}
	}
	// Nor may it lend its power to somebody else.
	other := forged(func(leaf *x509.Certificate) {
		leaf.IsCA, leaf.BasicConstraintsValid, leaf.KeyUsage = true, true, x509.KeyUsageCertSign
	})
	between, _ := x509.ParseCertificate(other)
	below := &x509.Certificate{SerialNumber: big.NewInt(8), DNSNames: []string{name}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour), ExtKeyUsage: server}
	signed, _ := x509.CreateCertificate(rand.Reader, below, between, &key.PublicKey, key)
	roots, links := x509.NewCertPool(), x509.NewCertPool()
	roots.AddCert(trust.root)
	links.AddCert(between)
	leaf, _ := x509.ParseCertificate(signed)
	if _, err := leaf.Verify(x509.VerifyOptions{Roots: roots, Intermediates: links, DNSName: name}); err == nil {
		t.Error("believed: a second one under it")
	}
}

func TestWhatIsShownIsAnotherOneBeforeItEnds(t *testing.T) {
	now := time.Now()
	trust := made(t, t.TempDir(), name, now)
	config := trust.Config(func() time.Time { return now })
	shown := func() *tls.Certificate {
		one, err := config.GetCertificate(nil)
		if err != nil {
			t.Fatal(err)
		}
		return one
	}
	first := shown()
	if &shown().Certificate[0][0] != &first.Certificate[0][0] {
		t.Fatal("it is made anew for everybody who comes")
	}
	now = now.Add(leafLives - renewed + time.Hour)
	later := shown()
	if &later.Certificate[0][0] == &first.Certificate[0][0] {
		t.Fatal("it ends while the Mac is on")
	}
	if err := believes(trust, later.Certificate[0], name, now.Add(renewed)); err != nil {
		t.Fatal(err)
	}
}
