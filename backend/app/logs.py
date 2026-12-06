"""Log output: the stdlib default format, plus the `extra` fields as `key=value`.

Every log call puts its data in `extra` (backend-patterns.md, Logging), and the default format prints none of it.
"""

import logging

# The attributes every LogRecord has: anything else on a record came from `extra`.
_STANDARD = frozenset(vars(logging.makeLogRecord({}))) | {"message", "asctime"}


class ExtraFormatter(logging.Formatter):
    def formatMessage(self, record: logging.LogRecord) -> str:  # before the traceback, which format() appends
        extra = " ".join(f"{key}={value}" for key, value in vars(record).items() if key not in _STANDARD)
        message = super().formatMessage(record)
        return f"{message} {extra}" if extra else message


def setup_logging() -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(ExtraFormatter(logging.BASIC_FORMAT))
    logging.basicConfig(level=logging.INFO, handlers=[handler])
