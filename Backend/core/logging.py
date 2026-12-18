import json
import logging
import re
from datetime import UTC, datetime

SENSITIVE_PATTERNS = (
    (re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I), "[email]"),
    (re.compile(r"(?<!\w)(?:\+?20)?01[0125]\d{8}(?!\w)"), "[phone]"),
    (re.compile(r"(?i)(bearer\s+)[A-Za-z0-9._~+/-]+=*"), r"\1[token]"),
    (re.compile(r"(?i)(otp|code)(\s*[=:]\s*)\d{6}"), r"\1\2[otp]"),
)


class ScrubSensitiveLogFilter(logging.Filter):
    def filter(self, record):
        try:
            message = record.getMessage()
        except Exception:
            message = "[unavailable log message]"
        for pattern, replacement in SENSITIVE_PATTERNS:
            message = pattern.sub(replacement, message)
        record.msg = message
        record.args = ()
        record.exc_info = None
        record.exc_text = None
        return True


class JSONFormatter(logging.Formatter):
    def format(self, record):
        return json.dumps(
            {
                "timestamp": datetime.fromtimestamp(record.created, UTC).isoformat(),
                "level": record.levelname,
                "logger": record.name,
                "message": record.getMessage(),
            },
            ensure_ascii=False,
        )
