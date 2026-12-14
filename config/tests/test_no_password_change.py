from pathlib import Path

import django.contrib.admin
import pytest
from django.conf import settings
from django.test import Client
from django.urls import NoReverseMatch, reverse

from apps.accounts.models import User


def test_password_change_routes_are_removed_at_source() -> None:
    with pytest.raises(NoReverseMatch):
        reverse("admin:password_change")
    with pytest.raises(NoReverseMatch):
        reverse("admin:password_change_done")
    with pytest.raises(NoReverseMatch):
        reverse("admin:auth_user_password_change", args=[1])


@pytest.mark.django_db
def test_admin_password_change_urls_return_404_and_no_links_rendered(client: Client) -> None:
    superuser = User.objects.create_superuser(username="admin.local", password="local-password")
    client.force_login(superuser)

    assert client.get("/admin/password_change/").status_code == 404
    assert client.get("/admin/password_change/done/").status_code == 404

    index_resp = client.get(reverse("admin:index"))
    assert index_resp.status_code == 200
    index_html = index_resp.content.decode("utf-8")
    assert "password_change" not in index_html
    assert "Alterar senha" not in index_html
    assert "Change password" not in index_html


def test_admin_base_html_matches_installed_django_without_password_change_block() -> None:
    django_base_path = (
        Path(django.contrib.admin.__file__).resolve().parent / "templates/admin/base.html"
    )
    django_base = django_base_path.read_text(encoding="utf-8")
    removed_block = (
        "                {% if user.has_usable_password %}\n"
        "                <a href=\"{% url 'admin:password_change' %}\">"
        "{% translate 'Change password' %}</a> /\n"
        "                {% endif %}\n"
    )
    assert removed_block in django_base
    expected_base = django_base.replace(removed_block, "", 1)

    project_base_path = Path(settings.BASE_DIR) / "templates/admin/base.html"
    assert project_base_path.read_text(encoding="utf-8") == expected_base
