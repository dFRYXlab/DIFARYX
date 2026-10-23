import os
import sys
import time
import uuid

# Add server/python to sys.path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from api.auth.session_manager import (
    AnonymousSessionRegistry,
    EphemeralSession,
    MAX_UPLOADS_PER_SESSION,
    SESSION_TTL_SECONDS,
)


def test_session_creation_and_isolation():
    registry = AnonymousSessionRegistry()

    # Create Session A
    sess_a, is_new_a = registry.get_or_create_session(None)
    assert is_new_a is True
    assert sess_a.session_id is not None

    # Create Session B
    sess_b, is_new_b = registry.get_or_create_session(None)
    assert is_new_b is True
    assert sess_b.session_id != sess_a.session_id

    # Add evidence to Session A
    ev_a = {
        "id": "ev-node-1",
        "technique": "XRD",
        "formula": "CoFe2O4",
        "session_id": sess_a.session_id,
    }
    registry.add_evidence(sess_a.session_id, ev_a)

    # Verify Session A sees its evidence
    assert registry.get_evidence(sess_a.session_id, "ev-node-1") is not None
    assert len(registry.list_evidence(sess_a.session_id)) == 1

    # Verify Session B CANNOT see Session A's evidence
    assert registry.get_evidence(sess_b.session_id, "ev-node-1") is None
    assert len(registry.list_evidence(sess_b.session_id)) == 0


def test_upload_quota_enforcement():
    registry = AnonymousSessionRegistry()
    sess, _ = registry.get_or_create_session(None)
    sid = sess.session_id

    # Register 5 distinct uploads
    for i in range(MAX_UPLOADS_PER_SESSION):
        assert registry.can_upload(sid) is True
        ok = registry.register_upload(
            session_id=sid,
            content_hash=f"hash-{i}",
            filename=f"sample_{i}.csv",
            byte_size=1024,
            technique="XRD",
        )
        assert ok is True

    # 6th upload should be rejected by quota guard
    assert registry.can_upload(sid) is False
    rejected = registry.register_upload(
        session_id=sid,
        content_hash="hash-6",
        filename="sample_6.csv",
        byte_size=1024,
        technique="XRD",
    )
    assert rejected is False


def test_session_ttl_reaper():
    registry = AnonymousSessionRegistry()
    sess, _ = registry.get_or_create_session(None)
    sid = sess.session_id

    # Simulate aged session by modifying last_accessed
    sess.last_accessed = time.time() - (SESSION_TTL_SECONDS + 100)

    # Reaper should purge it
    reaped = registry.cleanup_expired()
    assert reaped >= 1

    # Querying the reaped session should return None
    assert registry.get_session(sid) is None


if __name__ == "__main__":
    test_session_creation_and_isolation()
    test_upload_quota_enforcement()
    test_session_ttl_reaper()
    print("[PASS] All anonymous session isolation, quota, and TTL tests passed successfully.")
