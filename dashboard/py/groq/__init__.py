"""
A small stand-in for the `groq` package, for the dashboard running in a browser: the same Groq() client the AI Search
uses (client.chat.completions.create(...) and Groq's error types), sending each request to the website's own server
(/ai/chat), which adds the private GROQ_API_KEY and passes it on to Groq. The key never reaches the browser.
"""
import json
import os

__all__ = ["Groq", "GroqError", "APIError", "APIStatusError", "APIConnectionError", "APITimeoutError",
           "BadRequestError", "AuthenticationError", "PermissionDeniedError", "NotFoundError", "RateLimitError",
           "InternalServerError", "UnprocessableEntityError", "ConflictError"]


class GroqError(Exception):
    pass


class APIError(GroqError):
    def __init__(self, message, body=None):
        super().__init__(message)
        self.message = message
        self.body = body


class APIConnectionError(APIError):
    pass


class APITimeoutError(APIConnectionError):
    pass


class APIStatusError(APIError):
    def __init__(self, message, status_code=0, body=None):
        super().__init__(message, body)
        self.status_code = status_code


class BadRequestError(APIStatusError):
    pass


class AuthenticationError(APIStatusError):
    pass


class PermissionDeniedError(APIStatusError):
    pass


class NotFoundError(APIStatusError):
    pass


class ConflictError(APIStatusError):
    pass


class UnprocessableEntityError(APIStatusError):
    pass


class RateLimitError(APIStatusError):
    pass


class InternalServerError(APIStatusError):
    pass


_BY_STATUS = {400: BadRequestError, 401: AuthenticationError, 403: PermissionDeniedError, 404: NotFoundError,
              409: ConflictError, 422: UnprocessableEntityError, 429: RateLimitError}


class _Obj:
    """A JSON object with attribute access (what the real client returns), plus model_dump()."""

    def __init__(self, d):
        self._d = d

    def __getattr__(self, k):
        if k.startswith("_"):
            raise AttributeError(k)
        v = self._d.get(k)
        return _wrap(v)

    def __getitem__(self, k):
        return _wrap(self._d[k])

    def get(self, k, default=None):
        return _wrap(self._d.get(k, default))

    def model_dump(self, *a, **k):
        return json.loads(json.dumps(self._d))

    to_dict = model_dump

    def __repr__(self):
        return f"{type(self).__name__}({self._d!r})"


def _wrap(v):
    if isinstance(v, dict):
        return _Obj(v)
    if isinstance(v, list):
        return [_wrap(x) for x in v]
    return v


class _Completions:
    def __init__(self, client):
        self._client = client

    def create(self, **kwargs):
        import requests
        kwargs.pop("stream", None)
        url = os.environ.get("BA_AI_URL") or "/ai/chat"
        try:
            r = requests.post(url, data=json.dumps(kwargs), headers={"Content-Type": "application/json"},
                              timeout=self._client.timeout)
        except Exception as e:  # noqa: BLE001
            raise APIConnectionError(f"Connection error: {e}") from None
        if r.status_code >= 400:
            try:
                body = r.json()
            except Exception:  # noqa: BLE001
                body = {"error": {"message": (r.text or "")[:400]}}
            err = body.get("error") if isinstance(body, dict) else None
            msg = (err.get("message") if isinstance(err, dict) else err) or f"HTTP {r.status_code}"
            code = err.get("code") if isinstance(err, dict) else None
            text = f"Error code: {r.status_code} - {json.dumps(body)}" if code else f"Error code: {r.status_code} - {msg}"
            cls = _BY_STATUS.get(r.status_code, InternalServerError if r.status_code >= 500 else APIStatusError)
            raise cls(text, status_code=r.status_code, body=body)
        return _Obj(r.json())


class _Chat:
    def __init__(self, client):
        self.completions = _Completions(client)


class Groq:
    def __init__(self, api_key=None, timeout=60, max_retries=0, **kw):
        self.api_key = api_key
        self.timeout = timeout
        self.chat = _Chat(self)


AsyncGroq = Groq
