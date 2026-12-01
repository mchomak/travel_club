import csv
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from tc_tgstat.core import CollectorError, Window
from tc_tgstat.runner import build_plan, collect, select_run, validate_run


METRIC_COLUMNS = 'run_id company_id channel_id handle section_id metric_name_raw metric_key value_raw value_numeric unit precision period_start period_end period_label_raw captured_at source_url source_type evidence_status availability extraction_method evidence_path notes'.split()


class ExportTests(unittest.TestCase):
    def setUp(self):
        self.window = Window.parse('2026-10-30', '2026-11-29')
        self.channels = [{'company_id': 'C01', 'company_name': '=DANGER()', 'channel_id': 'CH01', 'handle': 'travel_club'}]

    def client(self):
        client = Mock()
        client.preflight.return_value = {}
        payloads = {
            'stat': {'participants_count': 100, 'err_percent': 12.5, 'unknown_metric': 99},
            'views': [{'period': '2026-10-30', 'views_count': 123}],
            'posts': {'items': [{'id': 1, 'date': 1793307600, 'views': 42, 'link': 'https://t.me/travel_club/1', 'text': '=DANGER() more text', 'channel_id': 10, 'is_deleted': False, 'author_phone': 'do not export'}]},
            'mentions': {'items': [{'mentionId': 2, 'mentionType': '=FORMULA()', 'postId': 9, 'postLink': 'https://t.me/other_channel/9', 'postDate': 1793307600, 'channelId': 20}]},
        }
        client.get.side_effect = lambda endpoint, params: {'status': 'ok', 'response': payloads[endpoint.rsplit('/', 1)[-1]]}
        return client

    def read_csv(self, path):
        with path.open(encoding='utf-8-sig', newline='') as stream:
            reader = csv.DictReader(stream)
            return reader.fieldnames, list(reader)

    def test_normalized_tables_have_evidence_and_safe_cells(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / 'output'
            plan = build_plan(self.channels, ['stat', 'views', 'posts', 'mentions'], self.window, post_excerpt_length=9)
            result = collect(root, plan, self.client())
            run = root / result['run_id']
            self.assertTrue((run / 'run_manifest.json').is_file())
            expected = {'metrics_all.csv', 'posts_all.csv', 'timeseries_all.csv', 'mentions_all.csv', 'sections_coverage.csv', 'companies_coverage.csv', 'channels_registry.csv', 'report.md'}
            self.assertEqual(set(result['exports']), expected)
            headers, metrics = self.read_csv(run / 'metrics_all.csv')
            self.assertEqual(headers, METRIC_COLUMNS)
            self.assertEqual({row['metric_key'] for row in metrics}, {'participants_count', 'err_percent', 'views_count'})
            self.assertEqual(next(row for row in metrics if row['metric_key'] == 'err_percent')['unit'], 'percent')
            for row in metrics:
                self.assertEqual(row['source_type'], 'SECONDARY')
                self.assertEqual(row['extraction_method'], 'OFFICIAL_API')
                self.assertTrue((run / row['evidence_path'].split('#')[0]).is_file())
                path, pointer = row['evidence_path'].split('#')
                value = json.loads((run / path).read_text(encoding='utf-8'))
                for component in pointer.lstrip('/').split('/'):
                    value = value[int(component)] if isinstance(value, list) else value[component]
                self.assertEqual(str(value), row['value_raw'])
                self.assertNotIn('token=', row['source_url'])
            _, posts = self.read_csv(run / 'posts_all.csv')
            self.assertEqual(posts[0]['text_excerpt'], "'=DANGER()")
            self.assertEqual(posts[0]['excerpt_truncated'], 'true')
            self.assertEqual(posts[0]['views'], '42')
            self.assertNotIn('author_phone', posts[0])
            _, mentions = self.read_csv(run / 'mentions_all.csv')
            self.assertEqual(mentions[0]['mention_type'], "'=FORMULA()")
            _, registry = self.read_csv(run / 'channels_registry.csv')
            self.assertEqual(registry[0]['company_name'], "'=DANGER()")
            _, series = self.read_csv(run / 'timeseries_all.csv')
            self.assertEqual(series[0]['period_start'], '2026-10-30T00:00:00+03:00')
            self.assertEqual(series[0]['period_end'], '2026-10-31T00:00:00+03:00')
            self.assertEqual(validate_run(run)['status'], 'VALID')

    def test_explicit_run_id_resumes_only_the_selected_incomplete_snapshot(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            plan = build_plan(self.channels, ['posts'], self.window)
            client = self.client()
            client.get.side_effect = CollectorError('RATE_LIMITED')
            first = collect(root, plan, client)
            second = collect(root, plan, client)
            before = (root / second['run_id'] / 'run_manifest.json').read_bytes()
            result = collect(root, plan, self.client(), resume=True, run_id=first['run_id'])
            self.assertEqual(result['run_id'], first['run_id'])
            self.assertEqual(result['status'], 'COLLECTED')
            self.assertEqual((root / second['run_id'] / 'run_manifest.json').read_bytes(), before)

    def test_interrupted_export_is_completed_without_further_api_calls(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            plan = build_plan(self.channels, ['posts'], self.window)
            client = self.client()
            with patch('tc_tgstat.exports.atomic_bytes', side_effect=OSError('synthetic disk failure')):
                with self.assertRaises(OSError):
                    collect(root, plan, client)
            client.reset_mock()
            result = collect(root, plan, client, resume=True)
            self.assertEqual(result['export_status'], 'READY')
            client.preflight.assert_not_called()
            client.get.assert_not_called()
            self.assertEqual(validate_run(root / result['run_id'])['status'], 'VALID')

    def test_failed_data_call_produces_no_fabricated_metric_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            client = self.client()
            client.get.side_effect = CollectorError('RATE_LIMITED')
            result = collect(root, build_plan(self.channels, ['posts'], self.window), client)
            run = root / result['run_id']
            for name in ('metrics_all.csv', 'posts_all.csv', 'timeseries_all.csv', 'mentions_all.csv'):
                self.assertEqual(self.read_csv(run / name)[1], [])
            coverage = self.read_csv(run / 'sections_coverage.csv')[1][0]
            self.assertEqual(coverage['evidence_status'], 'NO_RAW_EVIDENCE')
            self.assertEqual(coverage['evidence_path'], 'run_manifest.json')
            self.assertEqual(coverage['availability'], 'INCOMPLETE')
            self.assertFalse((run / 'raw').exists())

    def test_zero_excerpt_length_omits_text_but_preserves_raw_evidence(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            result = collect(root, build_plan(self.channels, ['posts'], self.window, post_excerpt_length=0), self.client())
            run = root / result['run_id']
            post = self.read_csv(run / 'posts_all.csv')[1][0]
            self.assertEqual(post['text_excerpt'], '')
            self.assertEqual(post['excerpt_truncated'], 'true')
            raw = json.loads((run / post['evidence_path'].split('#')[0]).read_text(encoding='utf-8'))
            self.assertEqual(raw['response']['items'][0]['text'], '=DANGER() more text')

    def test_repeated_new_collection_preserves_prior_snapshot(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            plan = build_plan(self.channels, ['posts'], self.window)
            first = collect(root, plan, self.client())
            before = (root / first['run_id'] / 'run_manifest.json').read_bytes()
            second = collect(root, plan, self.client())
            self.assertNotEqual(first['run_id'], second['run_id'])
            self.assertRegex(first['run_id'], r'^\d{8}T\d{12}Z-[0-9a-f]{8}$')
            self.assertEqual((root / first['run_id'] / 'run_manifest.json').read_bytes(), before)
            self.assertEqual(select_run(root, plan).name, second['run_id'])

    def test_resume_ambiguity_stops_before_network(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            plan = build_plan(self.channels, ['posts'], self.window)
            client = self.client()
            client.get.side_effect = CollectorError('RATE_LIMITED')
            collect(root, plan, client)
            collect(root, plan, client)
            client.reset_mock()
            with self.assertRaises(CollectorError) as caught:
                collect(root, plan, client, resume=True)
            self.assertEqual(caught.exception.status, 'AMBIGUOUS_RESUME')
            client.preflight.assert_not_called()

    def test_export_hash_validation_detects_tampering(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            result = collect(root, build_plan(self.channels, ['posts'], self.window), self.client())
            run = root / result['run_id']
            (run / 'posts_all.csv').write_text('corrupt', encoding='utf-8')
            with self.assertRaises(CollectorError):
                validate_run(run)


if __name__ == '__main__':
    unittest.main()
