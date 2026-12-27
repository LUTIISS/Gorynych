#!/usr/bin/env python3
"""A VPN that leads nowhere, for try.sh: a tunnel of macOS, as every VPN makes one, with the ways that are named behind it.

Whoever comes through it to one of these addresses finds somebody who answers: a door that opens and closes again, an echo for what comes without
a line. So it can be told apart whether something went through the tunnel, past it, or nowhere. It ends as a VPN that falls does: with a signal,
and the tunnel is gone together with all its ways. For root, and only on a Mac that is thrown away.
"""

import os
import signal
import socket
import struct
import subprocess
import sys

IFNAME = 2
FIN, SYN, RST, ACK = 1, 2, 4, 16


def checksum(data):
    if len(data) % 2:
        data += b"\0"
    total = sum(struct.unpack(f"!{len(data) // 2}H", data))
    while total >> 16:
        total = (total & 0xFFFF) + (total >> 16)
    return ~total & 0xFFFF


def packet(kind, source, target, body):
    head = struct.pack("!BBHHHBBH4s4s", 0x45, 0, 20 + len(body), 0, 0, 64, kind, 0, source, target)
    return head[:10] + struct.pack("!H", checksum(head)) + head[12:] + body


def with_sum(kind, source, target, body, at):
    total = checksum(source + target + struct.pack("!BBH", 0, kind, len(body)) + body)
    return body[:at] + struct.pack("!H", total or 0xFFFF) + body[at + 2 :]


def answer(came):
    """What somebody behind the tunnel would say to it, or nothing."""
    if came[0] >> 4 != 4:
        return None
    start = (came[0] & 15) * 4
    kind, source, target = came[9], came[12:16], came[16:20]
    body = came[start : struct.unpack("!H", came[2:4])[0]]
    if kind == 1 and body[0] == 8:
        back = b"\0\0\0\0" + body[4:]
        return packet(1, target, source, back[:2] + struct.pack("!H", checksum(back)) + back[4:])
    if kind == 17:
        one, other = struct.unpack("!HH", body[:4])
        back = struct.pack("!HHHH", other, one, len(body), 0) + body[8:]
        return packet(17, target, source, with_sum(17, target, source, back, 6))
    if kind == 6:
        one, other, number, wanted, rest = struct.unpack("!HHIIH", body[:14])
        words = len(body) - (rest >> 12) * 4
        if rest & RST or not (rest & (SYN | FIN) or words):
            return None
        flags, own = (SYN | ACK, 1000) if rest & SYN else (RST | ACK, wanted)
        heard = (number + words + (1 if rest & (SYN | FIN) else 0)) & 0xFFFFFFFF
        back = struct.pack("!HHIIHHHH", other, one, own, heard, 5 << 12 | flags, 65535, 0, 0)
        return packet(6, target, source, with_sum(6, target, source, back, 16))
    return None


def main():
    door = socket.socket(socket.PF_SYSTEM, socket.SOCK_DGRAM, socket.SYSPROTO_CONTROL)
    door.connect("com.apple.net.utun_control")
    name = door.getsockopt(socket.SYSPROTO_CONTROL, IFNAME, 64).split(b"\0")[0].decode()
    subprocess.run(["ifconfig", name, "10.99.0.2", "10.99.0.1", "mtu", "1400", "up"], check=True)
    for way in sys.argv[1:]:
        subprocess.run(["route", "-q", "-n", "add", "-net", way, "-interface", name], check=True, stdout=subprocess.DEVNULL)
    signal.signal(signal.SIGTERM, lambda *_: os._exit(0))
    print(name, flush=True)
    while True:
        frame = door.recv(65536)
        back = answer(frame[4:])
        if back:
            door.send(frame[:4] + back)


main()
