"""Endpoints de bootstrap offline (LGPD) e busca limitada de pacientes."""

from django.db.models import Max, Q, QuerySet
from django.http import HttpRequest
from ninja import Router
from ninja.errors import HttpError
from ninja.security import SessionAuth

from apps.accounts.models import User
from apps.accounts.schemas import UserMeOut
from apps.procedures.models import Patient, ProcedureType
from apps.procedures.schemas import BootstrapOut, DoctorOut, PatientOut, ProcedureTypeOut

router = Router(tags=["procedures"])
session_auth = SessionAuth()

RECENT_PATIENTS_LIMIT = 100
PATIENT_SEARCH_LIMIT = 10


def _active_doctors_queryset() -> QuerySet[User]:
    return (
        User.objects.filter(
            is_active=True,
            account_status=User.AccountStatus.ACTIVE,
        )
        .exclude(
            Q(is_superuser=True)
            & (Q(ad_upn__isnull=True) | Q(ad_upn=""))
            & Q(professional_registration_number="")
        )
        .order_by("first_name", "last_name", "username")
    )


def _recent_patients_for_user(user: User) -> QuerySet[Patient]:
    return (
        Patient.objects.filter(Q(procedures__surgeon=user) | Q(procedures__created_by=user))
        .annotate(
            last_used=Max("procedures__procedure_start_datetime"),
            last_procedure_id=Max("procedures__id"),
        )
        .order_by("-last_used", "-last_procedure_id")[:RECENT_PATIENTS_LIMIT]
    )


@router.get("/bootstrap", auth=session_auth, response=BootstrapOut)
def bootstrap_view(request: HttpRequest) -> BootstrapOut:
    """Retorna usuário, catálogo ativo, médicos ativos e pacientes recentes do médico."""
    if not isinstance(request.user, User):
        raise HttpError(401, "Unauthorized")

    procedure_types = [
        ProcedureTypeOut.model_validate(item)
        for item in ProcedureType.objects.filter(is_active=True).order_by("name")
    ]
    doctors = [DoctorOut.model_validate(doc) for doc in _active_doctors_queryset()]
    recent_patients = [
        PatientOut.model_validate(patient) for patient in _recent_patients_for_user(request.user)
    ]
    return BootstrapOut(
        user=UserMeOut.model_validate(request.user),
        procedure_types=procedure_types,
        doctors=doctors,
        recent_patients=recent_patients,
    )


@router.get("/patients/search", auth=session_auth, response=list[PatientOut])
def search_patients_view(request: HttpRequest, q: str = "") -> list[PatientOut]:
    """Busca até 10 pacientes por nome ou prontuário."""
    term = q.strip()
    if not term:
        return []

    patients = Patient.objects.filter(
        Q(name__icontains=term) | Q(registration_number__icontains=term)
    ).order_by("name")[:PATIENT_SEARCH_LIMIT]
    return [PatientOut.model_validate(patient) for patient in patients]
