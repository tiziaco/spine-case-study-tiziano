from typing import Any

from pydantic import BaseModel


class ErrorResponse(BaseModel):
    error: str  # SCREAMING_SNAKE_CASE code; the UI picks its copy from this, never from `message`
    message: str
    details: Any = None
