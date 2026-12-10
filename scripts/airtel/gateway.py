#!/usr/bin/env python3
"""Authenticated Airtel Rwanda name-enquiry relay; no payment operations."""

import base64
import hmac
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.request import Request, ProxyHandler, build_opener


HOST = "127.0.0.1"
PORT = 8121
AIRTEL_API = "https://openapi.airtel.co.rw/standard/{version}/users/"
PHONE_PATTERN = re.compile(r"^7[23]\d{7}$")
MAX_BODY_BYTES = 2048


def configured_gateway_token():
    encoded = os.environ.get("AIRTEL_EGRESS_GATEWAY_TOKEN_B64", "")
    if not encoded:
        return ""
    try:
        return base64.b64decode(encoded, validate=True).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return ""


def respond_json(handler, status, payload):
    encoded = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(encoded)))
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("X-Content-Type-Options", "nosniff")
    handler.end_headers()
    handler.wfile.write(encoded)


def airtel_name_request(request):
    # Force a direct outbound connection from the VPS rather than inheriting a proxy.
    opener = build_opener(ProxyHandler({}))
    return opener.open(request, timeout=12)


def provider_status(status, http_status=None):
    result = {"success": False}
    if http_status is not None:
        result["http_status"] = http_status
    if isinstance(status, dict):
        for key in ("code", "result_code", "status_code", "message", "response_code"):
            value = status.get(key)
            if isinstance(value, (str, int)):
                safe = re.sub(r"[\x00-\x1f\x7f]", " ", str(value)).strip()
                if key == "message":
                    safe = re.sub(r"\d", "*", safe)
                if safe:
                    result[key] = safe[:180]
    return result


def redact_provider_body(raw):
    text = raw.decode("utf-8", "replace")
    text = re.sub(r"(?i)bearer\s+\S+", "Bearer [redacted]", text)
    text = re.sub(r"\d", "*", text)
    return re.sub(r"[\x00-\x1f\x7f]", " ", text).strip()[:180]


def lookup_name(msisdn, access_token, api_version="v2"):
    request = Request(
        AIRTEL_API.format(version=api_version) + msisdn,
        headers={
            "Accept": "*/*",
            "X-Country": "RW",
            "X-Currency": "RWF",
            "Authorization": "Bearer " + access_token,
        },
        method="GET",
    )
    try:
        with airtel_name_request(request) as response:
            payload = json.loads(response.read(65536))
    except HTTPError as error:
        try:
            error_body = error.read(8192)
        except OSError:
            error_body = b""
        try:
            payload = json.loads(error_body)
        except ValueError:
            payload = {}
        if not isinstance(payload, dict):
            payload = {}
        status = payload.get("status") if isinstance(payload, dict) else None
        if not isinstance(status, dict) and isinstance(payload, dict):
            status = payload
        diagnostic = provider_status(status, error.code)
        diagnostic["body_bytes"] = len(error_body)
        if error_body:
            safe_message = redact_provider_body(error_body)
            if safe_message:
                diagnostic["upstream_response"] = safe_message
        return 502, {"status": diagnostic}
    except (URLError, TimeoutError, OSError, ValueError):
        return 502, {"status": provider_status(None)}

    status = payload.get("status") if isinstance(payload, dict) else None
    if not isinstance(status, dict) and isinstance(payload, dict):
        status = payload
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(status, dict) or status.get("success") is not True or not isinstance(data, dict):
        return 502, {"status": provider_status(status)}

    # Project only fields needed to confirm the recipient. Never forward full KYC data.
    first_name = data.get("first_name") if isinstance(data.get("first_name"), str) else ""
    last_name = data.get("last_name") if isinstance(data.get("last_name"), str) else ""
    returned_msisdn = data.get("msisdn") if isinstance(data.get("msisdn"), str) else ""
    if not (first_name.strip() or last_name.strip()):
        return 502, {"status": provider_status(status)}
    return 200, {
        "status": {"success": True},
        "data": {
            "first_name": first_name,
            "last_name": last_name,
            "msisdn": returned_msisdn,
        },
    }


class Handler(BaseHTTPRequestHandler):
    server_version = ""
    sys_version = ""

    def log_message(self, _format, *_args):
        # Requests include phone numbers and bearer tokens; do not write access logs.
        return

    def do_GET(self):
        if self.path == "/health":
            respond_json(self, 200, {"status": "ok"})
            return
        respond_json(self, 404, {"error": "not_found"})

    def do_POST(self):
        if self.path != "/verify":
            respond_json(self, 404, {"error": "not_found"})
            return

        expected = configured_gateway_token()
        supplied = self.headers.get("Authorization", "")
        if not expected or not hmac.compare_digest(supplied, "Bearer " + expected):
            respond_json(self, 401, {"error": "unauthorized"})
            return

        length = self.headers.get("Content-Length", "")
        if not length.isdigit() or int(length) < 1 or int(length) > MAX_BODY_BYTES:
            respond_json(self, 400, {"error": "invalid_request"})
            return
        try:
            request_body = json.loads(self.rfile.read(int(length)))
        except (ValueError, UnicodeDecodeError):
            respond_json(self, 400, {"error": "invalid_request"})
            return

        msisdn = request_body.get("msisdn") if isinstance(request_body, dict) else None
        api_version = request_body.get("api_version", "v2") if isinstance(request_body, dict) else None
        airtel_token = self.headers.get("X-Airtel-Access-Token", "")
        if (not isinstance(msisdn, str) or not PHONE_PATTERN.fullmatch(msisdn) or
                api_version not in ("v1", "v2") or not airtel_token):
            respond_json(self, 400, {"error": "invalid_request"})
            return

        status, payload = lookup_name(msisdn, airtel_token, api_version)
        respond_json(self, status, payload)


if __name__ == "__main__":
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
