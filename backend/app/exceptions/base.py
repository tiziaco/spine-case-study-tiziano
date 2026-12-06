class ServiceError(Exception):
    status_code = 500
    error_code = "INTERNAL_ERROR"

    def __init__(self, message: str, **context):
        self.message = message
        self.context = context  # goes to logs and to the response's `details`
        super().__init__(message)


class NotFoundError(ServiceError):
    status_code = 404
    error_code = "NOT_FOUND"


class ValidationError(ServiceError):
    status_code = 422
    error_code = "VALIDATION_ERROR"


class DatabaseError(ServiceError):
    status_code = 500
    error_code = "DATABASE_ERROR"


class DatabaseConnectionError(DatabaseError):
    status_code = 503
    error_code = "DATABASE_CONNECTION_ERROR"
