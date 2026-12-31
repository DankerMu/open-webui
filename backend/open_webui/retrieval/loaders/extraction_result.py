"""Private document extraction bounds and provider result validation."""

from functools import partial
from time import monotonic

# A stalled parser must eventually release its private files. Allow long OCR reads
# like MinerU and Mistral, with a shorter wait for an unreachable host.
CONNECT_SECONDS = 10
READ_SECONDS = 300


def extraction_timeouts(timeout=None):
    read = min(timeout, READ_SECONDS) if timeout and timeout > 0 else READ_SECONDS
    return min(CONNECT_SECONDS, read), read


class ExtractionResultMixin:
    private = False
    cancelled = None

    def check_active(self):
        if self.private and self.cancelled and self.cancelled():
            raise InterruptedError('Extraction cancelled')

    def request_options(self, timeout=None):
        if not self.private:
            return {} if timeout is None else {'timeout': timeout}
        self.check_active()
        return {'timeout': extraction_timeouts(timeout)}

    def checked_result(self, response: dict) -> dict:
        if not self.private:
            return response
        self.check_active()
        if (
            response.get('error')
            or response.get('success') is False
            or response.get('errorCode') not in (None, 0, '0')
            or response.get('status') in ('failed', 'failure', 'error')
        ):
            raise ValueError('Document extraction failed')
        return response

    def page_text(self, value) -> str:
        if self.private and not isinstance(value, str):
            return ''
        return str(value).strip()


def load_private_azure(loader, cancelled):
    from azure.core.polling.base_polling import LROBasePolling

    # Bound the Azure polling thread itself. A timeout on poller.result() alone
    # would abandon that thread while it continued to query the operation.
    deadline = monotonic() + 600  # Same polling budget as Marker and MinerU.

    class PrivatePolling(LROBasePolling):
        def _check(self):
            if (cancelled and cancelled()) or monotonic() >= deadline:
                raise TimeoutError('Document polling stopped')

        def update_status(self):
            self._check()
            return super().update_status()

        def _sleep(self, delay):
            while delay > 0:
                self._check()
                interval = min(delay, 1)  # Observe cancellation during a long Retry-After.
                super()._sleep(interval)
                delay -= interval

    # SDK retries can sleep on Retry-After outside the cancellation-aware polling loop.
    options = dict(connection_timeout=CONNECT_SECONDS, read_timeout=READ_SECONDS, retry_total=0)
    # LangChain constructs a dedicated SDK client per loader but exposes no polling options.
    with loader.parser.client as client:
        client.begin_analyze_document = partial(
            client.begin_analyze_document, polling=PrivatePolling(2, **options), **options
        )
        return loader.load()
