"""Schemas da API de bootstrap e busca de pacientes."""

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
