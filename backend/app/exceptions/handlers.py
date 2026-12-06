import logging

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.exceptions.base import ServiceError
from app.schemas.error import ErrorResponse

logger = logging.getLogger(__name__)


def _respond(status_code: int, body: ErrorResponse) -> JSONResponse:
    return JSONResponse(status_code=status_code, content=body.model_dump())


async def service_exception_handler(request: Request, exc: ServiceError) -> JSONResponse:
    extra = {"error_code": exc.error_code, "path": request.url.path, **exc.context}
    if exc.status_code >= 500:
        logger.exception("service_error", extra=extra)
    else:
        logger.warning("service_error", extra=extra)
    return _respond(exc.status_code, ErrorResponse(error=exc.error_code, message=exc.message, details=exc.context))


async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    fields = [{"field": ".".join(str(part) for part in err["loc"]), "message": err["msg"]} for err in exc.errors()]
    logger.warning("request_validation_error", extra={"path": request.url.path})
    return _respond(422, ErrorResponse(error="VALIDATION_ERROR", message="Invalid request", details=fields))


async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("unhandled_error", extra={"path": request.url.path})
    return _respond(500, ErrorResponse(error="INTERNAL_ERROR", message="Internal server error"))
