"""Validate provider values before a private document can be flattened into index text."""


class ExtractionResultMixin:
    private = False

    def checked_result(self, response: dict) -> dict:
        if not self.private:
            return response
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
