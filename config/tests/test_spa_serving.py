import importlib
import sys
from pathlib import Path
from types import ModuleType

import pytest
from django.http import HttpRequest, HttpResponse
from django.test import Client, RequestFactory, override_settings
from whitenoise.middleware import WhiteNoiseMiddleware  # type: ignore[import-untyped]


def _reload_base_settings() -> ModuleType:
    sys.modules.pop("config.settings.base", None)
    return importlib.import_module("config.settings.base")


def _create_fake_pwa_dist(root: Path) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    (root / "index.html").write_text(
        "<!doctype html><html><body><div id='root'>AtoMed PWA</div></body></html>",
        encoding="utf-8",
    )
    (root / "sw.js").write_text("self.addEventListener('install', () => {});", encoding="utf-8")
    (root / "manifest.webmanifest").write_text('{"name":"AtoMed"}', encoding="utf-8")
    assets_dir = root / "assets"
    assets_dir.mkdir(exist_ok=True)
    (assets_dir / "main-abc123.js").write_text("console.log('atomed');", encoding="utf-8")
    return root


def test_base_settings_defines_pwa_dist_dir_and_conditional_whitenoise_root(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    missing_dir = tmp_path / "missing-dist"
    monkeypatch.setenv("PWA_DIST_DIR", str(missing_dir))
    base_missing = _reload_base_settings()
    assert base_missing.PWA_DIST_DIR == missing_dir
    assert base_missing.WHITENOISE_ROOT is None

    dist_dir = _create_fake_pwa_dist(tmp_path / "dist")
    monkeypatch.setenv("PWA_DIST_DIR", str(dist_dir))
    base_present = _reload_base_settings()
    assert base_present.PWA_DIST_DIR == dist_dir
    assert base_present.WHITENOISE_ROOT == dist_dir

    monkeypatch.delenv("PWA_DIST_DIR", raising=False)
    _reload_base_settings()


@pytest.mark.django_db
def test_spa_routes_serve_index_and_sw_with_no_cache(client: Client, tmp_path: Path) -> None:
    dist_dir = _create_fake_pwa_dist(tmp_path / "dist")

    with override_settings(PWA_DIST_DIR=dist_dir):
        root_resp = client.get("/")
        assert root_resp.status_code == 200
        assert "AtoMed PWA" in root_resp.content.decode("utf-8")
        assert root_resp.headers["Cache-Control"] == "no-cache, no-store, must-revalidate"

        spa_resp = client.get("/procedimentos/novo")
        assert spa_resp.status_code == 200
        assert "AtoMed PWA" in spa_resp.content.decode("utf-8")
        assert spa_resp.headers["Cache-Control"] == "no-cache, no-store, must-revalidate"

        sw_resp = client.get("/sw.js")
        assert sw_resp.status_code == 200
        assert "addEventListener" in sw_resp.content.decode("utf-8")
        assert sw_resp.headers["Cache-Control"] == "no-cache, no-store, must-revalidate"


@pytest.mark.django_db
def test_spa_fallback_does_not_capture_api_admin_static_or_healthz(
    client: Client, tmp_path: Path
) -> None:
    dist_dir = _create_fake_pwa_dist(tmp_path / "dist")

    with override_settings(PWA_DIST_DIR=dist_dir):
        api_not_found = client.get("/api/rota-inexistente")
        assert api_not_found.status_code == 404
        assert "AtoMed PWA" not in api_not_found.content.decode("utf-8")

        admin_not_found = client.get("/admin/rota-inexistente/")
        assert admin_not_found.status_code in (302, 404)
        assert "AtoMed PWA" not in admin_not_found.content.decode("utf-8")

        static_not_found = client.get("/static/inexistente.js")
        assert static_not_found.status_code == 404
        assert "AtoMed PWA" not in static_not_found.content.decode("utf-8")

        health_resp = client.get("/healthz")
        assert health_resp.status_code == 200
        assert health_resp.json() == {"status": "ok"}


@pytest.mark.django_db
def test_missing_pwa_dist_dir_returns_404_without_breaking_backend(
    client: Client, tmp_path: Path
) -> None:
    missing_dir = tmp_path / "does-not-exist"

    with override_settings(PWA_DIST_DIR=missing_dir):
        assert client.get("/").status_code == 404
        assert client.get("/sw.js").status_code == 404
        assert client.get("/healthz").status_code == 200


def test_whitenoise_root_serves_manifest_assets_and_nocache_for_sw_and_index(
    tmp_path: Path, rf: RequestFactory
) -> None:
    dist_dir = _create_fake_pwa_dist(tmp_path / "dist")

    def dummy_get_response(request: HttpRequest) -> HttpResponse:
        return HttpResponse("fallback", status=404)

    with override_settings(WHITENOISE_ROOT=dist_dir, WHITENOISE_AUTOREFRESH=False):
        middleware = WhiteNoiseMiddleware(get_response=dummy_get_response)

        manifest_resp = middleware(rf.get("/manifest.webmanifest"))
        assert manifest_resp.status_code == 200
        assert b'"name":"AtoMed"' in manifest_resp.getvalue()

        asset_resp = middleware(rf.get("/assets/main-abc123.js"))
        assert asset_resp.status_code == 200

        sw_resp = middleware(rf.get("/sw.js"))
        assert sw_resp.status_code == 200
        assert sw_resp.headers["Cache-Control"] == "no-cache, no-store, must-revalidate"

        index_resp = middleware(rf.get("/index.html"))
        assert index_resp.status_code == 200
        assert index_resp.headers["Cache-Control"] == "no-cache, no-store, must-revalidate"
