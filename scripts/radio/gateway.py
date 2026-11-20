"""Private loopback gateway. Nginx owns TLS; the app owns all entitlements."""
import base64
import http.client
import http.server
import json
import socket
import threading
import time
import os
import urllib.parse
import urllib.request
import urllib.error

AUTH = "https://monetix.it/api/radio/icecast/auth"
STATIONS = {
    "bb-kigali-fm": ("http://127.0.0.1:8000/live.mp3", "/live.mp3"),
    "efm-tanzania": ("https://cast1.my-control-panel.com/proxy/efm/efm", "/efm.mp3"),
}
SLOTS = threading.BoundedSemaphore(100)


def authorize(proof, mount, continuation=False, timeout=5):
    body = urllib.parse.urlencode(dict(action="listener_add", mount=mount,
                                      user="monetix", pass_=proof)).replace("pass_=", "pass=")
    req = urllib.request.Request(AUTH + ("?continuation=true" if continuation else ""),
                                 data=body.encode(), method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            if res.status != 200 or res.headers.get("Icecast-Auth-User") != "1":
                return 0
            seconds = int(res.headers.get("Icecast-Auth-Timelimit", "0"))
            return max(0, seconds)
    except urllib.error.HTTPError as error:
        if error.code in (401, 403):
            return False
        raise


def watch_permission(check, stop, terminate, deadline, now=time.monotonic, on_verified=lambda _: None):
    """Only established streams get bounded network retries; never extend expiry."""
    last_verified = now()
    on_verified(min(deadline, last_verified + 20))
    delay = 7
    while not stop.is_set():
        remaining = min(deadline, last_verified + 20) - now()
        if remaining <= 0:
            terminate("entitlement_expired" if now() >= deadline else "authorization_unavailable")
            return
        if stop.wait(min(delay, remaining)):
            return
        remaining = min(deadline, last_verified + 20) - now()
        if remaining <= 0:
            continue
        try:
            seconds = check(timeout=min(5, remaining))
        except Exception:
            delay = 1
            continue
        if not seconds:
            terminate("authorization_denied")
            return
        last_verified = now()
        deadline = min(deadline, last_verified + seconds)
        on_verified(min(deadline, last_verified + 20))
        delay = 7


class Gateway(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def log_message(self, *_):
        pass  # Never log proof-bearing request URLs.

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if url.path == "/health":
            try:
                with urllib.request.urlopen(AUTH, timeout=3) as res:
                    ready = json.load(res).get("directStreamProtocol") == 1
                # Never advertise cutover readiness if origin protection is absent.
                try:
                    with urllib.request.urlopen(STATIONS["bb-kigali-fm"][0], timeout=3):
                        ready = False
                except urllib.error.HTTPError as error:
                    ready = ready and error.code in (401, 403)
            except Exception:
                ready = False
            self.send_response(200 if ready else 503)
            self.end_headers()
            self.wfile.write(json.dumps({"ready": ready}).encode())
            return
        slug = url.path.removeprefix("/stream/")
        proof = urllib.parse.parse_qs(url.query).get("proof", [""])[0]
        if slug not in STATIONS or len(proof) > 2048 or not proof:
            self.send_error(403)
            return
        if not SLOTS.acquire(blocking=False):
            self.send_error(503)
            return
        source = None
        stop = threading.Event()
        termination_lock = threading.Lock()
        started = False
        beginning = time.monotonic()
        reason = "origin_ended"
        sent = 0
        operation = "admission"
        try:
            target, mount = STATIONS[slug]
            # B&B admission happens inside Icecast, consuming the nonce exactly once.
            # The external EFM origin has no app-aware authorization.
            if slug == "efm-tanzania" and not authorize(proof, mount):
                reason = "admission_denied"
                self.send_error(403)
                return
            parsed = urllib.parse.urlsplit(target)
            cls = http.client.HTTPSConnection if parsed.scheme == "https" else http.client.HTTPConnection
            source = cls(parsed.hostname, parsed.port, timeout=12)
            headers = {"Accept": "audio/mpeg", "User-Agent": "Monetix-Secure-Radio/1"}
            if slug == "bb-kigali-fm":
                headers["Authorization"] = "Basic " + base64.b64encode(("monetix:" + proof).encode()).decode()
            source.request("GET", parsed.path, headers=headers)
            upstream_socket = source.sock
            audio = source.getresponse()
            if audio.status != 200:
                reason = "origin_rejected"
                self.send_error(403 if audio.status in (401, 403) else 503)
                return
            seconds = authorize(proof, mount, True)
            if not seconds:
                reason = "admission_denied"
                self.send_error(403)
                return
            deadline = time.monotonic() + seconds
            permission = {"until": min(deadline, time.monotonic() + 20)}

            def terminate(cause):
                nonlocal reason
                with termination_lock:
                    if stop.is_set():
                        return
                    reason = cause
                    stop.set()
                    if upstream_socket:
                        try:
                            upstream_socket.shutdown(socket.SHUT_RDWR)
                        except OSError:
                            pass

            threading.Thread(target=watch_permission, args=(
                lambda **kw: authorize(proof, mount, True, **kw), stop, terminate, deadline),
                kwargs={"on_verified": lambda until: permission.update(until=until)},
                daemon=True).start()
            self.connection.settimeout(15)
            self.send_response(200)
            self.send_header("Content-Type", "audio/mpeg")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Accept-Ranges", "none")
            self.end_headers()
            started = True
            while not stop.is_set():
                operation = "origin_read"
                chunk = audio.read1(8192)
                if not chunk:
                    break
                if time.monotonic() >= permission["until"]:
                    terminate("entitlement_expired" if time.monotonic() >= deadline else "authorization_unavailable")
                    break
                operation = "client_write"
                self.wfile.write(chunk)
                self.wfile.flush()
                sent += len(chunk)
        except Exception as error:
            if reason == "origin_ended":
                reason = "client_closed" if isinstance(error, (BrokenPipeError, ConnectionResetError)) else "transport_failure"
            if not started:
                try:
                    self.send_error(503)
                except OSError:
                    pass
        finally:
            stop.set()
            if source:
                source.close()
            SLOTS.release()
            print(json.dumps({"event": "radio_stream_closed", "station": slug,
                              "reason": reason, "seconds": round(time.monotonic()-beginning, 2),
                              "bytes": sent, "operation": operation}), flush=True)


if __name__ == "__main__":
    http.server.ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("RADIO_GATEWAY_PORT", "8099"))), Gateway).serve_forever()
