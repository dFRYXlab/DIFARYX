"""Upload admission regressions: toy bytes and registry only; no gateway/DB/scientific execution."""
import asyncio
import hashlib
import io
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi import HTTPException, Request, Response, UploadFile
from api import analysis_router as route
from api.auth.session_manager import AnonymousSessionRegistry, SESSION_TTL_SECONDS
from api.errors import DIFARYXException


class Reader:
    filename = "sample.xy"
    content_type = "text/plain"

    def __init__(self, content, before_read=None):
        self.buffer = io.BytesIO(content)
        self.before_read = before_read
        self.sizes = []

    async def read(self, size=-1):
        self.sizes.append(size)
        if self.before_read:
            await self.before_read()
        return self.buffer.read(size)


class UploadAdmissionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.registry = AnonymousSessionRegistry()
        self.session, _ = self.registry.get_or_create_session()
        self.handler = Mock(return_value={"x": [1, 2], "y": [3, 4], "parsed_features": []})
        self.registry_patch = patch.object(route, "session_registry", self.registry)
        self.handlers_patch = patch.object(route, "TECHNIQUE_HANDLERS", {"XRD": self.handler})
        self.registry_patch.start()
        self.handlers_patch.start()
        self.addCleanup(self.registry_patch.stop)
        self.addCleanup(self.handlers_patch.stop)

    async def upload(self, reader, technique="XRD"):
        return await route.upload_analysis(
            Request({"type": "http", "method": "POST", "path": "/"}), Response(),
            file=reader, technique=technique, session=self.session)

    def seed_four(self):
        for i in range(4):
            self.assertTrue(self.registry.register_upload(self.session.session_id, f"prior-{i}", "prior.xy", 1, "XRD"))

    async def simultaneous(self, contents):
        self.seed_four()
        ready = asyncio.Event()
        arrived = 0
        async def barrier():
            nonlocal arrived
            arrived += 1
            if arrived >= 2:
                ready.set()
            await ready.wait()
        readers = [Reader(data, barrier) for data in contents]
        # Both requests passed the dependency before either read completed.
        self.assertTrue(all(self.registry.can_upload(self.session.session_id) for _ in readers))
        return await asyncio.gather(*(self.upload(reader) for reader in readers), return_exceptions=True)

    async def test_concurrent_distinct_uploads_reserve_only_one_remaining_slot(self):
        results = await self.simultaneous([b"1 2\n", b"3 4\n"])
        self.assertEqual(sum(isinstance(result, dict) for result in results), 1)
        error = next(result for result in results if isinstance(result, DIFARYXException))
        self.assertEqual(error.status_code, 429)
        self.assertEqual(error.detail["errorCode"], "SESSION_UPLOAD_QUOTA_EXCEEDED")
        self.assertEqual(len(self.session.uploads), 5)
        self.assertEqual(self.handler.call_count, 1)
        self.assertEqual(self.session.evidence_nodes, {})

    async def test_overlapping_duplicate_registration_keeps_existing_semantics(self):
        results = await self.simultaneous([b"1 2\n", b"1 2\n"])
        self.assertTrue(all(isinstance(result, dict) for result in results), results)
        self.assertEqual(len(self.session.uploads), 5)
        self.assertEqual(self.handler.call_count, 2)

    async def test_session_expiry_during_read_never_reaches_processing(self):
        async def expire():
            self.session.last_accessed = time.time() - SESSION_TTL_SECONDS - 1
        with self.assertRaises(DIFARYXException) as caught:
            await self.upload(Reader(b"1 2\n", expire))
        self.assertEqual(caught.exception.status_code, 429)
        self.handler.assert_not_called()
        self.assertEqual(self.session.uploads, {})
        self.assertEqual(self.session.evidence_nodes, {})
        self.assertNotIn(self.session.session_id, self.registry._sessions)

    async def test_limits_and_bounded_reads(self):
        for size in (7, 8, 9):
            with self.subTest(size=size), patch.object(route, "MAX_BODY_SIZE_BYTES", 8):
                self.handler.reset_mock()
                reader = Reader(b"x" * size)
                before = len(self.session.uploads)
                if size <= 8:
                    result = await self.upload(reader)
                    self.assertTrue(result["success"])
                    self.assertEqual(result["datasetSha256"], hashlib.sha256(b"x" * size).hexdigest())
                    self.handler.assert_called_once_with(b"x" * size, "sample.xy")
                else:
                    with patch.object(route.hashlib, "sha256") as digest, self.assertRaises(HTTPException) as caught:
                        await self.upload(reader)
                    self.assertEqual(caught.exception.status_code, 413)
                    digest.assert_not_called()
                    self.handler.assert_not_called()
                    self.assertEqual(len(self.session.uploads), before)
                self.assertTrue(all(0 < requested <= 9 for requested in reader.sizes))

    async def test_multiple_chunks_preserve_every_byte(self):
        data = b"x" * 140000
        reader = Reader(data)
        await self.upload(reader)
        self.handler.assert_called_once_with(data, "sample.xy")
        self.assertGreater(len(reader.sizes), 2)
        self.assertTrue(all(0 < size <= 65536 for size in reader.sizes))

    async def test_read_error_remains_400_and_does_not_reserve(self):
        async def fail():
            raise OSError("toy read failure")
        with self.assertRaises(HTTPException) as caught:
            await self.upload(Reader(b"1 2", fail))
        self.assertEqual(caught.exception.status_code, 400)
        self.assertEqual(self.session.uploads, {})
        self.handler.assert_not_called()

    async def test_invalid_inputs_rejected_before_read(self):
        for filename, technique in [("sample.exe", "XRD"), ("sample.xy", "unrecognized")]:
            reader = Reader(b"1 2")
            reader.filename = filename
            with self.assertRaises(HTTPException) as caught:
                await self.upload(reader, technique)
            self.assertEqual(caught.exception.status_code, 400)
            self.assertEqual(reader.sizes, [])
        self.handler.assert_not_called()
        self.assertEqual(self.session.uploads, {})


if __name__ == "__main__":
    unittest.main()
