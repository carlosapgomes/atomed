"""Schemas da API de bootstrap, procedimentos, pacientes e sincronização."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from ninja import Schema

from apps.accounts.schemas import UserMeOut


class ProcedureTypeOut(Schema):
    """Tipo de procedimento ativo sem valores monetários."""

    id: int
    name: str
    short_name: str
    code: str
    description: str


class DoctorOut(Schema):
    """Médico ativo disponível para seleção."""

    id: int
    display_name: str
    professional_registration_number: str
    department: str


class PatientOut(Schema):
    """Dados básicos de paciente para cache restrito e autocomplete."""

    id: int
    name: str
    registration_number: str


class BootstrapOut(Schema):
    """Carga inicial restrita para operação offline do PWA."""

    user: UserMeOut
    procedure_types: list[ProcedureTypeOut]
    doctors: list[DoctorOut]
    recent_patients: list[PatientOut]


class ProcedurePayloadBase(Schema):
    """Campos comuns de entrada para sincronização e atualização de procedimento."""

    procedure_type_id: int
    patient_name: str
    patient_registration_number: str
    surgeon_id: int | None = None
    auxiliary_user_id: int | None = None
    auxiliary_name: str = ""
    procedure_start_datetime: datetime
    procedure_end_datetime: datetime
    notes: str = ""


class ProcedureUpdateIn(ProcedurePayloadBase):
    """Payload de atualização retroativa de procedimento."""


class SyncProcedureItemIn(ProcedurePayloadBase):
    """Item individual enviado na sincronização idempotente em lote."""

    client_uuid: UUID


class SyncProcedureResultOut(Schema):
    """Resultado por item do lote de sincronização."""

    client_uuid: UUID
    status: Literal["synced", "duplicate", "error"]
    id: int | None = None
    error: str | None = None


class ProcedureOut(Schema):
    """Representação serializada de procedimento médico."""

    id: int
    client_uuid: UUID
    procedure_type: ProcedureTypeOut
    patient: PatientOut
    surgeon: DoctorOut
    auxiliary_user: DoctorOut | None = None
    auxiliary_name: str
    resolved_auxiliary_name: str
    procedure_start_datetime: datetime
    procedure_end_datetime: datetime
    notes: str
    created_by: DoctorOut
    created_at: datetime
    updated_at: datetime
