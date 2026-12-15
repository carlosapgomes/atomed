"""Entrega do app shell SPA e do Service Worker do PWA."""

from pathlib import Path
from wsgiref.headers import Headers

from django.conf import settings
from django.http import Http404, HttpRequest, HttpResponse
from django.views.decorators.http import require_safe

NO_CACHE_HEADER = "no-cache, no-store, must-revalidate"
_NO_CACHE_URLS = frozenset({"/sw.js", "/index.html"})


def add_pwa_headers(headers: Headers, path: str, url: str) -> None:
    """Garante revalidação imediata do shell HTML e Service Worker servidos pelo WhiteNoise."""
    if url in _NO_CACHE_URLS:
        headers["Cache-Control"] = NO_CACHE_HEADER


def _serve_pwa_file(relative_path: str, content_type: str) -> HttpResponse:
    dist_dir = Path(settings.PWA_DIST_DIR)
    target = dist_dir / relative_path
    if not target.is_file():
        raise Http404("Build do PWA não encontrado.")

    response = HttpResponse(target.read_bytes(), content_type=content_type)
    response["Cache-Control"] = NO_CACHE_HEADER
    return response


@require_safe
def serve_spa_index(request: HttpRequest) -> HttpResponse:
    """Serve index.html na raiz e nas rotas client-side do SPA sem cache."""
    return _serve_pwa_file("index.html", "text/html; charset=utf-8")


@require_safe
def serve_sw(request: HttpRequest) -> HttpResponse:
    """Serve o Service Worker sem cache para atualização imediata do PWA."""
    return _serve_pwa_file("sw.js", "application/javascript; charset=utf-8")
