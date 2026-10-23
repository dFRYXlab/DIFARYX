"""Avoid FastAPI's default validation response echoing credential-bearing input."""
from fastapi.routing import APIRoute
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class SensitiveAuthRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()
        async def safe_handler(request):
            if request.method in ('POST', 'PUT', 'PATCH'):
                body = bytearray()
                async for chunk in request.stream():
                    if len(body) + len(chunk) > 32768:
                        return JSONResponse(status_code=413, content={'detail':'Authentication request is too large'})
                    body.extend(chunk)
                request._body = bytes(body)
            try:
                return await handler(request)
            except RequestValidationError:
                return JSONResponse(status_code=422, content={'detail':'Invalid authentication request'})
        return safe_handler
