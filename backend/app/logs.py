"""Log output: the stdlib default format, plus the `extra` fields as `key=repr(value)`.

Every log call puts its data in `extra` (backend-patterns.md, Logging), and the default format prints none of it.
Some values come from requests (an alarm id from the URL): repr quotes and escapes them, so a newline in one cannot
start a forged log line.
"""

import logging

# The attributes every LogRecord has: anything else on a record came from `extra`.
_STANDARD = frozenset(vars(logging.makeLogRecord({}))) | {"message", "asctime"}


class ExtraFormatter(logging.Formatter):
    def formatMessage(self, record: logging.LogRecord) -> str:  # before the traceback, which format() appends
        extra = " ".join(f"{key}={value!r}" for key, value in vars(record).items() if key not in _STANDARD)
        message = super().formatMessage(record)
        return f"{message} {extra}" if extra else message


def setup_logging() -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(ExtraFormatter(logging.BASIC_FORMAT))
    logging.basicConfig(level=logging.INFO, handlers=[handler])
