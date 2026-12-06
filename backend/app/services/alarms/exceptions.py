from app.exceptions.base import NotFoundError


class AlarmNotFoundError(NotFoundError):
    error_code = "ALARM_NOT_FOUND"
