"""Camada de serviços de domínio para procedimentos médicos e sync idempotente."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, time
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Q, QuerySet
from django.utils import timezone

from apps.accounts.models import User
from apps.procedures.models import Patient, Procedure, ProcedureType
from apps.procedures.schemas import (
    ProcedurePayloadBase,
    ProcedureUpdateIn,
    SyncProcedureItemIn,
    SyncProcedureResultOut,
)

LOCAL_TZ = ZoneInfo("America/Bahia")


class ProcedureNotFoundError(Exception):
    """Procedimento solicitado não existe."""


class ProcedurePermissionError(Exception):
    """Usuário autenticado não tem permissão para alterar ou excluir o procedimento."""


class ProcedureValidationError(Exception):
    """Erro de validação de domínio ao criar ou atualizar procedimento."""


@dataclass(frozen=True)
class _ResolvedProcedureData:
    procedure_type: ProcedureType
    surgeon: User
    auxiliary_user: User | None
    auxiliary_name: str
    patient_name: str
    patient_registration_number: str
    procedure_start_datetime: datetime
    procedure_end_datetime: datetime
    notes: str


def _format_validation_error(exc: Exception) -> str:
    if isinstance(exc, DjangoValidationError):
        if hasattr(exc, "message_dict"):
            parts = ["; ".join(messages) for messages in exc.message_dict.values()]
            return " ".join(parts)
        return " ".join(exc.messages)
    return str(exc)


def _resolve_active_doctor(user_id: int, role_label: str) -> User:
    doctor = User.objects.filter(
        pk=user_id,
        is_active=True,
        account_status=User.AccountStatus.ACTIVE,
    ).first()
    if doctor is None:
        raise ProcedureValidationError(f"{role_label} informado não encontrado ou inativo.")
    return doctor


def _resolve_procedure_data(
    user: User,
    payload: ProcedurePayloadBase,
    *,
    existing: Procedure | None = None,
) -> _ResolvedProcedureData:
    start_dt = payload.procedure_start_datetime
    end_dt = payload.procedure_end_datetime
    if timezone.is_naive(start_dt) or timezone.is_naive(end_dt):
        raise ProcedureValidationError(
            "As datas de início e término devem incluir fuso horário (timezone-aware)."
        )
    if end_dt <= start_dt:
        raise ProcedureValidationError("O término do procedimento deve ser posterior ao início.")

    patient_name = payload.patient_name.strip()
    patient_reg = payload.patient_registration_number.strip()
    if not patient_name or not patient_reg:
        raise ProcedureValidationError("Nome e prontuário do paciente são obrigatórios.")

    if existing is not None and existing.procedure_type_id == payload.procedure_type_id:
        procedure_type = existing.procedure_type
    else:
        resolved_type = ProcedureType.objects.filter(
            pk=payload.procedure_type_id,
            is_active=True,
        ).first()
        if resolved_type is None:
            raise ProcedureValidationError("Tipo de procedimento não encontrado ou inativo.")
        procedure_type = resolved_type

    if payload.surgeon_id is None:
        surgeon = user
    elif existing is not None and existing.surgeon_id == payload.surgeon_id:
        surgeon = existing.surgeon
    else:
        surgeon = _resolve_active_doctor(payload.surgeon_id, "Cirurgião")

    if payload.auxiliary_user_id is not None:
        if existing is not None and existing.auxiliary_user_id == payload.auxiliary_user_id:
            auxiliary_user = existing.auxiliary_user
        else:
            auxiliary_user = _resolve_active_doctor(payload.auxiliary_user_id, "Auxiliar")
        auxiliary_name = ""
    else:
        auxiliary_user = None
        auxiliary_name = payload.auxiliary_name.strip()

    return _ResolvedProcedureData(
        procedure_type=procedure_type,
        surgeon=surgeon,
        auxiliary_user=auxiliary_user,
        auxiliary_name=auxiliary_name,
        patient_name=patient_name,
        patient_registration_number=patient_reg,
        procedure_start_datetime=start_dt,
        procedure_end_datetime=end_dt,
        notes=payload.notes.strip(),
    )


def _find_or_create_patient(
    registration_number: str,
    name: str,
    *,
    update_existing_name: bool = False,
) -> Patient:
    existing = Patient.objects.filter(registration_number=registration_number).first()
    if existing is not None:
        if update_existing_name and existing.name != name:
            existing.name = name
            existing.full_clean()
            existing.save(update_fields=["name", "updated_at"])
        return existing

    patient = Patient(name=name, registration_number=registration_number)
    patient.full_clean()
    try:
        with transaction.atomic():
            patient.save()
        return patient
    except IntegrityError:
        concurrent = Patient.objects.filter(registration_number=registration_number).first()
        if concurrent is not None:
            return concurrent
        raise


def _create_procedure_from_sync(user: User, item: SyncProcedureItemIn) -> Procedure:
    resolved = _resolve_procedure_data(user, item)
    patient = _find_or_create_patient(
        resolved.patient_registration_number,
        resolved.patient_name,
    )
    procedure = Procedure(
        client_uuid=item.client_uuid,
        procedure_type=resolved.procedure_type,
        patient=patient,
        surgeon=resolved.surgeon,
        auxiliary_user=resolved.auxiliary_user,
        auxiliary_name=resolved.auxiliary_name,
        procedure_start_datetime=resolved.procedure_start_datetime,
        procedure_end_datetime=resolved.procedure_end_datetime,
        notes=resolved.notes,
        created_by=user,
    )
    procedure.full_clean(validate_unique=False)
    procedure.save()
    return procedure


def sync_procedures_batch(
    user: User,
    items: Sequence[SyncProcedureItemIn],
) -> list[SyncProcedureResultOut]:
    """Sincroniza lote de procedimentos com isolamento transacional e idempotência."""
    results: list[SyncProcedureResultOut] = []

    for item in items:
        existing = Procedure.objects.filter(client_uuid=item.client_uuid).only("id").first()
        if existing is not None:
            results.append(
                SyncProcedureResultOut(
                    client_uuid=item.client_uuid,
                    status="duplicate",
                    id=existing.pk,
                )
            )
            continue

        try:
            with transaction.atomic():
                created = _create_procedure_from_sync(user, item)
            results.append(
                SyncProcedureResultOut(
                    client_uuid=item.client_uuid,
                    status="synced",
                    id=created.pk,
                )
            )
        except IntegrityError:
            # Em corrida paralela pelo mesmo client_uuid, o savepoint foi revertido;
            # consultamos novamente para responder duplicate de forma idempotente.
            concurrent = Procedure.objects.filter(client_uuid=item.client_uuid).only("id").first()
            if concurrent is not None:
                results.append(
                    SyncProcedureResultOut(
                        client_uuid=item.client_uuid,
                        status="duplicate",
                        id=concurrent.pk,
                    )
                )
            else:
                results.append(
                    SyncProcedureResultOut(
                        client_uuid=item.client_uuid,
                        status="error",
                        error="Erro de integridade ao persistir o procedimento.",
                    )
                )
        except (ProcedureValidationError, DjangoValidationError) as exc:
            results.append(
                SyncProcedureResultOut(
                    client_uuid=item.client_uuid,
                    status="error",
                    error=_format_validation_error(exc),
                )
            )

    return results


def list_procedures_for_user(
    user: User,
    start_date: date | None = None,
    end_date: date | None = None,
    surgeon_id: int | None = None,
) -> QuerySet[Procedure]:
    """Lista procedimentos visíveis ao usuário com filtros de data no fuso America/Bahia."""
    qs = Procedure.objects.select_related(
        "procedure_type",
        "patient",
        "surgeon",
        "auxiliary_user",
        "created_by",
    )
    if not user.has_team_management_access:
        qs = qs.filter(Q(surgeon=user) | Q(created_by=user))

    if surgeon_id is not None:
        qs = qs.filter(surgeon_id=surgeon_id)

    if start_date is not None:
        start_bound = timezone.make_aware(datetime.combine(start_date, time.min), LOCAL_TZ)
        qs = qs.filter(procedure_start_datetime__gte=start_bound)

    if end_date is not None:
        end_bound = timezone.make_aware(datetime.combine(end_date, time.max), LOCAL_TZ)
        qs = qs.filter(procedure_start_datetime__lte=end_bound)

    return qs.order_by("-procedure_start_datetime", "-id")


def _get_procedure_for_authorized_user(user: User, procedure_id: int) -> Procedure:
    procedure = (
        Procedure.objects.select_related(
            "procedure_type",
            "patient",
            "surgeon",
            "auxiliary_user",
            "created_by",
        )
        .filter(pk=procedure_id)
        .first()
    )
    if procedure is None:
        raise ProcedureNotFoundError("Procedimento não encontrado.")

    if not (
        user.has_team_management_access
        or procedure.surgeon_id == user.id
        or procedure.created_by_id == user.id
    ):
        raise ProcedurePermissionError("Você não tem permissão para alterar este procedimento.")

    return procedure


def update_procedure(
    user: User,
    procedure_id: int,
    payload: ProcedureUpdateIn,
) -> Procedure:
    """Atualiza procedimento (inclusive retroativamente) se usuário tiver permissão."""
    procedure = _get_procedure_for_authorized_user(user, procedure_id)
    resolved = _resolve_procedure_data(user, payload, existing=procedure)

    try:
        with transaction.atomic():
            patient = _find_or_create_patient(
                resolved.patient_registration_number,
                resolved.patient_name,
                update_existing_name=True,
            )
            procedure.procedure_type = resolved.procedure_type
            procedure.patient = patient
            procedure.surgeon = resolved.surgeon
            procedure.auxiliary_user = resolved.auxiliary_user
            procedure.auxiliary_name = resolved.auxiliary_name
            procedure.procedure_start_datetime = resolved.procedure_start_datetime
            procedure.procedure_end_datetime = resolved.procedure_end_datetime
            procedure.notes = resolved.notes
            procedure.full_clean()
            procedure.save()
    except DjangoValidationError as exc:
        raise ProcedureValidationError(_format_validation_error(exc)) from exc

    return procedure


def delete_procedure(user: User, procedure_id: int) -> None:
    """Exclui procedimento se usuário for autor, cirurgião, chefe da equipe ou administrador."""
    procedure = _get_procedure_for_authorized_user(user, procedure_id)
    procedure.delete()
