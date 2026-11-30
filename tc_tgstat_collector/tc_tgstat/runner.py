from __future__ import annotations

import csv
import hashlib
import json
import math
from datetime import datetime, timezone
from pathlib import Path

from .api import SECTIONS, UNCONFIRMED_SECTIONS
from .core import CollectorError, Window, atomic_json, normalize_handle, read_json, safe_path

PAGED = {'posts', 'mentions', 'forwards'}
DYNAMICS = {'subscribers': 'participants_count', 'views': 'views_count', 'avg-posts-reach': 'avg_posts_reach', 'er': 'er'}
PAGE_SIZE = 50
MAX_OFFSET = 1000


def load_channels(path: Path, company: list[str] | None = None, handle: list[str] | None = None, limit: int | None = None) -> list[dict]:
    try:
        with path.open(encoding='utf-8-sig', newline='') as stream:
            rows = list(csv.DictReader(stream))
    except (OSError, UnicodeError, csv.Error):
        raise CollectorError('INVALID_INPUT', 'Cannot read the channel input CSV.') from None
    handles = {normalize_handle(value) for value in handle or []}
    companies = {value.casefold() for value in company or []}
    selected = {}
    for row in rows:
        if row.get('account_type') != 'CONTENT_CHANNEL' or row.get('link_status') != 'VERIFIED':
            continue
        channel = normalize_handle(row['handle'])
        if handles and channel not in handles:
            continue
        if companies and row.get('company_id', '').casefold() not in companies and row.get('company_name', '').casefold() not in companies:
            continue
        if channel not in selected:
            selected[channel] = {'handle': channel, 'company_id': row.get('company_id', ''), 'company_name': row.get('company_name', ''),
                                 'channel_id': row.get('channel_id', ''), 'source_id': row.get('source_id', '')}
    values = sorted(selected.values(), key=lambda item: item['handle'])
    return values[:limit] if limit else values


