/** Resposta booleana simples (apps/accounts/schemas.py::OkOut). */
export interface OkOut {
  ok: boolean;
}

/** Mensagem de erro padronizada da API (apps/accounts/schemas.py::ErrorOut). */
export interface ErrorOut {
  detail: string;
}

/** Credenciais de login (apps/accounts/schemas.py::LoginIn). */
export interface LoginIn {
  username: string;
  password: string;
}

/** Dados básicos do usuário autenticado (apps/accounts/schemas.py::UserMeOut). */
export interface UserMeOut {
  id: number;
  username: string;
  display_name: string;
  professional_registration_number: string;
  department: string;
  is_staff: boolean;
  is_team_lead: boolean;
}

/** Tipo de procedimento ativo sem valores monetários (apps/procedures/schemas.py::ProcedureTypeOut). */
export interface ProcedureTypeOut {
  id: number;
  name: string;
  short_name: string;
  code: string;
  description: string;
}

/** Médico ativo disponível para seleção (apps/procedures/schemas.py::DoctorOut). */
export interface DoctorOut {
  id: number;
  display_name: string;
  professional_registration_number: string;
  department: string;
}

/** Dados básicos de paciente para cache restrito e autocomplete (apps/procedures/schemas.py::PatientOut). */
export interface PatientOut {
  id: number;
  name: string;
  registration_number: string;
}

/** Carga inicial restrita para operação offline do PWA (apps/procedures/schemas.py::BootstrapOut). */
export interface BootstrapOut {
  user: UserMeOut;
  procedure_types: ProcedureTypeOut[];
  doctors: DoctorOut[];
  recent_patients: PatientOut[];
}

/** Campos comuns de entrada para sincronização e atualização (apps/procedures/schemas.py::ProcedurePayloadBase). */
export interface ProcedurePayloadBase {
  procedure_type_id: number;
  patient_name: string;
  patient_registration_number: string;
  surgeon_id?: number | null;
  auxiliary_user_id?: number | null;
  auxiliary_name?: string;
  procedure_start_datetime: string;
  procedure_end_datetime: string;
  notes?: string;
}

/** Payload de atualização retroativa de procedimento (apps/procedures/schemas.py::ProcedureUpdateIn). */
export type ProcedureUpdateIn = ProcedurePayloadBase;

/** Item individual enviado na sincronização idempotente em lote (apps/procedures/schemas.py::SyncProcedureItemIn). */
export interface SyncProcedureItemIn extends ProcedurePayloadBase {
  client_uuid: string;
}

export type SyncProcedureStatus = "synced" | "duplicate" | "error";

/** Resultado por item do lote de sincronização (apps/procedures/schemas.py::SyncProcedureResultOut). */
export interface SyncProcedureResultOut {
  client_uuid: string;
  status: SyncProcedureStatus;
  id?: number | null;
  error?: string | null;
}

/** Representação serializada de procedimento médico (apps/procedures/schemas.py::ProcedureOut). */
export interface ProcedureOut {
  id: number;
  client_uuid: string;
  procedure_type: ProcedureTypeOut;
  patient: PatientOut;
  surgeon: DoctorOut;
  auxiliary_user?: DoctorOut | null;
  auxiliary_name: string;
  resolved_auxiliary_name: string;
  procedure_start_datetime: string;
  procedure_end_datetime: string;
  notes: string;
  created_by: DoctorOut;
  created_at: string;
  updated_at: string;
}
