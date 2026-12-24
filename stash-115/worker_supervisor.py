#!/usr/bin/env python3
"""Dynamic supervisor for optional stash-115 background workers (profiles: ["workers"]).

Polls unified stash115_config every 3 seconds and starts/stops child worker processes
according to `workers.*_enabled` settings without requiring container restarts.
Strictly disables all workers when `workers.shadow_readonly` is True.
"""

from __future__ import annotations

import logging
import os
import signal
import subprocess
import sys
import time
from typing import Any

import stash115_config


LOG = logging.getLogger("stash-115-worker-supervisor")
APP_DIR = os.path.dirname(os.path.abspath(__file__))

WORKER_SPECS: dict[str, dict[str, Any]] = {
    "jhs_sync": {
        "flag": "jhs_sync_enabled",
        "cmd": [sys.executable, os.path.join(APP_DIR, "jhs_sync.py"), "--daemon"],
    },
    "library_marker": {
        "flag": "library_marker_enabled",
        "cmd": [sys.executable, os.path.join(APP_DIR, "stash_library_marker.py"), "--apply", "--loop"],
    },
    "japanese_crawl": {
        "flag": "japanese_crawl_enabled",
        "cmd": [sys.executable, os.path.join(APP_DIR, "japanese_full_crawl.py")],
    },
    "performer_enrich": {
        "flag": "performer_enrich_enabled",
        "cmd": [sys.executable, os.path.join(APP_DIR, "japanese_performer_enrich.py"), "--daemon"],
    },
}


def _live_pgid_pids(pgid: int, leader_pid: int) -> list[int]:
    """Return non-zombie PIDs remaining in `pgid`, reaping reparented zombies if PID 1."""
    try:
        os.killpg(pgid, 0)
    except ProcessLookupError:
        return []
    except PermissionError:
        pass

    live: list[int] = []
    if not os.path.isdir("/proc"):
        return live
    is_pid1 = os.getpid() == 1
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        pid = int(entry)
        try:
            with open(f"/proc/{pid}/stat", "r", encoding="utf-8") as fh:
                raw = fh.read()
            after_comm = raw.rsplit(")", 1)[1].split()
            state = after_comm[0]
            proc_pgrp = int(after_comm[2])
        except (OSError, IndexError, ValueError):
            continue
        if proc_pgrp != pgid:
            continue
        if state == "Z":
            if is_pid1 and pid != leader_pid:
                try:
                    os.waitpid(pid, os.WNOHANG)
                except ChildProcessError:
                    pass
            continue
        live.append(pid)
    return live


def stop_process(name: str, proc: subprocess.Popen, timeout: float = 10.0) -> None:
    pgid = proc.pid
    if proc.poll() is not None and not _live_pgid_pids(pgid, pgid):
        return

    LOG.info("stopping worker process group %s (pgid=%s)", name, pgid)
    try:
        os.killpg(pgid, signal.SIGTERM)
    except ProcessLookupError:
        return
    except OSError:
        if proc.poll() is None:
            proc.terminate()

    deadline = time.monotonic() + timeout
    if proc.poll() is None:
        try:
            proc.wait(timeout=max(0.1, deadline - time.monotonic()))
        except subprocess.TimeoutExpired:
            pass

    while time.monotonic() < deadline:
        if not _live_pgid_pids(pgid, pgid):
            return
        time.sleep(0.1)

    if _live_pgid_pids(pgid, pgid):
        LOG.warning("killing unresponsive worker process group %s (pgid=%s)", name, pgid)
        try:
            os.killpg(pgid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        except OSError:
            if proc.poll() is None:
                proc.kill()

    if proc.poll() is None:
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            pass
    _live_pgid_pids(pgid, pgid)


def main() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )
    running: dict[str, subprocess.Popen] = {}
    backoff_until: dict[str, float] = {}
    shutting_down = False

    def handle_signal(signum, _frame):
        nonlocal shutting_down
        LOG.info("received signal %s, shutting down workers", signum)
        shutting_down = True

    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)

    LOG.info("worker_supervisor started (state_dir=%s)", stash115_config.state_dir())
    try:
        while not shutting_down:
            cfg = stash115_config.get_config()
            wcfg = cfg.get("workers") or {}
            shadow = bool(wcfg.get("shadow_readonly", False))
            now = time.monotonic()

            for name, spec in WORKER_SPECS.items():
                wanted = (not shadow) and bool(wcfg.get(spec["flag"], False))
                proc = running.get(name)
                if proc is not None and proc.poll() is not None:
                    rc = proc.returncode
                    LOG.warning("worker %s exited with code %s", name, rc)
                    running.pop(name, None)
                    proc = None
                    backoff_until[name] = now + 15.0

                if wanted and proc is None:
                    if now < backoff_until.get(name, 0.0):
                        continue
                    LOG.info("starting worker %s: %s", name, " ".join(spec["cmd"]))
                    running[name] = subprocess.Popen(
                        spec["cmd"],
                        cwd=APP_DIR,
                        start_new_session=True,
                    )
                elif not wanted and proc is not None:
                    stop_process(name, proc)
                    running.pop(name, None)

            time.sleep(3.0)
    finally:
        for name, proc in list(running.items()):
            stop_process(name, proc)
        LOG.info("worker_supervisor exited cleanly")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
