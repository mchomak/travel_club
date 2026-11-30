from __future__ import annotations

import json
import math
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .core import CollectorError, Window, redact

SECTIONS = ('get', 'stat', 'posts', 'mentions', 'forwards', 'subscribers', 'views', 'avg-posts-reach', 'er', 'err', 'err24')
UNCONFIRMED_SECTIONS = {'err', 'err24'}
ENDPOINTS = {'/usage/stat', *('/channels/' + section for section in SECTIONS if section not in UNCONFIRMED_SECTIONS)}
# Verified 2026-11-30 public API plan depths, in days. Unknown plans fail closed.
DEPTHS = {
    'api_stat_s': {'posts': 60, 'mentions': 30, 'forwards': 30, 'dynamics': 10},
    'api_stat_m': {'posts': 180, 'mentions': 60, 'forwards': 60, 'dynamics': 100},
    'api_stat_l': {'posts': 365, 'mentions': 90, 'forwards': 90, 'dynamics': 100},
    # Only the verified M lower bound is used for XL; no unlimited-history claim.
    'api_stat_xl': {'posts': 180, 'mentions': 60, 'forwards': 60, 'dynamics': 100},
}


@dataclass(frozen=True)
class HTTPResponse:
    status: int
    headers: dict
    body: bytes


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def http_transport(endpoint: str, params: dict, token: str, timeout: float) -> HTTPResponse:
    # Token query authentication is the documented TGStat API mechanism.
    # Requests/URLs are never logged; redirects are disabled to prevent token forwarding.
    url = 'https://api.tgstat.ru' + endpoint + '?' + urlencode({**params, 'token': token})
    request = Request(url, headers={'Accept': 'application/json', 'User-Agent': 'TravelClubResearchCollector/1.0'})
    try:
        with build_opener(NoRedirect()).open(request, timeout=timeout) as response:
            body = response.read(16 * 1024 * 1024 + 1)
            if len(body) > 16 * 1024 * 1024:
                raise CollectorError('SCHEMA_ERROR', 'API page exceeds the response size limit.')
            return HTTPResponse(response.status, dict(response.headers), body)
    except HTTPError as error:
        # Do not return or log the remote error body: it may echo credentials.
        return HTTPResponse(error.code, dict(error.headers), b'')
    except (URLError, OSError, TimeoutError):
        raise CollectorError('NETWORK_ERROR', 'API transport failed; no automatic retry was attempted.') from None


def _quota(value) -> tuple[int, int]:
    if not isinstance(value, str) or not re.fullmatch(r'\d+/\d+', value):
        raise ValueError
    used, allowed = map(int, value.split('/'))
    if used > allowed:
        raise ValueError
    return used, allowed


def check_access(payload: dict, channels: int, requests: int, sections: list[str], window: Window, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    if not isinstance(payload, dict) or payload.get('status') != 'ok' or not isinstance(payload.get('response'), list):
        raise CollectorError('PAYWALL', 'Cannot verify active paid statistics access.')
    for service in payload['response']:
        try:
            key = service['serviceKey']
            expiry = float(service['expiredAt'])
            if key not in DEPTHS or not math.isfinite(expiry) or expiry <= now.timestamp():
                continue
            used_channels, allowed_channels = _quota(service['spentChannels'])
            used_requests, allowed_requests = _quota(service['spentRequests'])
            if allowed_channels - used_channels < channels or allowed_requests - used_requests < requests:
                continue
            age = max(0, (now - window.start).total_seconds() / 86400)
            supported = True
            for section in sections:
                if section in ('get', 'stat'):
                    continue
                depth = DEPTHS[key].get(section, DEPTHS[key]['dynamics'])
                if age > depth:
                    supported = False
            if not supported:
                continue
            return {'service_key': key, 'expires_at': service['expiredAt'], 'remaining_channels': allowed_channels - used_channels,
                    'remaining_requests': allowed_requests - used_requests, 'checked_at': now.isoformat()}
        except (KeyError, ValueError, TypeError, OverflowError):
            continue
    raise CollectorError('PAYWALL', 'No verified nonexpired paid plan covers this window and the conservative channel/request budget. Free and unknown plans are refused.')


class APIClient:
    def __init__(self, token: str, *, transport=http_transport, sleep=time.sleep, min_interval: float = 1.2, timeout: float = 30, max_retry_after: float = 30):
        if not token or any(ord(char) < 33 for char in token):
            raise CollectorError('AUTH_REQUIRED', 'A valid locally stored API token is required.')
        self._token = token
        self._transport = transport
        self._sleep = sleep
        self._min_interval = min_interval
        self._timeout = timeout
        self._max_retry_after = max_retry_after
        self._last_request = None
        self.remaining_requests = 0
        self.authorized = False

    def preflight(self, channels: int, requests: int, sections: list[str], window: Window, now: datetime | None = None) -> dict:
        self.authorized = False
        access = check_access(self.get('/usage/stat'), channels, requests, sections, window, now)
        self.remaining_requests = min(requests, access['remaining_requests'])
        self.authorized = True
        return access

    def get(self, endpoint: str, params: dict | None = None) -> dict:
        if endpoint not in ENDPOINTS:
            raise CollectorError('UNSUPPORTED', 'Only allowlisted official API methods are permitted.')
        if endpoint != '/usage/stat' and (not self.authorized or self.remaining_requests <= 0):
            raise CollectorError('PAYWALL', 'Data calls require a successful preflight and remaining request budget.')
        if self._last_request is not None:
            delay = self._min_interval - (time.monotonic() - self._last_request)
            if delay > 0:
                self._sleep(delay)
        if endpoint != '/usage/stat':
            self.remaining_requests -= 1
        self._last_request = time.monotonic()
        try:
            response = self._transport(endpoint, params or {}, self._token, self._timeout)
        except CollectorError:
            raise
        except Exception:
            raise CollectorError('NETWORK_ERROR', 'API request failed; raw exception suppressed to protect credentials.') from None
        if response.status == 429:
            header = next((value for key, value in response.headers.items() if key.lower() == 'retry-after'), '')
            try:
                delay = float(header)
            except (ValueError, TypeError):
                try:
                    delay = (parsedate_to_datetime(header) - datetime.now(timezone.utc)).total_seconds()
                except (ValueError, TypeError, OverflowError):
                    delay = 0
            if math.isfinite(delay) and 0 < delay <= self._max_retry_after:
                self._sleep(delay)
            raise CollectorError('RATE_LIMITED', 'API rate limit reached. Collection stopped; resume manually after the provider cooldown.')
        if response.status in (401, 403):
            raise CollectorError('AUTH_REQUIRED' if response.status == 401 else 'PAYWALL', 'API access was refused.')
        if response.status != 200:
            raise CollectorError('NETWORK_ERROR', 'API returned an unsuccessful HTTP status; collection stopped.')
        try:
            payload = json.loads(response.body)
        except (ValueError, UnicodeError):
            raise CollectorError('SCHEMA_ERROR', 'API response is not valid JSON.') from None
        if not isinstance(payload, dict) or payload.get('status') != 'ok':
            # Never interpolate provider messages into logs/output.
            code = str(payload.get('error', '')) if isinstance(payload, dict) else ''
            status = 'RATE_LIMITED' if 'rate' in code.lower() or 'flood' in code.lower() else 'API_ERROR'
            raise CollectorError(status, 'API rejected the request; collection stopped without retry.')
        return redact(payload, self._token)
