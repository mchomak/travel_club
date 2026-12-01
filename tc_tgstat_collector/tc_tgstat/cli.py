from __future__ import annotations

import argparse
import contextlib
import csv
import getpass
import json
import os
import sys
import tomllib
from pathlib import Path

from .api import APIClient, SECTIONS
from .core import CollectorError, Window, atomic_json, csv_cell, read_json, safe_path
from .runner import build_plan, collect, finish_exports, load_channels, select_run, summarize, validate_run

DEFAULTS = {'input': 'input/channels.csv', 'output': 'output', 'start': '2026-10-30', 'end': '2026-11-29',
            'sections': list(SECTIONS), 'max_requests': 1000,
            'min_interval': 1.2, 'timeout': 30.0, 'max_retry_after': 30.0, 'post_excerpt_length': 280}


def private_path(root: Path, name: str) -> Path:
    private = root.resolve() / '.private'
    if private.resolve() != private:
        raise CollectorError('INVALID_PATH', 'The credential directory must not be a symlink or junction.')
    return safe_path(private, name)


def store_token(root: Path, token: str) -> None:
    if not token or any(ord(char) < 33 for char in token):
        raise CollectorError('INVALID_INPUT', 'The API token must be nonempty and contain no whitespace.')
    path = private_path(root, 'token.json')
    atomic_json(path, {'token': token})
    if os.name != 'nt':
        path.parent.chmod(0o700)
        path.chmod(0o600)


def load_token(root: Path) -> str:
    path = private_path(root, 'token.json')
    if not path.exists():
        raise CollectorError('AUTH_REQUIRED', 'Run login to store your official API token locally; nothing has been collected.')
    data = read_json(path)
    token = data.get('token') if isinstance(data, dict) else None
    if not isinstance(token, str) or not token or any(ord(char) < 33 for char in token):
        raise CollectorError('AUTH_REQUIRED', 'Local API credentials are invalid; run login again.')
    return token


@contextlib.contextmanager
def collection_lock(root: Path):
    path = private_path(root, 'collect.lock')
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        raise CollectorError('LOCKED', 'Another collection may be active. If it exited, inspect and remove only .private/collect.lock before resuming.') from None
    try:
        with os.fdopen(descriptor, 'w', encoding='utf-8') as stream:
            stream.write(str(os.getpid()))
        yield
    finally:
        path.unlink(missing_ok=True)


def _config(root: Path, name: str | None) -> dict:
    values = DEFAULTS.copy()
    path = safe_path(root, name or 'config.toml')
    if name or path.exists():
        try:
            with path.open('rb') as stream:
                config = tomllib.load(stream)
        except (OSError, tomllib.TOMLDecodeError):
            raise CollectorError('INVALID_INPUT', 'Cannot read collector TOML configuration.') from None
        if set(config) - set(DEFAULTS):
            raise CollectorError('INVALID_INPUT', 'Unknown configuration keys; credentials belong only in .private/token.json.')
        values.update(config)
    try:
        if not 1 <= int(values['max_requests']) <= 100000:
            raise ValueError
        for key, lower, upper in (('min_interval', 1.0, 60), ('timeout', 1, 60), ('max_retry_after', 0, 60)):
            if not lower <= float(values[key]) <= upper:
                raise ValueError
        if not isinstance(values['sections'], list) or not all(isinstance(section, str) for section in values['sections']):
            raise ValueError
        # Configured writes stay inside this standalone collector, away from sibling apps.
        output = safe_path(root, values['output'])
        protected = ('input', 'discovery', 'reports', 'tc_tgstat', 'tests', '.private')
        if any(output.is_relative_to((root / item).resolve()) for item in protected):
            raise ValueError
    except (ValueError, TypeError):
        raise CollectorError('INVALID_INPUT', 'Invalid collector configuration or protected output directory.') from None
    return values


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description='Official TGStat API collector; no website scraping or browser automation.')
    subcommands = result.add_subparsers(dest='command', required=True)
    for command in ('login', 'discover', 'collect', 'report', 'validate'):
        sub = subcommands.add_parser(command)
        sub.add_argument('--config', help='Collector-relative TOML path; never put credentials here.')
        sub.add_argument('--company', action='append', help='Exact company ID or name; repeatable.')
        sub.add_argument('--handle', action='append', help='Public handle or channel URL; repeatable.')
        sub.add_argument('--section', action='append', choices=SECTIONS)
        sub.add_argument('--start', help='Inclusive date/time in Moscow if no offset is supplied.')
        sub.add_argument('--end', help='Exclusive date/time in Moscow if no offset is supplied.')
        sub.add_argument('--resume', action='store_true')
        sub.add_argument('--run-id', help='Exact saved snapshot for report/validate or collect --resume.')
        sub.add_argument('--limit', type=int, help='Maximum selected channels, not posts.')
        sub.add_argument('--dry-run', action='store_true', help='No credentials, network, or output files.')
        if command == 'report':
            sub.add_argument('--format', choices=('json', 'csv'), default='json')
    return result


