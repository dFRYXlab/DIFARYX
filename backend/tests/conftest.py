import os
import sys
from pathlib import Path

root_dir = Path(__file__).resolve().parents[2]
server_python = root_dir / "server" / "python"
backend_dir = root_dir / "backend"

if str(server_python) not in sys.path:
    sys.path.insert(0, str(server_python))
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

try:
    from dotenv import load_dotenv
    load_dotenv(root_dir / ".env.test.local")
    load_dotenv(root_dir / ".env")
except ImportError:
    pass

os.environ.setdefault("AUTH_PROVIDER", "test")
os.environ.setdefault("APP_ENV", "test")

if sys.platform == "win32":
    import asyncio
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())


