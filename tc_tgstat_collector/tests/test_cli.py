import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tc_tgstat.cli import main, store_token, load_token
from tc_tgstat.core import CollectorError
from tc_tgstat.core import Window
from tc_tgstat.runner import build_plan, collect, load_channels


class CLITests(unittest.TestCase):
    def make_input(self, root):
        (root / 'input').mkdir()
        (root / 'input/channels.csv').write_text('company_id,company_name,handle,account_type,link_status\nC01,Club,travel_club,CONTENT_CHANNEL,VERIFIED\nC02,Contact,travel_help,CONTACT_PROFILE,VERIFIED\nC03,Unknown,travel_unknown,CONTENT_CHANNEL,NEEDS_CONFIRMATION\n', encoding='utf-8')

    def test_dry_run_does_not_load_credentials_or_create_output(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.make_input(root)
            output = io.StringIO()
            with contextlib.redirect_stdout(output), patch('tc_tgstat.cli.load_token', side_effect=AssertionError('token accessed')):
                self.assertEqual(main(['collect', '--dry-run'], root=root), 0)
            result = json.loads(output.getvalue())
            self.assertEqual(len(result['channels']), 1)
            self.assertEqual(result['channels'][0]['handle'], 'travel_club')
            self.assertFalse((root / 'output').exists())
            self.assertFalse((root / '.private').exists())

    def test_login_stores_token_only_in_private_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = io.StringIO()
            with contextlib.redirect_stdout(output), patch('tc_tgstat.cli.getpass.getpass', return_value='token-keep-secret'):
                self.assertEqual(main(['login'], root=root), 0)
            self.assertNotIn('token-keep-secret', output.getvalue())
            self.assertEqual(load_token(root), 'token-keep-secret')
            self.assertEqual([str(path.relative_to(root)).replace('\\', '/') for path in root.rglob('*') if path.is_file()], ['.private/token.json'])

    def test_missing_token_returns_auth_required_without_outputs(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.make_input(root)
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(main(['collect'], root=root), 2)
            self.assertEqual(json.loads(output.getvalue())['status'], 'AUTH_REQUIRED')
            self.assertFalse((root / 'output').exists())

    def test_no_saved_data_is_not_claimed_as_collected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.make_input(root)
            for command in ('discover', 'report', 'validate'):
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    self.assertEqual(main([command], root=root), 0)
                result = json.loads(output.getvalue())
                self.assertEqual(result['collection_status'], 'NOT_COLLECTED')

    def test_private_directory_cannot_redirect_token_into_public_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            public = root / 'reports'
            public.mkdir()
            try:
                (root / '.private').symlink_to(public, target_is_directory=True)
            except OSError:
                self.skipTest('Creating symlinks is unavailable for this Windows user.')
            with self.assertRaises(CollectorError) as caught:
                store_token(root, 'token-keep-secret')
            self.assertEqual(caught.exception.status, 'INVALID_PATH')
            self.assertEqual(list(public.iterdir()), [])

    def test_report_finishes_interrupted_exports_without_credentials(self):
        from unittest.mock import Mock
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.make_input(root)
            plan = build_plan(load_channels(root / 'input/channels.csv'), ['posts'], Window.parse('2026-10-30', '2026-11-29'))
            client = Mock()
            client.preflight.return_value = {}
            client.get.return_value = {'status': 'ok', 'response': {'items': [{'id': 1, 'date': 1793307600}]}}
            with patch('tc_tgstat.exports.atomic_bytes', side_effect=OSError('synthetic disk failure')):
                with self.assertRaises(OSError):
                    collect(root / 'output', plan, client)
            run = next((root / 'output').iterdir())
            output = io.StringIO()
            with contextlib.redirect_stdout(output), patch('tc_tgstat.cli.load_token', side_effect=AssertionError('token accessed')), patch('tc_tgstat.cli.APIClient', side_effect=AssertionError('network client created')):
                self.assertEqual(main(['report', '--section', 'posts', '--run-id', run.name], root=root), 0)
            result = json.loads(output.getvalue())
            self.assertEqual(result['run_id'], run.name)
            self.assertEqual(result['export_status'], 'READY')
            self.assertTrue((run / 'posts_all.csv').is_file())
            self.assertFalse((root / '.private/token.json').exists())


if __name__ == '__main__':
    unittest.main()
