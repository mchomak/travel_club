"""Normalized exports derived exclusively from checkpointed official API JSON."""
from __future__ import annotations

import csv
import io
import re
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from urllib.parse import urlencode

from .core import MOSCOW, atomic_bytes, csv_cell, read_json, safe_path

METRIC_COLUMNS = 'run_id company_id channel_id handle section_id metric_name_raw metric_key value_raw value_numeric unit precision period_start period_end period_label_raw captured_at source_url source_type evidence_status availability extraction_method evidence_path notes'.split()
IDENTITY = ['run_id', 'company_id', 'channel_id', 'handle', 'section_id']
EVIDENCE = ['captured_at', 'source_url', 'source_type', 'evidence_status', 'availability', 'extraction_method', 'evidence_path', 'notes']
POST_COLUMNS = IDENTITY + ['post_id', 'published_at', 'views', 'link', 'api_channel_id', 'forwarded_from', 'is_deleted', 'text_excerpt', 'excerpt_truncated'] + EVIDENCE
MENTION_COLUMNS = IDENTITY + ['mention_id', 'mention_type', 'forward_id', 'source_post_id', 'post_id', 'post_link', 'post_date', 'referring_channel_id'] + EVIDENCE
COVERAGE_COLUMNS = IDENTITY + ['status', 'included_records', 'pages', 'period_start', 'period_end', 'time_basis'] + EVIDENCE
COMPANY_COLUMNS = ['run_id', 'company_id', 'company_name', 'channels_selected', 'sections_selected', 'sections_collected', 'sections_empty', 'sections_incomplete', 'status'] + EVIDENCE
REGISTRY_COLUMNS = ['run_id', 'company_id', 'company_name', 'channel_id', 'handle', 'source_id', 'status'] + EVIDENCE
STAT_UNITS = {
    'participants_count': 'people', 'avg_post_reach': 'views', 'adv_post_reach_12h': 'views', 'adv_post_reach_24h': 'views',
    'adv_post_reach_48h': 'views', 'err_percent': 'percent', 'err24_percent': 'percent', 'er_percent': 'percent',
    'daily_reach': 'views', 'ci_index': '', 'mentions_count': 'count', 'forwards_count': 'count',
    'mentioning_channels_count': 'count', 'posts_count': 'count',
}
DYNAMIC_UNITS = {'participants_count': 'people', 'views_count': 'views', 'avg_posts_reach': 'views', 'er': 'percent', 'err': 'percent', 'err24': 'percent'}
EXPORT_NAMES = {'metrics_all.csv', 'posts_all.csv', 'timeseries_all.csv', 'mentions_all.csv', 'sections_coverage.csv', 'companies_coverage.csv', 'channels_registry.csv', 'report.md'}


def _scalar(value):
    if value is None or isinstance(value, (dict, list)):
        return ''
    if isinstance(value, bool):
        return str(value).lower()
    return str(value)


def _numeric(value) -> tuple[str, str]:
    try:
        if isinstance(value, bool) or value is None:
            return '', ''
        number = Decimal(str(value))
        if not number.is_finite() or len(number.as_tuple().digits) > 100 or abs(number.as_tuple().exponent) > 100:
            return '', ''
        return format(number, 'f'), str(max(0, -number.as_tuple().exponent))
    except (InvalidOperation, ValueError):
        return '', ''


def _timestamp(value) -> str:
    try:
        return datetime.fromtimestamp(float(value), MOSCOW).isoformat()
    except (TypeError, ValueError, OverflowError, OSError):
        return ''


def _csv_bytes(columns: list[str], rows: list[dict]) -> bytes:
    stream = io.StringIO(newline='')
    writer = csv.writer(stream, lineterminator='\n')
    writer.writerow(columns)
    for row in rows:
        cells = []
        for column in columns:
            value = _scalar(row.get(column, ''))
            # Only canonical generated numeric values may retain a leading minus.
            cells.append(value if column == 'value_numeric' and re.fullmatch(r'-?\d+(?:\.\d+)?', value) else csv_cell(value))
        writer.writerow(cells)
    return stream.getvalue().encode('utf-8-sig')


