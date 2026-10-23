"""Launch regression: legacy evidence is private to its anonymous session.

Run: server/python/venv/Scripts/python.exe -B server/python/api/test_evidence_session_authorization.py
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import FastAPI
from fastapi.testclient import TestClient
from api.evidence_router import router
from api.evidence_registry import evidence_registry
from api.evidence_schemas import EvidenceCreateRequest
from api.auth.session_manager import SESSION_COOKIE_NAME, SESSION_TTL_SECONDS, session_registry


class EvidenceSessionAuthorizationTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(router)
        self.a = TestClient(self.app)
        self.b = TestClient(self.app)
        self.project = "session-owned-project"

    def create(self, client, **overrides):
        response = client.post("/evidence", json={
            "project_id": self.project, "technique": "XRD",
            "scientific_observations": ["private-observation"], **overrides,
        })
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()["evidence_id"]

    def assert_hidden(self, client, evidence_id):
        self.assertEqual(client.get(f"/evidence/{evidence_id}").status_code, 404)
        self.assertEqual(client.get(f"/projects/{self.project}/evidence").json(), [])
        self.assertEqual(client.get(f"/projects/{self.project}/evidence/latest?technique=xrd").status_code, 404)
        summary = client.get(f"/projects/{self.project}/evidence/summary").json()
        self.assertEqual(summary["total_evidence_count"], 0)
        self.assertEqual(summary["latest_evidence_ids"], [])
        context = client.get(f"/projects/{self.project}/agent-context").json()
        self.assertEqual(context["evidence_count"], 0)
        self.assertEqual(context["latest_summaries"], [])

    def test_cookie_owner_can_read_but_independent_client_cannot(self):
        record_id = self.create(self.a)
        self.assertEqual(self.a.get(f"/evidence/{record_id}").status_code, 200)
        self.assertEqual(self.a.get(f"/projects/{self.project}/evidence/latest?technique=xrd").json()["evidence_id"], record_id)
        cookie = self.a.cookies.get(SESSION_COOKIE_NAME)
        self.assertTrue(cookie)
        self.assert_hidden(self.b, record_id)

    def test_identical_project_names_cannot_inject_into_another_session(self):
        a_id = self.create(self.a)
        b_id = self.create(self.b, technique="XPS")
        self.assertEqual([r["evidence_id"] for r in self.a.get(f"/projects/{self.project}/evidence").json()], [a_id])
        self.assertEqual([r["evidence_id"] for r in self.b.get(f"/projects/{self.project}/evidence").json()], [b_id])
        self.assertEqual(self.a.get(f"/evidence/{b_id}").status_code, 404)

    def test_xrd_ingest_is_scoped_as_well(self):
        response = self.a.post("/evidence/ingest/xrd", json={
            "project_id": self.project,
            "xrd_result": {"x": [20, 30], "y_raw": [10, 100], "detected_peaks": [], "fitted_peaks": [], "sn_ratio": 2},
        })
        self.assertEqual(response.status_code, 201, response.text)
        record_id = response.json()["evidence_id"]
        self.assertEqual(self.a.get(f"/evidence/{record_id}").status_code, 200)
        self.assert_hidden(self.b, record_id)

    def test_header_session_continuity_and_unknown_identifier_replacement(self):
        record_id = self.create(self.a)
        owner = self.a.cookies.get(SESSION_COOKIE_NAME)
        header_owner = TestClient(self.app)
        self.assertEqual(header_owner.get(f"/evidence/{record_id}", headers={"X-Session-ID": owner}).status_code, 200)
        impostor = TestClient(self.app, headers={"X-Session-ID": self.project})
        self.assert_hidden(impostor, record_id)
        self.assertNotEqual(impostor.cookies.get(SESSION_COOKIE_NAME), self.project)

    def test_expiry_and_cookie_loss_do_not_restore_former_records(self):
        record_id = self.create(self.a)
        old_id = self.a.cookies.get(SESSION_COOKIE_NAME)
        old_session = session_registry.get_session(old_id)
        old_session.last_accessed -= SESSION_TTL_SECONDS + 1
        self.assertEqual(self.a.get(f"/evidence/{record_id}").status_code, 404)
        self.assertIsNone(session_registry.get_session(old_id))
        # HTTPException responses discard dependency cookie headers. A successful
        # request must replace the stale cookie, without restoring the old store.
        self.create(self.a)
        self.assertNotEqual(self.a.cookies.get(SESSION_COOKIE_NAME), old_id)
        self.assert_hidden(TestClient(self.app, headers={"X-Session-ID": old_id}), record_id)
        self.assert_hidden(TestClient(self.app), record_id)

    def test_no_global_fallback_or_upload_schema_mixing(self):
        global_record = evidence_registry.create(EvidenceCreateRequest(project_id=self.project, technique="XRD"))
        try:
            self.assert_hidden(self.a, global_record.evidence_id)
            session = session_registry.get_session(self.a.cookies.get(SESSION_COOKIE_NAME))
            session.evidence_nodes["upload-only"] = {"id": "upload-only", "private": True}
            self.assertEqual(self.a.get(f"/evidence/upload-only").status_code, 404)
            self.assertEqual(self.a.get(f"/projects/{self.project}/evidence").json(), [])
        finally:
            evidence_registry._store.pop(global_record.evidence_id, None)
            evidence_registry._project_index.pop(self.project, None)

    def test_actual_gateway_retains_project_auth_and_scoped_evidence(self):
        from api.gateway import app
        a, b = TestClient(app), TestClient(app)
        record_id = self.create(a)
        self.assertEqual(a.get(f"/evidence/{record_id}").status_code, 200)
        self.assert_hidden(b, record_id)
        self.assertEqual(a.get("/api/v1/projects").status_code, 401)
        self.assertEqual(b.get("/api/v1/projects").status_code, 401)


if __name__ == "__main__":
    unittest.main(verbosity=2)
