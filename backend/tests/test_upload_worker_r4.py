"""R4 bounded worker regressions: only doubles and disposable filesystem stores."""
import asyncio
import os
import tempfile
import time
import hashlib
import unittest
import runpy
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from api.storage.local_adapter import LocalObjectStore, ORPHAN_GRACE_PERIOD
from api.workers import validation_worker as validation
from api.services import upload_service as uploads
from api.storage.in_memory_adapter import InMemoryObjectStore
from api.errors import StoragePromotionError


class TestExpiryInvocationR4(unittest.TestCase):
    @unittest.skipUnless(sys.platform == 'win32', 'Windows CLI loop contract')
    def test_windows_cli_uses_psycopg_compatible_loop(self):
        source = Path(__file__).resolve().parents[2] / 'server/python/api/workers/upload_expiry_worker.py'
        with patch.object(asyncio, 'run') as run:
            runpy.run_path(str(source), run_name='__main__')
        coroutine = run.call_args.args[0]
        try:
            self.assertIs(run.call_args.kwargs.get('loop_factory'), asyncio.SelectorEventLoop)
        finally:
            coroutine.close()


class Connection:
    async def __aenter__(self): return self
    async def __aexit__(self, *args): return None


class Engine:
    def begin(self): return Connection()


class TestWorkerReclaimR4(unittest.IsolatedAsyncioTestCase):
    async def test_reclaimed_work_returns_to_processing_queue(self):
        for mode in ('single_org', 'multi_org'):
            with self.subTest(mode=mode):
                org, user, attempt = str(uuid4()), str(uuid4()), str(uuid4())
                row = {'id': attempt, 'organization_id': org}
                session = AsyncMock()
                reclaim = AsyncMock(return_value=row)
                release = AsyncMock(return_value=True)
                worker = validation.ValidationWorker(Engine(), org, user, 'recovery-worker', mode=mode)
                with patch.object(validation, 'AsyncSession', return_value=session), \
                     patch.object(validation, 'reclaim_stale', reclaim), \
                     patch.object(validation, 'reclaim_stale_across_orgs', reclaim), \
                     patch.object(validation, 'release_claim', release):
                    await worker._do_reclaim()
                # Main-loop process_one selects queued work, not an owned claimed row.
                release.assert_awaited_once_with(session, org, user, 'recovery-worker', attempt)
                session.commit.assert_awaited_once()

    async def test_failed_release_rolls_back_reclaim(self):
        session = AsyncMock()
        worker = validation.ValidationWorker(Engine(), str(uuid4()), str(uuid4()), 'recovery-worker')
        with patch.object(validation, 'AsyncSession', return_value=session), \
             patch.object(validation, 'reclaim_stale', AsyncMock(return_value={'id': uuid4()})), \
             patch.object(validation, 'release_claim', AsyncMock(return_value=False)):
            await worker._do_reclaim()
        session.commit.assert_not_awaited()
        session.rollback.assert_awaited_once()


class TestCleanupR4(unittest.IsolatedAsyncioTestCase):
    async def test_cleanup_failure_is_observable_and_can_retry(self):
        with tempfile.TemporaryDirectory(prefix='difaryx-r4-') as directory:
            store = LocalObjectStore(Path(directory).resolve())
            writer = await store.begin_staging('test/r4-old.csv', 100)
            await writer.write_chunk(b'10,20\n11,21\n')
            await writer.finish()
            target = store._staging_path('test/r4-old.csv')
            age = time.time() - ORPHAN_GRACE_PERIOD - 1
            os.utime(target, (age, age))
            original = Path.unlink
            def denied(path, *args, **kwargs):
                if path == target: raise PermissionError('R4 isolated delete failure')
                return original(path, *args, **kwargs)
            with patch.object(Path, 'unlink', denied):
                with self.assertRaises(PermissionError):
                    await store.cleanup_orphaned_staging([])
            self.assertTrue(target.exists())
            self.assertEqual(await store.cleanup_orphaned_staging([]), 1)
            self.assertEqual(await store.cleanup_orphaned_staging([]), 0)

    async def test_cleanup_preserves_active_recent_and_final_objects(self):
        with tempfile.TemporaryDirectory(prefix='difaryx-r4-') as directory:
            store = LocalObjectStore(Path(directory).resolve())
            for key in ['test/active.csv', 'test/recent.csv', 'test/final.csv']:
                writer = await store.begin_staging(key, 100)
                await writer.write_chunk(b'10,20\n11,21\n')
                result = await writer.finish()
                if key.endswith('final.csv'):
                    await store.promote_staging(result.staging_key, key)
            target = store._staging_path('test/active.csv')
            age = time.time() - ORPHAN_GRACE_PERIOD - 1
            os.utime(target, (age, age))
            self.assertEqual(await store.cleanup_orphaned_staging(['test/active.csv']), 0)
            self.assertTrue(target.exists())
            self.assertTrue(store._staging_path('test/recent.csv').exists())
            self.assertTrue(await store.exists('test/final.csv'))


class TestFinalizeReplayR4(unittest.IsolatedAsyncioTestCase):
    async def test_replay_checks_authoritative_bytes_before_acknowledging(self):
        for state in ('missing', 'changed', 'genuine'):
            with self.subTest(state=state):
                data=b'10,20\n11,21\n'
                store=InMemoryObjectStore()
                if state!='missing':store._final['test/final.csv']=data if state=='genuine' else b'changed bytes'
                session=AsyncMock();context=AsyncMock();context.__aenter__.return_value=session
                org,user,sid,dataset,obj=(uuid4() for _ in range(5))
                row={'session_status':'finalized','dataset_id':dataset,'object_key':'test/final.csv','expected_byte_size':len(data)}
                record={'id':obj,'object_key':'test/final.csv','byte_size':len(data),'authoritative_sha256':hashlib.sha256(data).hexdigest()}
                with patch.object(uploads,'UnitOfWork',return_value=context), \
                     patch.object(uploads.UploadSessionRepository,'acquire_finalize_lock',AsyncMock()), \
                     patch.object(uploads.UploadSessionRepository,'get_upload_session',AsyncMock(return_value=row)), \
                     patch.object(uploads.DatasetObjectRepository,'get_dataset_object',AsyncMock(return_value=record)), \
                     patch.object(uploads.DatasetRepository,'get_dataset',AsyncMock(return_value={'dataset_status':'pending_validation'})):
                    if state=='genuine':
                        result=await uploads.UploadService(store).finalize_upload(org,user,sid)
                        self.assertEqual(result.dataset_id,dataset)
                        self.assertEqual(result.original_object_id,obj)
                    else:
                        with self.assertRaises(StoragePromotionError):
                            await uploads.UploadService(store).finalize_upload(org,user,sid)