def build_plan(channels: list[dict], sections: list[str], window: Window) -> dict:
    if not channels:
        raise CollectorError('INVALID_INPUT', 'No verified content channels match the selection.')
    if not sections or any(section not in SECTIONS for section in sections):
        raise CollectorError('UNSUPPORTED', 'Unknown API section.')
    if set(sections) & UNCONFIRMED_SECTIONS:
        raise CollectorError('UNSUPPORTED', 'ERR and ERR24 response contracts have not been verified; these sections are disabled.')
    channels = sorted(channels, key=lambda row: row['handle'])
    if len({normalize_handle(row['handle']) for row in channels}) != len(channels):
        raise CollectorError('INVALID_INPUT', 'The selection contains duplicate channels.')
    sections = sorted(set(sections))
    identity = {'version': 1, 'channels': channels, 'sections': sections, 'window': window.as_dict(), 'page_size': PAGE_SIZE, 'max_offset': MAX_OFFSET}
    run_id = hashlib.sha256(json.dumps(identity, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:20]
    return {**identity, 'run_id': run_id, 'max_data_requests': len(channels) * sum(21 if section in PAGED else 1 for section in sections),
            'access': 'REQUIRES_PAID_API_PREFLIGHT', 'source': 'https://api.tgstat.ru'}


def _window(plan: dict) -> Window:
    return Window.parse(plan['window']['start'], plan['window']['end_exclusive'])


def _records(payload: dict, section: str) -> list:
    response = payload.get('response')
    if section in PAGED:
        if not isinstance(response, dict) or not isinstance(response.get('items'), list):
            raise CollectorError('SCHEMA_ERROR', 'Expected an API response.items array.')
        records = response['items']
    elif section in DYNAMICS:
        if not isinstance(response, list):
            raise CollectorError('SCHEMA_ERROR', 'Expected an API dynamics response array.')
        records = response
    else:
        if not isinstance(response, dict):
            raise CollectorError('SCHEMA_ERROR', 'Expected an API channel object.')
        records = [response]
    if not all(isinstance(record, dict) for record in records):
        raise CollectorError('SCHEMA_ERROR', 'Expected API record objects.')
    if section in PAGED and len(records) > PAGE_SIZE:
        raise CollectorError('SCHEMA_ERROR', 'API page exceeds the requested page size.')
    if section in DYNAMICS:
        for record in records:
            metric = record.get(DYNAMICS[section])
            if isinstance(metric, bool) or not isinstance(metric, (int, float)) or (isinstance(metric, float) and not math.isfinite(metric)):
                raise CollectorError('SCHEMA_ERROR', 'API dynamics record lacks a valid documented metric.')
    return records


def _identity(record: dict, section: str) -> str:
    key = {'posts': 'id', 'mentions': 'mentionId', 'forwards': 'forwardId'}.get(section, 'period')
    if key in record and isinstance(record[key], (str, int)) and not isinstance(record[key], bool):
        return key + ':' + str(record[key])
    return 'content:' + hashlib.sha256(json.dumps(record, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _fingerprint(records: list, section: str) -> str:
    return hashlib.sha256(json.dumps([_identity(record, section) for record in records]).encode()).hexdigest()


def _included(records: list, section: str, window: Window, seen: set[str] | None = None) -> list[int]:
    if section in ('get', 'stat'):
        return list(range(len(records)))
    key = 'period' if section in DYNAMICS else ('postDate' if section in ('mentions', 'forwards') else 'date')
    seen = seen if seen is not None else set()
    included = []
    for index, record in enumerate(records):
        if key not in record:
            raise CollectorError('SCHEMA_ERROR', 'API record lacks the documented date field.')
        identity = _identity(record, section)
        if window.contains(record[key]) and identity not in seen:
            included.append(index)
        seen.add(identity)
    return included


def _parameters(section: str, handle: str, offset: int, window: Window) -> dict:
    params = {'channelId': '@' + handle}
    if section in PAGED:
        params.update(limit=PAGE_SIZE, offset=offset)
        start_key, end_key = ('startTime', 'endTime') if section == 'posts' else ('startDate', 'endDate')
        params.update({start_key: int(window.start.timestamp()), end_key: int(window.end.timestamp()) - 1})
    elif section in DYNAMICS:
        params.update(startDate=int(window.start.timestamp()), endDate=int(window.end.timestamp()) - 1, group='day')
    return params


def validate_run(run_dir: Path, expected_plan: dict | None = None) -> dict:
    manifest = read_json(safe_path(run_dir, 'manifest.json'))
    try:
        plan = manifest['plan']
        if expected_plan is not None and plan != expected_plan:
            raise CollectorError('INVALID_STATE', 'Resume selection or date window differs from the saved plan.')
        if build_plan(plan['channels'], plan['sections'], _window(plan)) != plan:
            raise CollectorError('INVALID_STATE', 'Saved collection plan has changed.')
        if set(manifest['sections']) != {row['handle'] + '/' + section for row in plan['channels'] for section in plan['sections']}:
            raise CollectorError('INVALID_STATE', 'Saved section list differs from the plan.')
        page_count = 0
        for key, state in manifest['sections'].items():
            section = key.split('/')[1]
            offset = 0
            included_count = 0
            seen = set()
            fingerprints = []
            for page in state['pages']:
                expected_path = f'raw/{key}/{offset:04d}.json'
                if page['path'] != expected_path or page['offset'] != offset:
                    raise CollectorError('INVALID_STATE', 'Page sequence is not contiguous.')
                path = safe_path(run_dir, page['path'])
                if hashlib.sha256(path.read_bytes()).hexdigest() != page['sha256']:
                    raise CollectorError('INVALID_STATE', 'Raw page hash mismatch; resume stopped.')
                payload = read_json(path)
                records = _records(payload, section)
                if page['record_count'] != len(records) or page['included_indices'] != _included(records, section, _window(plan), seen) or page['fingerprint'] != _fingerprint(records, section):
                    raise CollectorError('INVALID_STATE', 'Stored record selection does not match the raw page.')
                fingerprints.append(page['fingerprint'])
                included_count += len(page['included_indices'])
                offset += PAGE_SIZE if section in PAGED else 1
                page_count += 1
            if state['next_offset'] != offset or state['included_records'] != included_count:
                raise CollectorError('INVALID_STATE', 'Checkpoint counts do not match stored pages.')
            if state['status'] in ('COLLECTED', 'EMPTY', 'PARTIAL_LIMIT', 'PARTIAL_REPEATED_PAGE'):
                if not state['pages']:
                    raise CollectorError('INVALID_STATE', 'Completed section has no saved API page.')
                last = state['pages'][-1]
                is_partial = section in PAGED and last['record_count'] == PAGE_SIZE and last['offset'] == MAX_OFFSET
                is_repeated = section in PAGED and last['record_count'] > 0 and fingerprints[-1] in fingerprints[:-1]
                is_complete = section not in PAGED or last['record_count'] < PAGE_SIZE
                expected_status = 'PARTIAL_REPEATED_PAGE' if is_repeated else ('PARTIAL_LIMIT' if is_partial else ('COLLECTED' if included_count else 'EMPTY'))
                if not (is_partial or is_complete or is_repeated) or state['status'] != expected_status:
                    raise CollectorError('INVALID_STATE', 'Completion status is inconsistent with the saved pages.')
        if manifest['status'] == 'COLLECTED' and any(state['status'] not in ('COLLECTED', 'EMPTY') for state in manifest['sections'].values()):
            raise CollectorError('INVALID_STATE', 'Run completion is inconsistent with section statuses.')
        return {'status': 'VALID', 'pages_checked': page_count, 'collection_status': manifest['status'], 'manifest': manifest}
    except (KeyError, TypeError, ValueError, OSError):
        raise CollectorError('INVALID_STATE', 'Collection manifest is malformed or a page is missing.') from None


def collect(output_root: Path, plan: dict, client, *, resume: bool = False, max_requests: int = 1000) -> dict:
    run_dir = safe_path(output_root, plan['run_id'])
    manifest_path = safe_path(run_dir, 'manifest.json')
    if manifest_path.exists():
        if not resume:
            raise CollectorError('EXISTS', 'This run already exists; use --resume or choose another selection.')
        manifest = validate_run(run_dir, plan)['manifest']
    else:
        manifest = {'version': 1, 'plan': plan, 'status': 'PLANNED', 'sections': {
            row['handle'] + '/' + section: {'status': 'PENDING', 'next_offset': 0, 'included_records': 0, 'pages': []}
            for row in plan['channels'] for section in plan['sections']}}
    pending = {key: state for key, state in manifest['sections'].items() if state['status'] not in ('COLLECTED', 'EMPTY', 'PARTIAL_LIMIT', 'PARTIAL_REPEATED_PAGE')}
    if not pending:
        return manifest
    required = sum((MAX_OFFSET - state['next_offset']) // PAGE_SIZE + 1 if key.split('/')[1] in PAGED else 1 for key, state in pending.items())
    if required > max_requests:
        raise CollectorError('BUDGET_LIMIT', 'Conservative request budget exceeds max_requests; narrow the selection or review the local cap.')
    # Check access before creating any raw data directory or issuing a data call.
    access = client.preflight(len({key.split('/')[0] for key in pending}), required, sorted({key.split('/')[1] for key in pending}), _window(plan))
    manifest['access'] = access
    manifest['status'] = 'RUNNING'
    manifest.pop('message', None)
    atomic_json(manifest_path, manifest)
    try:
        for key, state in pending.items():
            handle, section = key.split('/')
            state['status'] = 'RUNNING'
            seen = set()
            for previous in state['pages']:
                for record in _records(read_json(safe_path(run_dir, previous['path'])), section):
                    seen.add(_identity(record, section))
            while True:
                offset = state['next_offset']
                params = _parameters(section, handle, offset, _window(plan))
                payload = client.get('/channels/' + section, params)
                records = _records(payload, section)
                included = _included(records, section, _window(plan), seen)
                fingerprint = _fingerprint(records, section)
                repeated = bool(records) and fingerprint in {page['fingerprint'] for page in state['pages']}
                relative = f'raw/{key}/{offset:04d}.json'
                digest = atomic_json(safe_path(run_dir, relative), payload)
                page = {'path': relative, 'sha256': digest, 'offset': offset, 'record_count': len(records), 'included_indices': included, 'fingerprint': fingerprint,
                        'endpoint': '/channels/' + section, 'parameters': params, 'collected_at': datetime.now(timezone.utc).isoformat(),
                        'time_basis': 'CURRENT_SNAPSHOT' if section in ('get', 'stat') else 'REQUESTED_WINDOW'}
                state['pages'].append(page)
                state['included_records'] += len(included)
                state['next_offset'] += PAGE_SIZE if section in PAGED else 1
                if repeated:
                    state['status'] = 'PARTIAL_REPEATED_PAGE'
                elif section not in PAGED or len(records) < PAGE_SIZE:
                    state['status'] = 'COLLECTED' if state['included_records'] else 'EMPTY'
                elif offset >= MAX_OFFSET:
                    state['status'] = 'PARTIAL_LIMIT'
                atomic_json(manifest_path, manifest)
                if state['status'] != 'RUNNING':
                    break
        manifest['status'] = 'PARTIAL' if any(state['status'].startswith('PARTIAL_') for state in manifest['sections'].values()) else 'COLLECTED'
    except CollectorError as error:
        state['status'] = error.status
        manifest['status'] = error.status
        manifest['message'] = str(error)
    except KeyboardInterrupt:
        state['status'] = 'INTERRUPTED'
        manifest['status'] = 'INTERRUPTED'
    manifest['updated_at'] = datetime.now(timezone.utc).isoformat()
    atomic_json(manifest_path, manifest)
    return manifest


def summarize(manifest: dict) -> dict:
    return {'run_id': manifest['plan']['run_id'], 'status': manifest['status'], 'window': manifest['plan']['window'],
            'sections': [{'handle': key.split('/')[0], 'section': key.split('/')[1], 'status': state['status'],
                          'included_records': state['included_records'], 'pages': len(state['pages']),
                          'time_basis': 'CURRENT_SNAPSHOT' if key.split('/')[1] in ('get', 'stat') else 'REQUESTED_WINDOW'}
                         for key, state in manifest['sections'].items()]}
