package near

import (
	"net"
	"net/netip"

	"golang.org/x/net/route"
	"golang.org/x/sys/unix"
)

// Networks looks into the tables of macOS. A VPN has the way to the whole internet in its hand, and the network at home is still there beside it: macOS keeps a
// way out for every network card of its own.
func Networks() ([]Network, error) {
	ways, err := read(unix.NET_RT_DUMP, 0)
	if err != nil {
		return nil, err
	}
	cards, err := read(unix.NET_RT_FLAGS, unix.RTF_LLINFO)
	if err != nil {
		return nil, err
	}
	hardware := map[place]net.HardwareAddr{}
	for _, one := range cards {
		there, isThere := address(one, unix.RTAX_DST)
		if link, isLink := part(one, unix.RTAX_GATEWAY).(*route.LinkAddr); isLink && isThere && len(link.Addr) == 6 {
			hardware[place{one.Index, there}] = link.Addr
		}
	}
	var found []Network
	seen := map[int]bool{}
	for _, one := range ways {
		to, isThere := address(one, unix.RTAX_DST)
		router, hasRouter := address(one, unix.RTAX_GATEWAY)
		if !isThere || !hasRouter || !to.IsUnspecified() || one.Flags&unix.RTF_GATEWAY == 0 || seen[one.Index] {
			continue
		}
		its, isKnown := hardware[place{one.Index, router}]
		here, isHere := hereOn(one.Index)
		if !isKnown || !isHere {
			continue
		}
		seen[one.Index] = true
		found = append(found, Network{Router: routerOf(its), Here: here.Addr(), Within: here.Masked()})
	}
	return found, nil
}

type place struct {
	card int
	at   netip.Addr
}

func read(kind, flags int) ([]*route.RouteMessage, error) {
	raw, err := route.FetchRIB(unix.AF_INET, route.RIBType(kind), flags)
	if err != nil {
		return nil, err
	}
	all, err := route.ParseRIB(route.RIBType(kind), raw)
	if err != nil {
		return nil, err
	}
	var ways []*route.RouteMessage
	for _, one := range all {
		if way, isWay := one.(*route.RouteMessage); isWay {
			ways = append(ways, way)
		}
	}
	return ways, nil
}

func part(one *route.RouteMessage, at int) route.Addr {
	if at >= len(one.Addrs) {
		return nil
	}
	return one.Addrs[at]
}

func address(one *route.RouteMessage, at int) (netip.Addr, bool) {
	is4, ok := part(one, at).(*route.Inet4Addr)
	if !ok {
		return netip.Addr{}, false
	}
	return netip.AddrFrom4(is4.IP), true
}

// hereOn is where this Mac is on a card that others are on as well: a tunnel has only one end there.
func hereOn(card int) (netip.Prefix, bool) {
	its, err := net.InterfaceByIndex(card)
	if err != nil || its.Flags&net.FlagUp == 0 || its.Flags&net.FlagBroadcast == 0 || its.Flags&net.FlagPointToPoint != 0 {
		return netip.Prefix{}, false
	}
	all, err := its.Addrs()
	if err != nil {
		return netip.Prefix{}, false
	}
	for _, one := range all {
		if here, err := netip.ParsePrefix(one.String()); err == nil && isPrivate(here.Addr()) {
			return here, true
		}
	}
	return netip.Prefix{}, false
}
