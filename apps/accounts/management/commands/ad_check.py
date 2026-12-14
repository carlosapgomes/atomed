"""Comando administrativo de diagnóstico Kerberos contra os DCs configurados."""

import getpass
import time
from typing import Any

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError, CommandParser

from apps.accounts.kerberos import _resolve_client_factory
from apps.accounts.models import upn_validator


class Command(BaseCommand):
    help = (
        "Valida a senha AD contra cada DC configurado usando KERBEROS_CLIENT_FACTORY "
        "(diagnóstico manual, fora do CI)."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--upn",
            required=True,
            help="UPN completo no formato usuario@dominio (ex.: maria.silva@hospital.local).",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        raw_upn = options["upn"]
        if not isinstance(raw_upn, str):
            raise CommandError("--upn deve ser uma string.")
        upn = raw_upn.strip()
        try:
            upn_validator(upn)
        except ValidationError as exc:
            raise CommandError(
                "Informe o UPN completo no formato usuario@dominio "
                "(ex.: maria.silva@hospital.local)."
            ) from exc

        dcs = list(settings.AD_DCS)
        if not dcs:
            raise CommandError("Nenhum DC configurado em AD_DCS.")

        password = getpass.getpass("Senha do AD: ")
        if not password:
            raise CommandError("A senha não pode ser vazia.")

        timeout = int(settings.AD_KDC_TIMEOUT)
        factory = _resolve_client_factory()

        self.stdout.write(f"Validando {upn} contra {len(dcs)} DC(s) configurado(s)...")
        for dc in dcs:
            start = time.perf_counter()
            try:
                result = factory(upn, password, dc, timeout)
                elapsed_ms = (time.perf_counter() - start) * 1000
                self.stdout.write(
                    f"  dc={dc} result={'ok' if result.ok else 'falha'} "
                    f"code={result.code} reason={result.reason} latency_ms={elapsed_ms:.0f}"
                )
            except Exception as exc:
                elapsed_ms = (time.perf_counter() - start) * 1000
                self.stdout.write(
                    f"  dc={dc} result=erro detalhe={type(exc).__name__} "
                    f"latency_ms={elapsed_ms:.0f}"
                )
