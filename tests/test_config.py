"""Offline regression checks. No real D-ID, AWS or Flask credentials required."""
import os
import runpy
import secrets
import unittest
from pathlib import Path
from unittest.mock import patch, Mock

import requests

ROOT = Path(__file__).resolve().parents[1]


class SecurityTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {"FLASK_SECRET_KEY": secrets.token_hex(32)})
        self.env.start()
        self.addCleanup(self.env.stop)
        os.environ.pop("DID_API_KEY", None)
        # The application constructs its DynamoDB resource at module import.
        with patch("boto3.resource"):
            import app
        self.module = app
        self.client = app.app.test_client()
        for method in ("get", "post"):
            mock = patch("requests." + method)
            setattr(self, method, mock.start())
            self.addCleanup(mock.stop)
        pause = patch("time.sleep")
        pause.start()
        self.addCleanup(pause.stop)

    def test_missing_or_short_session_secret_stops_startup(self):
        for value in ("", "too-short", " " * 60):
            os.environ["FLASK_SECRET_KEY"] = value
            with patch("boto3.resource"), self.assertRaisesRegex(RuntimeError, "FLASK_SECRET_KEY"):
                runpy.run_path(str(ROOT / "app.py"))

    def test_session_config(self):
        self.assertFalse(self.module.app.debug)
        self.assertTrue(self.module.app.config["SESSION_COOKIE_HTTPONLY"])
        self.assertEqual(self.module.app.config["SESSION_COOKIE_SAMESITE"], "Lax")

    def question(self):
        with self.client.session_transaction() as state:
            state["hr_questions"] = [{"題目內容": "請自我介紹"}]
        response = self.client.get("/hr_question")
        self.assertEqual(response.status_code, 200)
        self.assertIn("請自我介紹", response.get_data(as_text=True))
        return response.get_data(as_text=True)

    def test_text_only_needs_no_provider(self):
        self.assertNotIn("<video", self.question())
        self.post.assert_not_called()
        self.get.assert_not_called()

    def test_new_key_is_used_only_for_provider_requests(self):
        key = secrets.token_hex(24)
        os.environ["DID_API_KEY"] = key
        self.post.return_value = Mock(status_code=201, **{"json.return_value": {"id": "tlk_1"}})
        self.get.return_value = Mock(status_code=200, **{"json.return_value": {
            "status": "done", "result_url": "https://example.org/test.mp4"}})
        page = self.question()
        self.assertIn("https://example.org/test.mp4", page)
        self.assertNotIn(key, page)
        for mock in (self.get, self.post):
            args, options = mock.call_args
            self.assertTrue(args[0].startswith("https://api.d-id.com/talks"))
            self.assertFalse(options["allow_redirects"])
            self.assertIn("timeout", options)
            self.assertTrue(options["headers"]["Authorization"] == "Basic " + key)

    def test_redirect_and_malformed_job_are_not_followed(self):
        os.environ["DID_API_KEY"] = secrets.token_hex(24)
        for code, data in [(302, {}), (401, {}), (201, {"id": "../other"}), (201, [])]:
            self.post.return_value = Mock(status_code=code, **{"json.return_value": data})
            self.assertIsNone(self.module.call_d_id("test"))
        self.get.assert_not_called()

    def test_network_errors_do_not_reach_html(self):
        os.environ["DID_API_KEY"] = secrets.token_hex(24)
        self.post.side_effect = requests.Timeout("private error details")
        page = self.question()
        self.assertNotIn("private error details", page)
        self.assertNotIn("<video", page)

    def test_polling_stops(self):
        os.environ["DID_API_KEY"] = secrets.token_hex(24)
        self.post.return_value = Mock(status_code=201, **{"json.return_value": {"id": "tlk_1"}})
        self.get.return_value = Mock(status_code=200, **{"json.return_value": {"status": "started"}})
        self.assertIsNone(self.module.call_d_id("test"))
        self.assertEqual(self.get.call_count, 20)
