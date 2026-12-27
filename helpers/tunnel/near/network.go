package near

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
)

// Network is one that this Mac is in by Wi-Fi or by a cable.
type Network struct {
	// Which one it is, told by its router. macOS gives the name of a Wi-Fi only to whoever may know the place of the Mac, and another café may have the same name.
	Router string
	// Where this Mac is in it, and who else is.
	Here   netip.Addr
	Within netip.Prefix
}

// A router is known by its hardware. The number itself is nobody's business, so only this is kept.
func routerOf(hardware net.HardwareAddr) string {
	sum := sha256.Sum256(append([]byte("a router of a home: "), hardware...))
	return hex.EncodeToString(sum[:8])
}

// isPrivate is a network that begins behind a router. One with public addresses is no home, and there every neighbour of the provider would come to the door.
func isPrivate(here netip.Addr) bool {
	return here.Is4() && (here.IsPrivate() || here.IsLinkLocalUnicast())
}

// homes are the networks in which the person has said that the door may be open.
type homes struct {
	file  string
	known []string
}

func readHomes(folder string) *homes {
	h := &homes{file: filepath.Join(folder, "homes.json")}
	if said, err := os.ReadFile(h.file); err == nil {
		json.Unmarshal(said, &h.known)
	}
	return h
}

func (h *homes) has(one Network) bool { return slices.Contains(h.known, one.Router) }

func (h *homes) add(all []Network) error {
	for _, one := range all {
		if !h.has(one) {
			h.known = append(h.known, one.Router)
		}
	}
	said, err := json.Marshal(h.known)
	if err != nil {
		return err
	}
	return os.WriteFile(h.file, said, 0o600)
}
