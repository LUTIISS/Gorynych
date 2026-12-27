package near

import (
	"encoding/pem"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

// What Apple believes is not what Go believes. This asks the verifier of macOS, which is that of an iPhone as well, and touches no keychain.
func TestAppleBelievesThisMacAndNobodyWhoHasStolenItsRoot(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("only macOS can say it")
	}
	folder, now := t.TempDir(), time.Now()
	trust := made(t, folder, name, now)
	put := func(file string, one []byte) string {
		path := filepath.Join(folder, file)
		if err := os.WriteFile(path, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: one}), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	asks := func(shown, name string) (string, bool) {
		said, err := exec.Command("/usr/bin/security", "verify-cert", "-c", shown, "-r", filepath.Join(folder, "root.pem"), "-p", "ssl", "-n", name, "-L").CombinedOutput()
		return strings.TrimSpace(string(said)), err == nil
	}
	if said, isGood := asks(put("ours.pem", trust.leaf.Certificate[0]), name); !isGood {
		t.Fatal(said)
	}
	stolen := *trust
	stolen.Name = "bank.example"
	if err := stolen.renew(now); err != nil {
		t.Fatal(err)
	}
	if said, isGood := asks(put("forged.pem", stolen.leaf.Certificate[0]), "bank.example"); isGood {
		t.Fatal("it is believed for a bank as well: ", said)
	} else {
		t.Log(said)
	}
}
