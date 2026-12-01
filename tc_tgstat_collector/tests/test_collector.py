import tempfile
import unittest
from pathlib import Path

from tc_tgstat.core import CollectorError, Window, normalize_handle, safe_path, redact, csv_cell


class CoreTests(unittest.TestCase):
    def test_moscow_half_open_window(self):
        window = Window.parse('2026-10-30', '2026-11-29')
        self.assertEqual(window.start.isoformat(), '2026-10-30T00:00:00+03:00')
        self.assertTrue(window.contains('2026-10-29T21:00:00+00:00'))
        self.assertFalse(window.contains('2026-11-28T21:00:00+00:00'))
        with self.assertRaises(CollectorError):
            Window.parse('2026-11-29', '2026-10-30')

    def test_handle_normalization_rejects_foreign_hosts_and_traversal(self):
        for value in ('@Travel_Club', 'https://t.me/s/Travel_Club?before=5', 'https://tgstat.ru/channel/@Travel_Club'):
            self.assertEqual(normalize_handle(value), 'travel_club')
        for value in ('../private', 'https://evil.test/travel_club', 'https://t.me.evil.test/travel_club', 'https://t.me/a/b/c', 'name;rm'):
            with self.assertRaises(CollectorError):
                normalize_handle(value)

    def test_safe_output_paths(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(CollectorError):
                safe_path(Path(directory), '../escape.json')

    def test_redacts_nested_tokens_and_formula_cells(self):
        self.assertEqual(redact({'token': 'secret', 'data': 'url?token=secret', 'Authorization': 'Bearer secret'}, 'secret'),
                         {'token': '[REDACTED]', 'data': 'url?token=[REDACTED]', 'Authorization': '[REDACTED]'})
        self.assertEqual(csv_cell(' \t=HYPERLINK("evil")'), '\' \t=HYPERLINK("evil")')
        self.assertEqual(csv_cell('\ufeff\x00=HYPERLINK("evil")'), '\'\ufeff\x00=HYPERLINK("evil")')


if __name__ == '__main__':
    unittest.main()
