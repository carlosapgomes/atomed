"""Comando idempotente para provisionar o superusuário local permanente."""

import os
from pathlib import Path
from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser

from apps.accounts.models import User


def _read_password_from_env() -> str | None:
    file_path = os.environ.get("DJANGO_SUPERUSER_PASSWORD_FILE", "").strip()
    if file_path:
        try:
            value = Path(file_path).read_text(encoding="utf-8").strip()
        except OSError as exc:
            raise CommandError(
                f"Não foi possível ler DJANGO_SUPERUSER_PASSWORD_FILE em {file_path!r}."
            ) from exc
        if not value:
            raise CommandError(f"DJANGO_SUPERUSER_PASSWORD_FILE em {file_path!r} está vazio.")
        return value
    value = os.environ.get("DJANGO_SUPERUSER_PASSWORD", "")
    return value or None


class Command(BaseCommand):
    help = "Cria ou atualiza de forma idempotente o superusuário local sem ad_upn."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--username",
            required=False,
            help="Username do superusuário (fallback: DJANGO_SUPERUSER_USERNAME).",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        raw_username = options.get("username") or os.environ.get("DJANGO_SUPERUSER_USERNAME", "")
        username = User.normalize_username(str(raw_username))
        password = _read_password_from_env()

        if not username or not password:
            raise CommandError(
                "Defina DJANGO_SUPERUSER_USERNAME (ou --username) e "
                "DJANGO_SUPERUSER_PASSWORD (ou DJANGO_SUPERUSER_PASSWORD_FILE)."
            )

        user, created = User.objects.get_or_create(
            username=username,
            defaults={
                "is_superuser": True,
                "is_staff": True,
                "is_active": True,
                "ad_upn": None,
                "account_status": User.AccountStatus.ACTIVE,
            },
        )
        if created:
            user.set_password(password)
            user.save(update_fields=["password"])
            self.stdout.write(self.style.SUCCESS(f"Superuser created: {username}"))
            return

        user.is_superuser = True
        user.is_staff = True
        user.is_active = True
        user.ad_upn = None
        user.account_status = User.AccountStatus.ACTIVE
        update_fields = ["is_superuser", "is_staff", "is_active", "ad_upn", "account_status"]
        if not user.has_usable_password():
            user.set_password(password)
            update_fields.append("password")
        user.save(update_fields=update_fields)
        self.stdout.write(f"Superuser updated: {username}")
