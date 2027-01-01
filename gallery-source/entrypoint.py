#!/usr/bin/env python3
"""Container entrypoint: ensures bind-mounted state/gallery directories are writable, then drops root to uid=10001."""

import os
import pwd
import runpy
import sys


def main():
    if len(sys.argv) < 2:
        print("Usage: entrypoint.py <script.py> [args...]", file=sys.stderr)
        sys.exit(2)

    pw = pwd.getpwnam("gallery")
    dirs = (
        os.environ.get("GALLERY_STATE_DIR", "/app/state"),
        os.environ.get("GALLERY_HOST_ROOT", "/data/galleries"),
    )
    for d in dirs:
        if not d:
            continue
        os.makedirs(d, exist_ok=True)
        if os.geteuid() == 0:
            try:
                os.chown(d, pw.pw_uid, pw.pw_gid)
            except OSError:
                pass
            for sub in ("covers", "everia", "pornpics"):
                sp = os.path.join(d, sub)
                if os.path.isdir(sp):
                    try:
                        os.chown(sp, pw.pw_uid, pw.pw_gid)
                    except OSError:
                        pass

    if os.geteuid() == 0:
        os.setgroups([])
        os.setgid(pw.pw_gid)
        os.setuid(pw.pw_uid)

    sys.argv = sys.argv[1:]
    runpy.run_path(sys.argv[0], run_name="__main__")


if __name__ == "__main__":
    main()
