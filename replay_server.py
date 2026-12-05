#!/usr/bin/env python3
"""Replay the recorded sensor feed as if it were live.

    python3 replay_server.py [--speed 1] [--port 8700] [--start-at 0]

GET http://127.0.0.1:8700/stream returns newline-delimited messages, exactly as the sensors
sent them, at the pace they arrived. The feed is *live*: the replay clock starts when the first
client connects, and a client that connects later (or reconnects) gets messages from the current
position onwards - what it missed while away is gone, as with a real sensor.

GET /status returns the replay position as JSON.

Python 3.9+, standard library only.
"""
from __future__ import annotations

import argparse
import bisect
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent


class Feed:
    def __init__(self, path: Path, speed: float, start_at: float):
        self.arrivals, self.lines = [], []
        with open(path, "rb") as f:
            for raw in f:
                a, _, line = raw.rstrip(b"\n").partition(b"\t")
                self.arrivals.append(float(a))
                self.lines.append(line + b"\n")
        self.speed, self.start_at = speed, start_at
        self.started: float | None = None
        self.lock = threading.Lock()

    def position(self) -> float:
        """Replay time (seconds since the start of the recording)."""
        with self.lock:
            if self.started is None:
                self.started = time.monotonic()
                print(f"replay clock started (speed {self.speed}x, from {self.start_at:.0f} s)", flush=True)
            return self.start_at + (time.monotonic() - self.started) * self.speed

    @property
    def end(self) -> float:
        return self.arrivals[-1]


class Handler(BaseHTTPRequestHandler):
    feed: Feed

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args), flush=True)

    def do_GET(self):
        if self.path == "/status":
            body = json.dumps({"position_s": round(self.feed.position(), 3), "end_s": self.feed.end,
                               "speed": self.feed.speed}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path.split("?")[0] != "/stream":
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        feed = self.feed
        i = bisect.bisect_right(feed.arrivals, feed.position())
        try:
            while i < len(feed.lines):
                now = feed.position()
                j = bisect.bisect_right(feed.arrivals, now, lo=i)
                if j > i:
                    self.wfile.write(b"".join(feed.lines[i:j]))
                    self.wfile.flush()
                    i = j
                time.sleep(0.02)
        except (BrokenPipeError, ConnectionResetError):
            return
        print("replay finished", flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--file", type=Path, default=HERE / "data" / "replay.txt")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8700)
    ap.add_argument("--speed", type=float, default=1.0, help="playback speed, e.g. 10 for a load test")
    ap.add_argument("--start-at", type=float, default=0.0, help="start this many seconds into the recording")
    args = ap.parse_args()
    if args.speed <= 0:
        ap.error("--speed must be positive")
    Handler.feed = Feed(args.file, args.speed, args.start_at)
    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    srv.daemon_threads = True
    print(f"serving {len(Handler.feed.lines)} messages on http://{args.host}:{args.port}/stream "
          f"(clock starts on first connection)", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
