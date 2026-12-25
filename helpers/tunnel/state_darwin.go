package main

import (
	"encoding/binary"
	"net"
	"time"

	"golang.org/x/sys/unix"
)

// giveUpAfter says how long macOS sends the same again when nobody confirms it. By itself it goes on for many minutes.
func giveUpAfter(line net.Conn, long time.Duration) {
	raw, err := line.(*net.TCPConn).SyscallConn()
	if err != nil {
		return
	}
	raw.Control(func(socket uintptr) {
		unix.SetsockoptInt(int(socket), unix.IPPROTO_TCP, unix.TCP_RXT_CONNDROPTIME, int(long/time.Second))
	})
}

// howItIs asks macOS how many programs want to work at once, and about its memory.
func howItIs() (load int, memory pressure) {
	level, err := unix.SysctlUint32("kern.memorystatus_vm_pressure_level")
	if err == nil {
		memory = pressure(level)
	}
	// Three numbers of 4 bytes, and at 16 what they have to be divided by.
	raw, err := unix.SysctlRaw("vm.loadavg")
	if err == nil && len(raw) >= 24 {
		load = int(uint64(binary.LittleEndian.Uint32(raw)) / max(binary.LittleEndian.Uint64(raw[16:]), 1))
	}
	return load, memory
}
