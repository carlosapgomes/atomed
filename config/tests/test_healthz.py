import pytest
from django.db import OperationalError, connections
from django.test import Client


@pytest.mark.django_db
def test_healthz_returns_200_without_authentication(client: Client) -> None:
    response = client.get("/healthz")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.django_db
def test_healthz_returns_503_when_database_is_unavailable(
    client: Client, monkeypatch: pytest.MonkeyPatch
) -> None:
    def failing_cursor() -> None:
        raise OperationalError("database unreachable")

    monkeypatch.setattr(connections["default"], "cursor", failing_cursor)

    response = client.get("/healthz")

    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}
