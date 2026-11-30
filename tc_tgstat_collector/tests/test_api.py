import unittest
from datetime import datetime, timezone
from unittest.mock import Mock

from tc_tgstat.api import APIClient, HTTPResponse, check_access
from tc_tgstat.core import CollectorError, Window


NOW = datetime(2026, 11, 30, 12, tzinfo=timezone.utc)


def usage(key='api_stat_m', channels='0/500', requests='0/100000', expires=1900000000):
    return {'status': 'ok', 'response': [{'serviceKey': key, 'title': 'Statistics', 'spentChannels': channels, 'spentRequests': requests, 'expiredAt': expires}]}


class AccessTests(unittest.TestCase):
    def test_paid_access_and_history(self):
        result = check_access(usage(), 8, 200, ['posts', 'subscribers'], Window.parse('2026-10-30', '2026-11-29'), NOW)
        self.assertEqual(result['service_key'], 'api_stat_m')

    def test_rejects_free_expired_insufficient_and_unknown(self):
        for payload in (usage(key='api_stat_free'), usage(expires=1), usage(expires='Infinity'), usage(channels='499/500'), usage(requests='99999/100000'), usage(key='unverified'), usage(channels='unknown')):
            with self.subTest(payload=payload), self.assertRaises(CollectorError) as caught:
                check_access(payload, 8, 200, ['posts'], Window.parse('2026-10-30', '2026-11-29'), NOW)
            self.assertEqual(caught.exception.status, 'PAYWALL')

    def test_s_cannot_supply_requested_history(self):
        for section in ('subscribers', 'mentions'):
            with self.subTest(section=section), self.assertRaises(CollectorError) as caught:
                check_access(usage(key='api_stat_s'), 1, 1, [section], Window.parse('2026-10-30', '2026-11-29'), NOW)
            self.assertEqual(caught.exception.status, 'PAYWALL')

    def test_rate_limit_waits_bounded_once_then_stops(self):
        transport = Mock(return_value=HTTPResponse(429, {'Retry-After': '3'}, b'quota'))
        sleep = Mock()
        client = APIClient('very-secret', transport=transport, sleep=sleep, min_interval=0)
        with self.assertRaises(CollectorError) as caught:
            client.get('/usage/stat')
        self.assertEqual(caught.exception.status, 'RATE_LIMITED')
        sleep.assert_called_once_with(3)
        self.assertEqual(transport.call_count, 1)

    def test_redirect_and_unknown_endpoint_are_rejected(self):
        client = APIClient('secret', transport=Mock(return_value=HTTPResponse(302, {'Location': 'https://evil.test'}, b'')), min_interval=0)
        with self.assertRaises(CollectorError) as caught:
            client.get('/usage/stat')
        self.assertEqual(caught.exception.status, 'NETWORK_ERROR')
        with self.assertRaises(CollectorError):
            client.get('/hidden/data')

    def test_api_error_does_not_expose_response_or_token(self):
        client = APIClient('secret', transport=Mock(return_value=HTTPResponse(403, {}, b'secret https://api.tgstat.ru?token=secret')), min_interval=0)
        with self.assertRaises(CollectorError) as caught:
            client.get('/usage/stat')
        self.assertNotIn('secret', str(caught.exception))

    def test_data_methods_cannot_run_before_preflight(self):
        transport = Mock()
        client = APIClient('secret', transport=transport, min_interval=0)
        with self.assertRaises(CollectorError) as caught:
            client.get('/channels/posts', {'channelId': '@travel_club'})
        self.assertEqual(caught.exception.status, 'PAYWALL')
        transport.assert_not_called()

    def test_preflight_rejection_makes_only_nonbillable_usage_call(self):
        import json
        transport = Mock(return_value=HTTPResponse(200, {}, json.dumps(usage(key='api_stat_free')).encode()))
        client = APIClient('secret', transport=transport, min_interval=0)
        with self.assertRaises(CollectorError):
            client.preflight(1, 21, ['posts'], Window.parse('2026-10-30', '2026-11-29'), NOW)
        self.assertEqual(transport.call_count, 1)
        self.assertEqual(transport.call_args.args[0], '/usage/stat')
        self.assertFalse(client.authorized)

    def test_long_retry_after_stops_without_sleep_or_retry(self):
        transport = Mock(return_value=HTTPResponse(429, {'Retry-After': '3600'}, b''))
        sleep = Mock()
        client = APIClient('secret', transport=transport, sleep=sleep, min_interval=0)
        with self.assertRaises(CollectorError):
            client.get('/usage/stat')
        sleep.assert_not_called()
        self.assertEqual(transport.call_count, 1)

    def test_response_secret_is_redacted_before_returning(self):
        client = APIClient('secret', transport=Mock(return_value=HTTPResponse(200, {}, b'{"status":"ok","response":{"text":"secret","token":"other"}}')), min_interval=0)
        self.assertEqual(client.get('/usage/stat')['response'], {'text': '[REDACTED]', 'token': '[REDACTED]'})

    def test_confirmed_err_methods_use_the_official_transport(self):
        transport = Mock(return_value=HTTPResponse(200, {}, b'{"status":"ok","response":[]}'))
        client = APIClient('secret', transport=transport, min_interval=0)
        client.authorized = True
        client.remaining_requests = 10
        for section in ('err', 'err24'):
            with self.subTest(section=section):
                self.assertEqual(client.get('/channels/' + section)['response'], [])
                self.assertEqual(transport.call_args.args[0], '/channels/' + section)
        self.assertEqual(transport.call_count, 2)


if __name__ == '__main__':
    unittest.main()
