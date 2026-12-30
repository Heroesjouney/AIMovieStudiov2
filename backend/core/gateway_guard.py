"""
Refuses changes that come neither from the studio gateway nor from the studio's own window (ADR-0005).

This prevents accidental bypasses. It is not a security boundary: any program can copy the header.
"""

import logging
import os

from starlette.datastructures import Headers
from starlette.responses import JSONResponse

CHANGING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
KNOWN_CLIENTS = {"studio-cli", "studio-ui"}
REFUSAL = {
    "detail": "Changes go through the studio gateway: node .agents/skills/aimovie-cli/scripts/studio.cjs "
              "call OPERATION. If this is the studio's own window, reload the page.",
    "code": "gateway.required",
}

logger = logging.getLogger("uvicorn.error")


def _is_known(headers: Headers) -> bool:
    # The backend's own /docs page cannot name itself, but the browser says that the request is its own.
    return headers.get("x-aimovie-client") in KNOWN_CLIENTS or headers.get("sec-fetch-site") == "same-origin"


class GatewayGuard:
    """A plain ASGI middleware, so that uploads and media are not buffered."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        changes = (scope["type"] == "http" and scope["method"] in CHANGING_METHODS
                   and scope["path"].startswith("/api/"))
        if changes and not _is_known(Headers(scope=scope)):
            if os.environ.get("AIMOVIE_GATEWAY_GUARD") != "warn":
                await JSONResponse(REFUSAL, status_code=403)(scope, receive, send)
                return
            logger.warning("Change past the studio gateway: %s %s", scope["method"], scope["path"])
        await self.app(scope, receive, send)
