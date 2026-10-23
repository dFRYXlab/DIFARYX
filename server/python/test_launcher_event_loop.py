"""Launcher regression: no database, credentials, or application startup required."""
import asyncio
import sys
import unittest
from unittest.mock import patch

import run_server
import uvicorn


class LauncherEventLoopTest(unittest.TestCase):
    @unittest.skipUnless(sys.platform == "win32", "Windows psycopg loop requirement")
    def test_windows_launcher_selects_psycopg_compatible_loop(self):
        with patch.object(sys, "argv", ["run_server.py", "--no-reload"]), \
                patch.object(uvicorn, "run") as launch:
            run_server.main()
        kwargs = launch.call_args.kwargs
        self.assertFalse(kwargs["reload"])
        loop = uvicorn.Config("api.gateway:app", loop=kwargs["loop"]).get_loop_factory()()
        try:
            self.assertIsInstance(loop, asyncio.SelectorEventLoop)
        finally:
            loop.close()


if __name__ == "__main__":
    unittest.main()