def emit(value) -> None:
    print(json.dumps(value, ensure_ascii=False, indent=2))


def main(argv: list[str] | None = None, *, root: Path | None = None) -> int:
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    root = (root or Path(__file__).resolve().parents[1]).resolve()
    args = parser().parse_args(argv)
    try:
        if args.command == 'login':
            if args.dry_run:
                emit({'status': 'DRY_RUN', 'action': 'Store token locally in .private/token.json; no network validation.'})
            else:
                # getpass fallback can echo on redirected/noninteractive input; refuse it.
                import warnings
                with warnings.catch_warnings():
                    warnings.simplefilter('error', getpass.GetPassWarning)
                    try:
                        token = getpass.getpass('Official TGStat API token (hidden): ')
                    except (getpass.GetPassWarning, EOFError):
                        raise CollectorError('AUTH_REQUIRED', 'Login requires an interactive terminal with hidden input.') from None
                store_token(root, token)
                emit({'status': 'STORED_LOCALLY', 'message': 'API token stored in ignored .private/token.json; access has not been tested.'})
            return 0
        config = _config(root, args.config)
        if args.limit is not None and args.limit < 1:
            raise CollectorError('INVALID_INPUT', '--limit must be positive.')
        channels = load_channels(safe_path(root, config['input']), args.company, args.handle, args.limit)
        plan = build_plan(channels, args.section or config['sections'], Window.parse(args.start or config['start'], args.end or config['end']), post_excerpt_length=config['post_excerpt_length'])
        if args.dry_run:
            emit({'status': 'DRY_RUN', **plan})
            return 0
        if args.command == 'discover':
            emit({'status': 'LOCAL_INPUT_DISCOVERY', 'collection_status': 'NOT_COLLECTED', 'channels': channels,
                  'message': 'Local verified content-channel registry only; no TGStat existence check or website discovery was performed.'})
            return 0
        output_root = safe_path(root, config['output'])
        if args.command in ('report', 'validate'):
            run_dir = select_run(output_root, plan, run_id=args.run_id)
            if run_dir is None:
                emit({'status': 'VALID_INPUT_ONLY' if args.command == 'validate' else 'NO_SAVED_RUN', 'collection_status': 'NOT_COLLECTED', 'plan': plan})
                return 0
            checked = validate_run(run_dir, plan)
            if args.command == 'validate':
                emit({key: value for key, value in checked.items() if key != 'manifest'})
            else:
                if checked['export_status'] != 'READY':
                    with collection_lock(root):
                        checked = validate_run(run_dir, plan)
                        finish_exports(run_dir, checked['manifest'])
                summary = summarize(checked['manifest'])
                if args.format == 'csv':
                    columns = ('handle', 'section', 'status', 'included_records', 'pages', 'time_basis')
                    writer = csv.writer(sys.stdout, lineterminator='\n')
                    writer.writerow(columns)
                    writer.writerows([csv_cell(row[column]) for column in columns] for row in summary['sections'])
                else:
                    emit(summary)
            return 0
        token = load_token(root)
        client = APIClient(token, min_interval=float(config['min_interval']), timeout=float(config['timeout']), max_retry_after=float(config['max_retry_after']))
        with collection_lock(root):
            manifest = collect(output_root, plan, client, resume=args.resume, max_requests=int(config['max_requests']), run_id=args.run_id)
        emit(summarize(manifest))
        return 0 if manifest['status'] == 'COLLECTED' else 2
    except CollectorError as error:
        emit({'status': error.status, 'message': str(error)})
        return 2
    except KeyboardInterrupt:
        emit({'status': 'INTERRUPTED', 'message': 'Stopped; saved checkpoints can be resumed.'})
        return 130
    except (OSError, ValueError, TypeError):
        # Paths, provider messages, and token-bearing exceptions never reach stdout.
        emit({'status': 'LOCAL_ERROR', 'message': 'Local file/configuration operation failed; no raw exception was logged.'})
        return 2
