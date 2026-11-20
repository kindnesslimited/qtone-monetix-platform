import io
import unittest
from unittest.mock import patch, MagicMock
import urllib.error
import threading
import time
import http.client
import gateway


class AuthorizationTests(unittest.TestCase):
    def run_watch(self, check, deadline=100):
        clock = [0]
        class Stop:
            def is_set(self): return False
            def wait(self, delay):
                clock[0] += delay
                return False
        ended = []
        gateway.watch_permission(lambda **kw: check(clock, **kw), Stop(),
                                 ended.append, deadline, now=lambda: clock[0])
        return ended, clock[0]

    def test_transient_check_failure_recovers_without_disconnect(self):
        calls = []
        def check(clock, timeout):
            calls.append(clock[0])
            if len(calls) == 1:
                clock[0] += timeout
                raise TimeoutError()
            return 100
        ended, at = self.run_watch(check, 40)
        self.assertEqual(ended, ["entitlement_expired"])
        self.assertEqual(at, 40)
        self.assertGreater(len(calls), 2)

    def test_explicit_revocation_stops_without_grace(self):
        ended, at = self.run_watch(lambda clock, timeout: 0)
        self.assertEqual(ended, ["authorization_denied"])
        self.assertEqual(at, 7)

    def test_persistent_network_failure_has_twenty_second_bound(self):
        def unavailable(clock, timeout):
            clock[0] += timeout
            raise TimeoutError()
        ended, at = self.run_watch(unavailable)
        self.assertEqual(ended, ["authorization_unavailable"])
        self.assertEqual(at, 20)

    def test_network_retry_never_extends_entitlement_expiry(self):
        def unavailable(clock, timeout):
            clock[0] += timeout
            raise TimeoutError()
        ended, at = self.run_watch(unavailable, 10)
        self.assertEqual(ended, ["entitlement_expired"])
        self.assertEqual(at, 10)

    def test_active_stream_closes_at_entitlement_deadline(self):
        real_connection = http.client.HTTPConnection
        source = MagicMock()
        response = source.getresponse.return_value
        response.status = 200
        response.read1.side_effect = lambda _: (time.sleep(0.025) or b"audio")
        def connection(host, port=None, **kwargs):
            return source if port == 8000 else real_connection(host, port, **kwargs)
        server = gateway.http.server.ThreadingHTTPServer(("127.0.0.1", 0), gateway.Gateway)
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
        thread.start()
        try:
            with patch("http.client.HTTPConnection", side_effect=connection), patch.object(gateway, "authorize", return_value=1):
                client = real_connection("127.0.0.1", server.server_port, timeout=3)
                start = time.monotonic()
                client.request("GET", "/stream/bb-kigali-fm?proof=test")
                result = client.getresponse()
                self.assertEqual(result.status, 200)
                self.assertTrue(result.read())
                elapsed = time.monotonic() - start
                self.assertGreaterEqual(elapsed, 0.8)
                self.assertLess(elapsed, 3)
                source.sock.shutdown.assert_called_once()
                client.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_recheck_cannot_be_mistaken_for_admission(self):
        response = MagicMock()
        response.__enter__.return_value = response
        response.status = 200
        response.headers = {"Icecast-Auth-User": "1", "Icecast-Auth-Timelimit": "90"}
        with patch("urllib.request.urlopen", return_value=response) as request:
            self.assertTrue(gateway.authorize("signed-proof", "/live.mp3"))
            self.assertEqual(request.call_args.args[0].full_url, gateway.AUTH)
            self.assertTrue(gateway.authorize("signed-proof", "/live.mp3", True))
            self.assertEqual(request.call_args.args[0].full_url, gateway.AUTH + "?continuation=true")

    def test_missing_authorization_header_is_denied(self):
        response = MagicMock()
        response.__enter__.return_value = response
        response.status = 200
        response.headers = {}
        with patch("urllib.request.urlopen", return_value=response):
            self.assertFalse(gateway.authorize("signed-proof", "/live.mp3"))

    def test_revoked_or_expired_is_denied(self):
        with patch("urllib.request.urlopen", side_effect=urllib.error.HTTPError(
                gateway.AUTH, 403, "denied", {}, io.BytesIO())):
            self.assertFalse(gateway.authorize("signed-proof", "/live.mp3", True))

    def test_network_failure_is_not_authorization(self):
        with patch("urllib.request.urlopen", side_effect=TimeoutError()):
            with self.assertRaises(TimeoutError):
                gateway.authorize("signed-proof", "/live.mp3", True)


if __name__ == "__main__":
    unittest.main()
