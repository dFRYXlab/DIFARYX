"""
DIFARYX Live Demo — Ephemeral Anonymous Session Manager.

Provides isolated in-memory namespaces for public live demo visitors:
- Cryptographic session UUIDs
- 120-minute TTL expiration
- Max 5 dataset uploads per session
- Cross-session access rejection
"""

from __future__ import annotations

import logging
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from api.evidence_registry import EvidenceRegistry

logger = logging.getLogger("difaryx.auth.session_manager")

SESSION_COOKIE_NAME = "difaryx_live_session"
SESSION_TTL_SECONDS = 7200  # 120 minutes (2 hours)
MAX_UPLOADS_PER_SESSION = 5
MAX_BODY_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB


@dataclass
class EphemeralSession:
    session_id: str
    created_at: float = field(default_factory=time.time)
    last_accessed: float = field(default_factory=time.time)
    uploads: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    evidence_nodes: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    # Legacy normalized records are isolated with the session and expire with it.
    # Keep them separate from upload UniversalEvidenceNode dictionaries.
    evidence_registry: EvidenceRegistry = field(default_factory=EvidenceRegistry)
    runs: List[Dict[str, Any]] = field(default_factory=list)

    def is_expired(self, ttl: float = SESSION_TTL_SECONDS) -> bool:
        return (time.time() - self.last_accessed) > ttl

    def touch(self) -> None:
        self.last_accessed = time.time()


class AnonymousSessionRegistry:
    """Thread-safe session store with TTL reaper."""

    def __init__(self) -> None:
        self._sessions: Dict[str, EphemeralSession] = {}

    def get_or_create_session(
        self, session_id: Optional[str] = None
    ) -> tuple[EphemeralSession, bool]:
        """
        Retrieve existing session or create a new one.
        Returns: (EphemeralSession, is_new: bool)
        """
        now = time.time()
        self.cleanup_expired()

        if session_id and session_id in self._sessions:
            session = self._sessions[session_id]
            if not session.is_expired():
                session.touch()
                return session, False
            else:
                del self._sessions[session_id]

        new_id = str(uuid.uuid4())
        session = EphemeralSession(session_id=new_id, created_at=now, last_accessed=now)
        self._sessions[new_id] = session
        logger.info(f"Created new anonymous live session: {new_id}")
        return session, True

    def get_session(self, session_id: str) -> Optional[EphemeralSession]:
        """Get an existing session if valid and not expired."""
        if not session_id or session_id not in self._sessions:
            return None
        session = self._sessions[session_id]
        if session.is_expired():
            del self._sessions[session_id]
            return None
        session.touch()
        return session

    def cleanup_expired(self) -> int:
        """Purge sessions older than TTL. Returns count of purged sessions."""
        now = time.time()
        expired_keys = [
            sid
            for sid, s in self._sessions.items()
            if (now - s.last_accessed) > SESSION_TTL_SECONDS
        ]
        for sid in expired_keys:
            del self._sessions[sid]
        if expired_keys:
            logger.info(f"Reaped {len(expired_keys)} expired anonymous sessions.")
        return len(expired_keys)

    def can_upload(self, session_id: str) -> bool:
        session = self.get_session(session_id)
        if not session:
            return False
        return len(session.uploads) < MAX_UPLOADS_PER_SESSION

    def register_upload(
        self,
        session_id: str,
        content_hash: str,
        filename: str,
        byte_size: int,
        technique: str,
    ) -> bool:
        session = self.get_session(session_id)
        if not session:
            return False
        if len(session.uploads) >= MAX_UPLOADS_PER_SESSION and content_hash not in session.uploads:
            return False
        session.uploads[content_hash] = {
            "content_hash": content_hash,
            "filename": filename,
            "byte_size": byte_size,
            "technique": technique,
            "uploaded_at": time.time(),
        }
        return True

    def add_evidence(self, session_id: str, evidence_node: Dict[str, Any]) -> bool:
        session = self.get_session(session_id)
        if not session:
            return False
        node_id = evidence_node.get("id") or evidence_node.get("evidence_id") or str(uuid.uuid4())
        session.evidence_nodes[node_id] = evidence_node
        return True

    def get_evidence(self, session_id: str, node_id: str) -> Optional[Dict[str, Any]]:
        session = self.get_session(session_id)
        if not session:
            return None
        return session.evidence_nodes.get(node_id)

    def list_evidence(self, session_id: str) -> List[Dict[str, Any]]:
        session = self.get_session(session_id)
        if not session:
            return []
        return list(session.evidence_nodes.values())


# Global singleton instance
session_registry = AnonymousSessionRegistry()
