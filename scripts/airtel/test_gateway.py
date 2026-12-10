#!/usr/bin/env python3
import base64
import io
import json
import os
import sys
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

sys.path.insert(0, os.path.dirname(__file__))
import gateway


class FakeResponse:
    def __init__(self, payload):
        self.payload = json.dumps(payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, _limit):
        return self.payload


class AirtelGatewayTests(unittest.TestCase):
    def test_v2_get_projects_only_name_and_number(self):
        payload = {
            "status": {"success": True, "result_code": "ESB000010"},
            "data": {
                "first_name": "Example",
                "last_name": "Customer",
                "msisdn": "730000001",
                "id_number": "must-not-leak",
                "dob": "must-not-leak",
            },
        }
        with patch.object(gateway, "airtel_name_request", return_value=FakeResponse(payload)) as call:
            status, result = gateway.lookup_name("730000001", "test-airtel-token")
        request = call.call_args.args[0]
        self.assertEqual(status, 200)
        self.assertEqual(request.full_url, "https://openapi.airtel.co.rw/standard/v2/users/730000001")
        self.assertEqual(request.get_method(), "GET")
        self.assertEqual(request.get_header("X-country"), "RW")
        self.assertEqual(request.get_header("X-currency"), "RWF")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-airtel-token")
        self.assertEqual(result["status"]["success"], True)
        self.assertEqual(result["data"], {
            "first_name": "Example",
            "last_name": "Customer",
            "msisdn": "730000001",
        })
        self.assertNotIn("id_number", json.dumps(result))

    def test_version_is_fixed_to_supported_v1_or_v2_paths(self):
        with patch.object(gateway, "airtel_name_request", return_value=FakeResponse({
            "status": {"success": False},
        })) as call:
            gateway.lookup_name("730000001", "test-airtel-token", "v1")
        self.assertEqual(
            call.call_args.args[0].full_url,
            "https://openapi.airtel.co.rw/standard/v1/users/730000001",
        )

    def test_rejects_unsuccessful_provider_response(self):
        payload = {
            "status": {
                "success": False,
                "code": "403",
                "result_code": "IP_NOT_ALLOWED",
                "status_code": "ROUTER007",
                "message": "Source address not allowlisted",
            },
            "data": {"first_name": "must-not-leak"},
        }
        with patch.object(gateway, "airtel_name_request", return_value=FakeResponse(payload)):
            status, result = gateway.lookup_name("730000001", "test-airtel-token")
        self.assertEqual(status, 502)
        self.assertFalse(result["status"]["success"])
        self.assertEqual(result["status"]["result_code"], "IP_NOT_ALLOWED")
        self.assertEqual(result["status"]["status_code"], "ROUTER007")
        self.assertNotIn("data", result)

    def test_sanitizes_top_level_http_error_without_returning_number(self):
        error = HTTPError(
            gateway.AIRTEL_API + "730000001",
            400,
            "bad request",
            {},
            io.BytesIO(json.dumps({
                "code": 400,
                "message": "Invalid request for 730000001",
                "result_code": "BAD_REQUEST",
            }).encode()),
        )
        with patch.object(gateway, "airtel_name_request", side_effect=error):
            status, result = gateway.lookup_name("730000001", "test-airtel-token")
        self.assertEqual(status, 502)
        self.assertEqual(result["status"]["http_status"], 400)
        self.assertEqual(result["status"]["result_code"], "BAD_REQUEST")
        self.assertNotIn("730000001", json.dumps(result))

    def test_redacts_numbers_and_bearer_tokens_from_provider_errors(self):
        cleaned = gateway.redact_provider_body(b"Request 250730000001 Bearer super-secret-token")
        self.assertNotIn("250730000001", cleaned)
        self.assertNotIn("super-secret-token", cleaned)

    def test_gateway_token_decodes_from_base64_environment(self):
        with patch.dict(os.environ, {
            "AIRTEL_EGRESS_GATEWAY_TOKEN_B64": base64.b64encode(b"test-token").decode()
        }):
            self.assertEqual(gateway.configured_gateway_token(), "test-token")

    def test_invalid_encoded_token_fails_closed(self):
        with patch.dict(os.environ, {"AIRTEL_EGRESS_GATEWAY_TOKEN_B64": "not valid base64!"}):
            self.assertEqual(gateway.configured_gateway_token(), "")

    def test_handler_never_logs_request_data(self):
        self.assertEqual(gateway.Handler.log_message(None, "ignored"), None)


if __name__ == "__main__":
    unittest.main()
