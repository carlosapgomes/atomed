from django.contrib import admin
from django.urls import path, re_path

from config.api import api
from config.spa import serve_spa_index, serve_sw
from config.views import healthz

urlpatterns = [
    path("admin/", admin.site.urls),
    path("healthz", healthz, name="healthz"),
    path("api/", api.urls),
    path("sw.js", serve_sw, name="pwa-sw"),
    path("", serve_spa_index, name="pwa-index"),
    re_path(
        r"^(?!api(?:/|$)|admin(?:/|$)|static(?:/|$)|healthz(?:/|$)).*$",
        serve_spa_index,
        name="pwa-spa-fallback",
    ),
]
