from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

MOSCOW = timezone(timedelta(hours=3), 'Europe/Moscow')


class CollectorError(Exception):
    def __init__(self, status: str, message: str = ''):
        self.status = status
        super().__init__(message or status)


@dataclass(frozen=True)
class Window:
    start: datetime
    end: datetime

    @classmethod
    def parse(cls, start: str, end: str) -> Window:
        try:
            values = []
            for value in (start, end):
                if not isinstance(value, str):
                    raise ValueError
                parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
                values.append(parsed.replace(tzinfo=MOSCOW) if parsed.tzinfo is None else parsed.astimezone(MOSCOW))
            if values[0] >= values[1]:
                raise ValueError
            return cls(*values)
        except (ValueError, TypeError):
            raise CollectorError('INVALID_INPUT', 'Dates must form an increasing Moscow time window.') from None

    def contains(self, value: str | int | float) -> bool:
        try:
            parsed = datetime.fromtimestamp(float(value), MOSCOW) if isinstance(value, (int, float)) or str(value).isdigit() else datetime.fromisoformat(str(value).replace('Z', '+00:00'))
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=MOSCOW)
            return self.start <= parsed < self.end
        except (TypeError, ValueError, OverflowError, OSError):
            raise CollectorError('SCHEMA_ERROR', 'A record has an unsupported date.') from None

    def as_dict(self) -> dict:
        return {'start': self.start.isoformat(), 'end_exclusive': self.end.isoformat(), 'timezone': 'Europe/Moscow'}


def normalize_handle(value: str) -> str:
    value = value.strip()
    if '://' in value:
        parsed = urlsplit(value)
        if parsed.scheme != 'https' or parsed.username or parsed.password or parsed.netloc.lower() != (parsed.hostname or ''):
            raise CollectorError('INVALID_INPUT', 'Unsupported channel URL.')
        pieces = parsed.path.strip('/').split('/')
        if parsed.hostname in ('t.me', 'telegram.me'):
            if pieces[:1] == ['s']:
                pieces = pieces[1:]
        elif parsed.hostname in ('tgstat.ru', 'www.tgstat.ru') and pieces[:1] == ['channel']:
            pieces = pieces[1:]
        else:
            raise CollectorError('INVALID_INPUT', 'Unsupported channel URL host.')
        if len(pieces) != 1:
            raise CollectorError('INVALID_INPUT', 'Use a channel URL, not a post URL.')
        value = pieces[0]
    value = value.removeprefix('@').lower()
    if not re.fullmatch(r'[a-z][a-z0-9_]{3,31}', value):
        raise CollectorError('INVALID_INPUT', 'Invalid public Telegram handle.')
    return value


def safe_path(root: Path, relative: str) -> Path:
    root = root.resolve()
    candidate = (root / relative).resolve()
    if not candidate.is_relative_to(root) or candidate == root:
        raise CollectorError('INVALID_PATH', 'Output path escapes its root.')
    return candidate


def redact(value, token: str = ''):
    if isinstance(value, dict):
        return {key: '[REDACTED]' if re.search(r'token|authorization|cookie|secret|password', str(key), re.I) else redact(item, token) for key, item in value.items()}
    if isinstance(value, list):
        return [redact(item, token) for item in value]
    if isinstance(value, str):
        if token:
            value = value.replace(token, '[REDACTED]')
        return re.sub(r'(?i)((?:token|access_token|api_key)=)[^&\s"\']+', r'\1[REDACTED]', value)
    return value


def csv_cell(value) -> str:
    value = str(value)
    visible_start = re.sub(r'^[\s\x00-\x1f\ufeff\u200b]+', '', value)
    return "'" + value if visible_start.startswith(('=', '+', '-', '@')) or value.startswith(('\t', '\r', '\n')) else value


def atomic_json(path: Path, value) -> str:
    data = (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + '\n').encode('utf-8')
    return atomic_bytes(path, data)


def atomic_bytes(path: Path, data: bytes) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary = tempfile.mkstemp(prefix='.write-', dir=path.parent)
    try:
        with os.fdopen(descriptor, 'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return hashlib.sha256(data).hexdigest()


def read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        raise CollectorError('INVALID_STATE', 'Cannot read local JSON state.') from None
