import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from tc_tgstat.core import CollectorError, Window
from tc_tgstat.runner import collect, build_plan, validate_run


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.window = Window.parse('2026-10-30', '2026-11-29')
        self.channels = [{'company_id': 'C01', 'company_name': '=DANGER()', 'handle': 'travel_club'}]

    def test_paywall_creates_no_collection_output(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            client.preflight.side_effect = CollectorError('PAYWALL')
            with self.assertRaises(CollectorError):
                collect(Path(directory) / 'output', build_plan(self.channels, ['posts'], self.window), client)
            client.get.assert_not_called()
            self.assertFalse((Path(directory) / 'output').exists())

    def test_resume_skips_completed_page_and_filters_boundary(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            client.preflight.return_value = {'service_key': 'api_stat_m'}
            client.get.return_value = {'status': 'ok', 'response': {'items': [
                {'id': 1, 'date': 1793307600},  # 2026-10-30 00:00 Moscow
                {'id': 2, 'date': 1795899600},  # 2026-11-29 00:00 Moscow, excluded
            ]}}
            plan = build_plan(self.channels, ['posts'], self.window)
            manifest = collect(Path(directory), plan, client)
            self.assertEqual(manifest['sections']['travel_club/posts']['included_records'], 1)
            self.assertEqual(manifest['status'], 'COLLECTED')
            with self.assertRaises(CollectorError) as caught:
                collect(Path(directory), plan, client, resume=True)
            self.assertEqual(client.get.call_count, 1)
            self.assertEqual(caught.exception.status, 'NO_INCOMPLETE_RUN')

    def test_resume_checks_hashes_before_network(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            client = Mock()
            client.preflight.return_value = {}
            client.get.return_value = {'status': 'ok', 'response': {'items': []}}
            plan = build_plan(self.channels, ['posts'], self.window)
            manifest = collect(root, plan, client)
            page = root / manifest['run_id'] / manifest['sections']['travel_club/posts']['pages'][0]['path']
            page.write_text('{}', encoding='utf-8')
            client.reset_mock()
            with self.assertRaises(CollectorError) as caught:
                collect(root, plan, client, resume=True)
            self.assertEqual(caught.exception.status, 'INVALID_STATE')
            client.preflight.assert_not_called()

    def test_interrupted_run_resumes_after_checkpoint(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            client.preflight.return_value = {}
            first = {'status': 'ok', 'response': {'items': [{'id': index, 'date': 1793307600} for index in range(50)]}}
            client.get.side_effect = [first, CollectorError('RATE_LIMITED')]
            plan = build_plan(self.channels, ['posts'], self.window)
            result = collect(Path(directory), plan, client)
            self.assertEqual(result['status'], 'RATE_LIMITED')
            client.get.side_effect = None
            client.get.return_value = {'status': 'ok', 'response': {'items': []}}
            result = collect(Path(directory), plan, client, resume=True)
            self.assertEqual(client.get.call_args.args[1]['offset'], 50)
            self.assertEqual(result['status'], 'COLLECTED')
            self.assertEqual(result['sections']['travel_club/posts']['included_records'], 50)

    def test_subscriber_dynamics_use_timestamps_and_local_period_filter(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            client.preflight.return_value = {}
            client.get.return_value = {'status': 'ok', 'response': [
                {'period': '2026-10-29', 'participants_count': 5},
                {'period': '2026-10-30', 'participants_count': 6},
                {'period': '2026-11-29', 'participants_count': 7},
            ]}
            plan = build_plan(self.channels, ['subscribers'], self.window)
            result = collect(Path(directory), plan, client)
            self.assertEqual(client.get.call_args.args[1], {'channelId': '@travel_club', 'startDate': 1793307600, 'endDate': 1795899599, 'group': 'day'})
            self.assertEqual(result['sections']['travel_club/subscribers']['included_records'], 1)

    def test_missing_record_date_stops_with_schema_status(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            client.preflight.return_value = {}
            client.get.return_value = {'status': 'ok', 'response': {'items': [{'id': 1}]}}
            result = collect(Path(directory), build_plan(self.channels, ['posts'], self.window), client)
            self.assertEqual(result['status'], 'SCHEMA_ERROR')
            self.assertEqual(result['sections']['travel_club/posts']['included_records'], 0)

    def test_snapshot_is_not_labeled_as_historical(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            client.preflight.return_value = {}
            client.get.return_value = {'status': 'ok', 'response': {'participants_count': 100}}
            result = collect(Path(directory), build_plan(self.channels, ['stat'], self.window), client)
            page = result['sections']['travel_club/stat']['pages'][0]
            self.assertEqual(page['time_basis'], 'CURRENT_SNAPSHOT')
            self.assertNotIn('startTime', page['parameters'])

    def test_request_budget_fails_before_network(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            with self.assertRaises(CollectorError) as caught:
                collect(Path(directory), build_plan(self.channels, ['posts'], self.window), client, max_requests=1)
            self.assertEqual(caught.exception.status, 'BUDGET_LIMIT')
            client.preflight.assert_not_called()

    def test_full_offset_cap_reports_partial_without_requesting_offset_1050(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            client.preflight.return_value = {}
            client.get.side_effect = [{'status': 'ok', 'response': {'items': [{'id': index, 'date': 1793307600} for index in range(offset, offset + 50)]}} for offset in range(0, 1050, 50)]
            result = collect(Path(directory), build_plan(self.channels, ['posts'], self.window), client)
            self.assertEqual(result['status'], 'PARTIAL')
            self.assertEqual(result['sections']['travel_club/posts']['status'], 'PARTIAL_LIMIT')
            self.assertEqual(client.get.call_count, 21)
            self.assertEqual(client.get.call_args.args[1]['offset'], 1000)
            self.assertEqual(validate_run(Path(directory) / result['run_id'])['status'], 'VALID')

    def test_tampered_completion_cannot_skip_pending_pages(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            client.preflight.return_value = {}
            client.get.side_effect = CollectorError('RATE_LIMITED')
            plan = build_plan(self.channels, ['posts'], self.window)
            result = collect(Path(directory), plan, client)
            path = Path(directory) / result['run_id'] / 'run_manifest.json'
            manifest = json.loads(path.read_text(encoding='utf-8'))
            manifest['sections']['travel_club/posts']['status'] = 'COLLECTED'
            manifest['status'] = 'COLLECTED'
            path.write_text(json.dumps(manifest), encoding='utf-8')
            client.reset_mock()
            with self.assertRaises(CollectorError):
                collect(Path(directory), plan, client, resume=True)
            client.preflight.assert_not_called()

    def test_mentions_and_forwards_use_documented_post_date_and_date_parameters(self):
        for section, key in (('mentions', 'mentionId'), ('forwards', 'forwardId')):
            with self.subTest(section=section), tempfile.TemporaryDirectory() as directory:
                client = Mock()
                client.preflight.return_value = {}
                client.get.return_value = {'status': 'ok', 'response': {'items': [{key: 1, 'postDate': 1793307600}, {key: 2, 'postDate': 1795899600}]}}
                result = collect(Path(directory), build_plan(self.channels, [section], self.window), client)
                self.assertEqual(result['sections']['travel_club/' + section]['included_records'], 1)
                self.assertEqual(client.get.call_args.args[1], {'channelId': '@travel_club', 'limit': 50, 'offset': 0, 'startDate': 1793307600, 'endDate': 1795899599})

    def test_repeated_page_stops_and_does_not_double_count(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            client.preflight.return_value = {}
            client.get.return_value = {'status': 'ok', 'response': {'items': [{'id': index, 'date': 1793307600} for index in range(50)]}}
            plan = build_plan(self.channels, ['posts'], self.window)
            result = collect(Path(directory), plan, client)
            self.assertEqual(result['status'], 'PARTIAL')
            self.assertEqual(result['sections']['travel_club/posts']['status'], 'PARTIAL_REPEATED_PAGE')
            self.assertEqual(result['sections']['travel_club/posts']['included_records'], 50)
            self.assertEqual(client.get.call_count, 2)
            self.assertEqual(validate_run(Path(directory) / result['run_id'])['status'], 'VALID')

    def test_confirmed_err_sections_are_plannable(self):
        for section in ('err', 'err24'):
            with self.subTest(section=section):
                self.assertEqual(build_plan(self.channels, [section], self.window)['sections'], [section])

    def test_confirmed_dynamics_preserve_metrics_and_use_daily_date_query(self):
        for section, metric in (('views', 'views_count'), ('avg-posts-reach', 'avg_posts_reach'), ('er', 'er'), ('err', 'err'), ('err24', 'err24')):
            with self.subTest(section=section), tempfile.TemporaryDirectory() as directory:
                client = Mock()
                client.preflight.return_value = {}
                client.get.return_value = {'status': 'ok', 'response': [{'period': '2026-10-30', metric: 12}, {'period': '2026-11-29', metric: 99}]}
                plan = build_plan(self.channels, [section], self.window)
                result = collect(Path(directory), plan, client)
                self.assertEqual(client.get.call_args.args[1], {'channelId': '@travel_club', 'startDate': 1793307600, 'endDate': 1795899599, 'group': 'day'})
                self.assertEqual(result['sections']['travel_club/' + section]['included_records'], 1)
                self.assertEqual(validate_run(Path(directory) / result['run_id'])['status'], 'VALID')

    def test_missing_dynamics_metric_fails_explicitly(self):
        with tempfile.TemporaryDirectory() as directory:
            client = Mock()
            client.preflight.return_value = {}
            client.get.return_value = {'status': 'ok', 'response': [{'period': '2026-10-30'}]}
            result = collect(Path(directory), build_plan(self.channels, ['views'], self.window), client)
            self.assertEqual(result['status'], 'SCHEMA_ERROR')


if __name__ == '__main__':
    unittest.main()
