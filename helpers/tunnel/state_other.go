//go:build !darwin

package main

import (
	"net"
	"time"
)

// Both are known on a Mac only. Elsewhere just the tests run.

func howItIs() (load int, memory pressure) { return 0, 0 }

func giveUpAfter(net.Conn, time.Duration) {}
