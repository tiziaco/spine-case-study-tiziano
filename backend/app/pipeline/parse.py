"""Stage 2: one feed line → one raw message, or None.

A line is a JSON object with a known `type`. Anything else is skipped (data-notes #1: truncated lines).
The fields are checked by `clean.py`; this stage only answers "is this a message at all".
"""

import json

MESSAGE_TYPES = frozenset({"detection", "status"})


def parse_line(line: str) -> dict | None:
    try:
        message = json.loads(line)  # accepts NaN, which clean.py rejects as a position (#3)
    except ValueError:  # JSONDecodeError is a ValueError
        return None
    if not isinstance(message, dict) or message.get("type") not in MESSAGE_TYPES:
        return None
    return message
