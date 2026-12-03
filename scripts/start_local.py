"""Run both local development servers while the launcher window is open."""
import socket
import subprocess
import sys
import time
import webbrowser
from pathlib import Path
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parents[1]
URL = "http://127.0.0.1:5173"


def main():
    children = []
    try:
        for port in (8000, 5173):
            with socket.socket() as probe:
                try:
                    probe.bind(("127.0.0.1", port))
                except OSError:
                    raise RuntimeError(f"Port {port} is in use. Close the existing server and retry.")

        children.append(subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"],
            cwd=ROOT / "backend",
        ))
        children.append(subprocess.Popen(
            ["node", "node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5173", "--strictPort"],
            cwd=ROOT / "frontend",
        ))
        local = build_opener(ProxyHandler({}))
        deadline = time.monotonic() + 60
        opened = False
        while all(child.poll() is None for child in children):
            if not opened:
                try:
                    with local.open(URL + "/api/v1/health", timeout=1) as response:
                        ready = response.status == 200
                except (URLError, OSError):
                    ready = False
                if ready:
                    print(f"OrderLens is running at {URL}. Press Ctrl+C here to stop.", flush=True)
                    webbrowser.open(URL)
                    opened = True
                elif time.monotonic() >= deadline:
                    raise RuntimeError("The local servers did not become ready within one minute.")
            time.sleep(0.4)
        raise RuntimeError("A local server exited. Check its output above.")
    except KeyboardInterrupt:
        return 0
    except (RuntimeError, OSError) as error:
        print(error, file=sys.stderr)
        return 1
    finally:
        for child in children:
            if child.poll() is None:
                child.terminate()
        for child in children:
            child.wait()


if __name__ == "__main__":
    sys.exit(main())
