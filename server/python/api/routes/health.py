import logging
from fastapi import APIRouter, status, Response
from api.db.engine import engine, verify_database_readiness

logger = logging.getLogger("difaryx.routes.health")
router = APIRouter(tags=["Health Checks"])


@router.get("/health/live", status_code=status.HTTP_200_OK)
@router.get("/health/liveness", status_code=status.HTTP_200_OK)
async def liveness_check():
    """Liveness check: process is alive. Does not query database."""
    return {"status": "alive", "service": "difaryx-backend"}


@router.get("/health/ready")
@router.get("/health/readiness")
async def readiness_check(response: Response):
    """Readiness check: validates database connectivity, RLS role isolation, and schema revision."""
    try:
        await verify_database_readiness(engine)
        return {"status": "ready", "database": "connected", "isolation": "verified"}
    except Exception as e:
        logger.error(f"Readiness check failed: {e}")
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "unavailable", "detail": "Database readiness checks failed", "error": str(e)}


@router.get("/version", status_code=status.HTTP_200_OK)
async def version_info():
    """Version and runtime metadata endpoint."""
    return {
        "version": "1.1.0",
        "service": "DIFARYX Scientific Workflow Intelligence",
        "release": "public-beta-2026.05",
        "environment": "live-workspace",
        "capabilities": {
            "xrd": "validated_beta",
            "xps": "heuristic_screening",
            "ftir": "heuristic_screening",
            "raman": "heuristic_screening",
            "fusion": "validated_beta",
        }
    }
