import json
import urllib.error
import urllib.request

from celery import shared_task
from django.conf import settings


@shared_task(
    autoretry_for=(OSError, TimeoutError), retry_backoff=True, retry_jitter=True, max_retries=6
)
def send_expo_push(tokens, title, body, data):
    if not tokens:
        return
    tickets = 0
    for start in range(0, len(tokens), 100):
        messages = [
            {"to": token, "title": title, "body": body, "data": data, "sound": "default"}
            for token in tokens[start : start + 100]
        ]
        request = urllib.request.Request(
            "https://exp.host/--/api/v2/push/send",
            data=json.dumps(messages).encode(),
            headers={"Content-Type": "application/json", "Accept": "application/json"},
            method="POST",
        )
        if settings.EXPO_ACCESS_TOKEN:
            request.add_header("Authorization", f"Bearer {settings.EXPO_ACCESS_TOKEN}")
        try:
            with urllib.request.urlopen(request, timeout=15) as response:
                result = json.loads(response.read())
        except urllib.error.HTTPError as exc:
            if exc.code >= 500:
                raise OSError("Expo Push API temporarily unavailable") from exc
            continue
        tickets += len(result.get("data", []))
    return {"tickets": tickets}
