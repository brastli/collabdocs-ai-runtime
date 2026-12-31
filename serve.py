"""Run one isolated demo instance behind the Render HTTPS gateway."""
import signal
import socket
import subprocess
import sys
import time

children = []


def launch(*args):
    children.append(subprocess.Popen(args))


def wait_ready(port):
    for _ in range(150):
        if any(child.poll() is not None for child in children):
            raise RuntimeError("Service exited during startup")
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                return
        except OSError:
            time.sleep(0.2)
    raise RuntimeError(f"Port {port} did not become ready")


def stop(*_):
    raise SystemExit(0)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, stop)
    try:
        launch(sys.executable, "-m", "uvicorn", "api:app", "--host", "127.0.0.1", "--port", "8000")
        wait_ready(8000)
        launch("node", "sync.mjs")
        wait_ready(1234)
        launch("caddy", "run", "--config", "/app/Caddyfile", "--adapter", "caddyfile")
        while all(child.poll() is None for child in children):
            time.sleep(1)
        sys.exit(1)
    finally:
        for child in reversed(children):
            if child.poll() is None:
                child.terminate()
        for child in reversed(children):
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