def export_run(run_dir, manifest: dict) -> dict[str, str]:
    from .runner import DYNAMICS, _records

    plan = manifest['plan']
    metrics, posts, timeseries, mentions, coverage, registry, companies = [], [], [], [], [], [], []
    channels = {row['handle']: row for row in plan['channels']}
    for key, state in manifest['sections'].items():
        handle, section = key.split('/')
        channel = channels[handle]
        coverage_note = '' if state['status'] in ('COLLECTED', 'EMPTY') else ' Section coverage is incomplete: ' + state['status'] + '.'
        identity = {'run_id': manifest['run_id'], 'company_id': channel.get('company_id', ''), 'channel_id': channel.get('channel_id', ''), 'handle': handle, 'section_id': section}
        evidence = {'source_type': 'SECONDARY', 'extraction_method': 'OFFICIAL_API', 'availability': 'AVAILABLE', 'evidence_status': 'API_CAPTURED'}
        first_page = state['pages'][0] if state['pages'] else None
        coverage.append({**identity, **evidence, 'status': state['status'], 'included_records': state['included_records'], 'pages': len(state['pages']),
                         'period_start': plan['window']['start'], 'period_end': plan['window']['end_exclusive'],
                         'time_basis': 'CURRENT_SNAPSHOT' if section in ('get', 'stat') else 'REQUESTED_WINDOW',
                         'captured_at': first_page['collected_at'] if first_page else '', 'source_url': 'https://api.tgstat.ru/channels/' + section,
                         'evidence_path': first_page['path'] if first_page else 'run_manifest.json',
                         'availability': 'AVAILABLE' if state['status'] == 'COLLECTED' else ('EMPTY' if state['status'] == 'EMPTY' else 'INCOMPLETE'),
                         'evidence_status': 'API_CAPTURED' if first_page else 'NO_RAW_EVIDENCE',
                         'notes': 'Coverage from run_manifest.json; first raw page referenced where present.'})
        for page in state['pages']:
            payload = read_json(safe_path(run_dir, page['path']))
            records = _records(payload, section)
            base = {**identity, **evidence, 'captured_at': page['collected_at'], 'source_url': 'https://api.tgstat.ru' + page['endpoint'] + '?' + urlencode(page['parameters'])}
            for index in page['included_indices']:
                record = records[index]
                pointer = '/response/items/' + str(index) if section in ('posts', 'mentions', 'forwards') else ('/response/' + str(index) if section in DYNAMICS else '/response')
                evidence_path = page['path'] + '#' + pointer
                if section == 'posts':
                    text = record.get('text') if isinstance(record.get('text'), str) else ''
                    length = plan['post_excerpt_length']
                    posts.append({**base, 'post_id': record.get('id', ''), 'published_at': _timestamp(record.get('date')), 'views': record.get('views', ''),
                                  'link': record.get('link', ''), 'api_channel_id': record.get('channel_id', ''), 'forwarded_from': record.get('forwarded_from', ''),
                                  'is_deleted': record.get('is_deleted', ''), 'text_excerpt': text[:length], 'excerpt_truncated': len(text) > length,
                                  'evidence_path': evidence_path, 'notes': 'Public post excerpt only; no author/commenter identity extraction. Missing API fields remain blank.' + coverage_note})
                elif section in ('mentions', 'forwards'):
                    mapping = {'mention_id': 'mentionId', 'mention_type': 'mentionType', 'forward_id': 'forwardId', 'source_post_id': 'sourcePostId',
                               'post_id': 'postId', 'post_link': 'postLink', 'referring_channel_id': 'channelId'}
                    mentions.append({**base, **{target: record.get(source, '') for target, source in mapping.items()}, 'post_date': _timestamp(record.get('postDate')),
                                     'evidence_path': evidence_path, 'notes': 'Only documented channel/post references; no author/commenter identities.' + coverage_note})
                elif section == 'stat' or section in DYNAMICS:
                    names = [DYNAMICS[section]] if section in DYNAMICS else [name for name in STAT_UNITS if name in record]
                    for name in names:
                        raw_value = record[name]
                        numeric, precision = _numeric(raw_value)
                        if section in DYNAMICS:
                            period = datetime.fromisoformat(record['period']).replace(tzinfo=MOSCOW)
                            start, end, label = period.isoformat(), (period + timedelta(days=1)).isoformat(), record['period']
                            unit = DYNAMIC_UNITS[name]
                        else:
                            start = end = page['collected_at']
                            label, unit = 'CURRENT_SNAPSHOT', STAT_UNITS[name]
                        note = 'SECONDARY TGStat observation; not an independently verified primary metric.' + coverage_note
                        if section == 'views':
                            note += ' Daily total view deltas across all channel posts, not only posts published that day.'
                        if section in ('subscribers', 'err', 'err24'):
                            note += ' Value at the end of the daily period.'
                        if not unit:
                            note += ' Unit not confirmed; left blank.'
                        row = {**base, 'metric_name_raw': name, 'metric_key': name, 'value_raw': _scalar(raw_value), 'value_numeric': numeric, 'unit': unit,
                               'precision': precision, 'period_start': start, 'period_end': end, 'period_label_raw': label,
                               'evidence_path': evidence_path + '/' + name, 'availability': 'AVAILABLE' if numeric else 'UNPARSEABLE', 'notes': note}
                        metrics.append(row)
                        if section in DYNAMICS:
                            timeseries.append(row.copy())
    for channel in channels.values():
        rows = [row for row in coverage if row['handle'] == channel['handle']]
        first = next((row for row in rows if row['evidence_status'] == 'API_CAPTURED'), rows[0])
        registry.append({**{field: first.get(field, '') for field in EVIDENCE}, **channel, 'run_id': manifest['run_id'],
                         'status': 'COLLECTED' if all(row['status'] in ('COLLECTED', 'EMPTY') for row in rows) else 'INCOMPLETE',
                         'availability': 'AVAILABLE' if all(row['status'] in ('COLLECTED', 'EMPTY') for row in rows) else 'INCOMPLETE',
                         'notes': 'Company/channel attribution copied from input registry; referenced raw evidence confirms collection only.'})
    for company_id in sorted({row.get('company_id', '') for row in channels.values()}):
        selected = [row for row in registry if row['company_id'] == company_id]
        rows = [row for row in coverage if row['company_id'] == company_id]
        first = next((row for row in rows if row['evidence_status'] == 'API_CAPTURED'), rows[0])
        incomplete = sum(row['status'] not in ('COLLECTED', 'EMPTY') for row in rows)
        companies.append({**{field: first.get(field, '') for field in EVIDENCE}, 'run_id': manifest['run_id'], 'company_id': company_id,
                          'company_name': selected[0].get('company_name', ''), 'channels_selected': len(selected), 'sections_selected': len(rows),
                          'sections_collected': sum(row['status'] == 'COLLECTED' for row in rows), 'sections_empty': sum(row['status'] == 'EMPTY' for row in rows),
                          'sections_incomplete': incomplete, 'status': 'INCOMPLETE' if incomplete else 'COLLECTED',
                          'availability': 'INCOMPLETE' if incomplete else 'AVAILABLE',
                          'notes': 'Only companies/channels selected for this run; not coverage of the entire input register.'})
    tables = {'metrics_all.csv': (METRIC_COLUMNS, metrics), 'posts_all.csv': (POST_COLUMNS, posts), 'timeseries_all.csv': (METRIC_COLUMNS, timeseries),
              'mentions_all.csv': (MENTION_COLUMNS, mentions), 'sections_coverage.csv': (COVERAGE_COLUMNS, coverage),
              'companies_coverage.csv': (COMPANY_COLUMNS, companies), 'channels_registry.csv': (REGISTRY_COLUMNS, registry)}
    artifacts = {name: atomic_bytes(safe_path(run_dir, name), _csv_bytes(columns, rows)) for name, (columns, rows) in tables.items()}
    report = ['# TGStat collection snapshot', '', f'Run: `{manifest["run_id"]}`', '', f'Status: **{manifest["status"]}**', '',
              'All TGStat observations are **SECONDARY**. Raw JSON references and retrieval times are included in the tables.', '',
              f'Window: `{plan["window"]["start"]}` to `{plan["window"]["end_exclusive"]}` (exclusive).', '',
              '`get`/`stat` are current retrieval snapshots. Daily dynamics refer to their reported daily periods.', '',
              '| Table | Rows |', '|---|---:|']
    report.extend(f'| [{name}]({name}) | {len(rows)} |' for name, (_, rows) in tables.items())
    report.extend(['', 'Coverage includes only selected companies/channels. EMPTY means no returned in-window records, not proof of real-world absence.', '',
                   'No reaction/comment metrics or author/commenter identities are inferred. Public post excerpts may be truncated; original API JSON is retained.', '',
                   'The collector applies a local pagination cap and records partial/repeated-page stops explicitly. Metrics are not independently verified against primary sources.', ''])
    artifacts['report.md'] = atomic_bytes(safe_path(run_dir, 'report.md'), '\n'.join(report).encode('utf-8'))
    return artifacts
