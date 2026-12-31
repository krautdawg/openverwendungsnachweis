import { Kysely, PostgresDialect, type Generated, type ColumnType, type Selectable } from 'kysely';
import type { SystemTemplateKey } from '../shared/mail.ts';
import type { AgentScope, Basis, Decision, FileRole, Financing, FunderKind, ImportLayout, ImportStatus, LetterKind, LineKind, LineSource, PaymentProof, ProofKind, ReasonRule, ReceiptKind, ReceiptState, VatBasis } from '../shared/vn/common.ts';
import type { ConditionKey } from '../shared/vn/conditions.ts';
import pg from 'pg';

// DATE columns stay strings ("2026-03-01"): legal dates must never shift with time zones.
pg.types.setTypeParser(1082, (v) => v);
// TIMESTAMP WITHOUT TIME ZONE (wall-clock times) stays a string too.
pg.types.setTypeParser(1114, (v) => v);
// DATE[] as string arrays.
pg.types.setTypeParser(1182 as never, (v: string) => (v === '{}' ? [] : v.slice(1, -1).split(',')));
// BIGINT (money in cents, counts) fits a JS number for every realistic amount.
pg.types.setTypeParser(20, (v) => Number(v));

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;

export type Level = 'none' | 'read' | 'write';
export type RetentionClass = 'document' | 'voucher' | 'temporary';
export type JobKind = 'full_export' | 'project_export';
export type CustomFieldType = 'text' | 'multiline' | 'number' | 'date' | 'checkbox' | 'select' | 'multiselect';
export type ConsentPurpose = 'newsletter' | 'photos' | 'phone_list' | 'other';
export type ConsentSource = 'form' | 'portal' | 'paper' | 'admin';

export interface OrganizationTable {
  id: Generated<string>;
  name: string;
  time_zone: Generated<string>;
  is_demo: Generated<boolean>;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  email: string | null;
  mail_from_name: string | null;
  mail_from_address: string | null;
  mail_reply_to: string | null;
  mail_per_minute: Generated<number>;
  mail_paused_reason: string | null;
  erase_after_months: Generated<number>;
  hostname: string | null;
  oidc_enabled: Generated<boolean>;
  oidc_issuer: string | null;
  oidc_client_id: string | null;
  oidc_client_secret_encrypted: string | null;
  oidc_label: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AppUserTable {
  id: Generated<string>;
  organization_id: string;
  email: string;
  name: string;
  password_hash: string | null;
  status: Generated<'active' | 'disabled'>;
  failed_logins: Generated<number>;
  locked_until: Date | null;
  last_login_at: Date | null;
  invite_token_hash: string | null;
  invite_expires_at: Date | null;
  reset_token_hash: string | null;
  reset_expires_at: Date | null;
  password_changed_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  totp_secret_encrypted: string | null;
  totp_pending_secret_encrypted: string | null;
  totp_enabled_at: Date | null;
  totp_last_step: number | null;
  passkey_count: Generated<number>;
  overview_layout: Generated<unknown>;
  /** Chosen interface language, null = none (the request decides). */
  ui_language: Generated<'de' | 'en' | null>;
  /** The reminder to set up a second factor was put off until then (null = never). */
  mfa_remind_after: Date | null;
}

export interface WebauthnCredentialTable {
  id: Generated<string>;
  user_id: string;
  /** base64url, as the browser sends it */
  credential_id: string;
  public_key: Buffer;
  counter: Generated<number>;
  transports: string[] | null;
  device_label: string | null;
  backed_up: Generated<boolean>;
  created_at: Timestamp;
  last_used_at: Date | null;
}

/** An open WebAuthn exchange (auth/webauthn.ts); user_id null = passwordless sign-in, the user is not known yet. */
export interface WebauthnChallengeTable {
  id: Generated<string>;
  user_id: string | null;
  purpose: 'register' | 'login' | 'step_up';
  challenge: string;
  created_at: Timestamp;
  expires_at: Date;
}

export interface SessionTable {
  token_hash: string;
  user_id: string;
  created_at: Timestamp;
  last_seen_at: Timestamp;
  expires_at: Date;
  user_agent: string | null;
  mfa_at: Date | null;
  mfa_oidc: Generated<boolean>;
}

export interface TotpRecoveryCodeTable {
  id: Generated<string>;
  user_id: string;
  code_hash: string;
  used_at: Date | null;
}

export interface OidcIdentityTable {
  id: Generated<string>;
  organization_id: string;
  issuer: string;
  subject: string;
  user_id: string;
  created_at: Generated<Date>;
}

export interface AuditEventTable {
  id: Generated<number>;
  organization_id: string;
  actor_user_id: string | null;
  actor_label: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  diff: unknown;
  at: Timestamp;
  /** Whom the entry is about: the erasure empties it by this, also when its row is long gone. */
  person_id: string | null;
}

export interface NumberSequenceTable {
  organization_id: string;
  kind: string;
  year: number;
  next_value: number;
}

export interface RoleTable {
  id: Generated<string>;
  organization_id: string;
  builtin_key: string | null;
  name: string;
  permissions: Record<string, Level>;
  restricted_fields: Generated<string[]>;
  created_at: Timestamp;
}

export interface RoleGrantTable {
  id: Generated<string>;
  organization_id: string;
  user_id: string;
  role_id: string;
  created_at: Timestamp;
}

export interface ApiTokenTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  prefix: string;
  token_hash: string;
  role_id: string;
  created_by: string | null;
  expires_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
  created_at: Timestamp;
}

export interface PersonTable {
  id: Generated<string>;
  organization_id: string;
  kind: Generated<'natural' | 'organisation'>;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  birth_date: string | null;
  email: string | null;
  phone: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  country: Generated<string>;
  note: string | null;
  custom: Generated<Record<string, unknown>>;
  status: Generated<'active' | 'archived'>;
  legal_hold_reason: string | null;
  anonymised_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ConsentTable {
  id: Generated<string>;
  organization_id: string;
  person_id: string;
  purpose: ConsentPurpose;
  label: string | null;
  source: ConsentSource;
  text_version: string | null;
  granted_at: Generated<Date>;
  withdrawn_at: Date | null;
  withdrawn_source: ConsentSource | null;
  created_by: string | null;
}

export interface ErasureLogTable {
  id: Generated<string>;
  organization_id: string;
  person_id: string;
  at: Generated<Date>;
}

export interface CustomFieldTable {
  id: Generated<string>;
  organization_id: string;
  key: string;
  label: string;
  type: CustomFieldType;
  options: Generated<string[]>;
  required: Generated<boolean>;
  position: Generated<number>;
  sensitive: Generated<boolean>;
  gdpr_relevant: Generated<boolean>;
  archived_at: Date | null;
  created_at: Generated<Date>;
}

export interface FolderTable {
  id: Generated<string>;
  organization_id: string;
  parent_id: string | null;
  name: string;
  created_at: Generated<Date>;
}

export interface FileTable {
  id: Generated<string>;
  organization_id: string;
  folder_id: string | null;
  person_id: string | null;
  sha256: string;
  size_bytes: number;
  mime_type: string;
  name: string;
  /** 'grants': papers of a project, opened only through GET /grant-files/:id. */
  purpose: Generated<'document' | 'export' | 'signature' | 'grants'>;
  retention_class: Generated<RetentionClass>;
  retain_until: string | null;
  legal_hold: Generated<boolean>;
  previous_id: string | null;
  superseded_at: Date | null;
  temporary_since: Generated<Date | null>;
  uploaded_by: string | null;
  created_at: Generated<Date>;
}

export interface MailTemplateTable {
  id: Generated<string>;
  organization_id: string;
  key: SystemTemplateKey | null;
  name: string;
  subject: string;
  body: string;
  category: Generated<'notice' | 'newsletter'>;
  updated_at: Generated<Date>;
}

export interface MessageTable {
  id: Generated<string>;
  organization_id: string;
  kind: Generated<'free'>;
  category: Generated<'notice' | 'newsletter'>;
  subject: string;
  body: string;
  recipient_filter: unknown;
  status: Generated<'sending' | 'sent'>;
  created_by: string | null;
  created_by_label: string;
  created_at: Timestamp;
  finished_at: Date | null;
}

export interface DeliveryTable {
  id: Generated<string>;
  organization_id: string;
  message_id: string;
  person_id: string;
  email: string;
  status: Generated<'queued' | 'sending' | 'sent' | 'failed' | 'bounced' | 'skipped'>;
  attempts: Generated<number>;
  claimed_at: Date | null;
  next_attempt_at: Generated<Date>;
  error: string | null;
  provider_id: string | null;
  sent_at: Date | null;
  created_at: Timestamp;
}

export interface SuppressionTable {
  id: Generated<string>;
  organization_id: string;
  email_hash: string;
  reason: 'unsubscribe' | 'bounce' | 'manual';
  created_at: Timestamp;
}

export interface TaskTable {
  id: Generated<string>;
  organization_id: string;
  title: string;
  note: string | null;
  due_on: string | null;
  assignee_user_id: string | null;
  person_id: string | null;
  done_at: Date | null;
  done_by: string | null;
  created_by: string;
  created_at: Generated<Date>;
}

export interface SavedViewTable {
  id: Generated<string>;
  organization_id: string;
  owner_id: string;
  name: string;
  params: string;
  shared_role_id: string | null;
  created_at: Generated<Date>;
}

export interface JobTable {
  id: Generated<string>;
  organization_id: string;
  kind: JobKind;
  status: Generated<'queued' | 'running' | 'done' | 'failed'>;
  progress: Generated<number>;
  detail: string | null;
  error: string | null;
  params: Generated<unknown>;
  result: unknown;
  result_file_id: string | null;
  attempts: Generated<number>;
  created_by: string | null;
  created_at: Generated<Date>;
  claimed_at: Date | null;
  finished_at: Date | null;
}

export interface WebhookTable {
  id: Generated<string>;
  organization_id: string;
  url: string;
  secret_encrypted: string;
  topics: string[];
  active: Generated<boolean>;
  created_at: Generated<Date>;
}

export interface WebhookDeliveryTable {
  id: Generated<string>;
  organization_id: string;
  webhook_id: string;
  event: string;
  entity_type: string;
  entity_id: string | null;
  occurred_at: Date;
  status: Generated<'queued' | 'sending' | 'sent' | 'failed'>;
  attempts: Generated<number>;
  next_attempt_at: Generated<Date>;
  claimed_at: Date | null;
  response_status: number | null;
  error: string | null;
  sent_at: Date | null;
}

export interface IdempotencyKeyTable {
  organization_id: string;
  actor: string;
  key: string;
  route: string;
  request_hash: string;
  grants_hash: string | null;
  status_code: number | null;
  response: string | null;
  content_type: string | null;
  created_at: Generated<Date>;
}

export interface InstanceSettingTable {
  key: string;
  value: string;
  updated_at: Generated<Date>;
}

export interface OperatorEventTable {
  id: Generated<string>;
  at: Generated<Date>;
  action: 'tenant.exported' | 'tenant.purged';
  organization_id: string;
  hostname: string | null;
  detail: unknown;
}

// ---------- Grants (migrations 1000 to 1003) ----------

/** A column that may be left out on insert and can be empty. */
type Opt<T> = ColumnType<T | null, T | null | undefined, T | null>;
/** jsonb: read as it is, written as text (JSON.stringify). */
type Json<T> = ColumnType<T, string | undefined, string>;

export interface VnSettingsTable {
  organization_id: string;
  agent_scope: Generated<AgentScope>;
  agent_scope_by: Opt<string>;
  agent_scope_at: Opt<Date>;
  digest_mail: Generated<boolean>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface DigestSentTable {
  organization_id: string;
  user_id: string;
  week_of: string;
  sent_at: Timestamp;
}

export interface ProjectTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  vat_basis: Opt<VatBasis>;
  completed_on: Opt<string>;
  note: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ProjectAccessTable {
  organization_id: string;
  user_id: string;
  project_id: string;
  until: Opt<string>;
  created_at: Timestamp;
}

export interface FundingTable {
  id: Generated<string>;
  organization_id: string;
  project_id: string;
  funder: string;
  funder_kind: FunderKind;
  reference: Opt<string>;
  financing: Opt<Financing>;
  amount_cents: number;
  duties: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface FundingLetterTable {
  id: Generated<string>;
  organization_id: string;
  funding_id: string;
  kind: LetterKind;
  letter_on: string;
  note: Opt<string>;
  file_id: Opt<string>;
  created_at: Timestamp;
}

export interface FundingConditionTable {
  id: Generated<string>;
  organization_id: string;
  funding_id: string;
  key: ConditionKey;
  value: ColumnType<Record<string, unknown>, string, string>;
  template: Opt<string>;
  letter_id: Opt<string>;
  place: Opt<string>;
  confirmed_at: Opt<Date>;
  confirmed_by: Opt<string>;
  replaced_at: Opt<Date>;
  created_by: Opt<string>;
  created_at: Timestamp;
}

export interface BudgetLineTable {
  id: Generated<string>;
  organization_id: string;
  project_id: string;
  kind: LineKind;
  label: string;
  position: number;
  source: Opt<LineSource>;
  created_at: Timestamp;
}

export interface PlanVersionTable {
  id: Generated<string>;
  organization_id: string;
  project_id: string;
  version: number;
  approved_on: string;
  letter_id: Opt<string>;
  note: Opt<string>;
  created_by: Opt<string>;
  created_at: Timestamp;
}

export interface PlanAmountTable {
  organization_id: string;
  plan_version_id: string;
  line_id: string;
  cents: number;
}

export interface ImportRunTable {
  id: Generated<string>;
  organization_id: string;
  layout: ImportLayout;
  file_name: string;
  file_sha256: string;
  mapping: Json<Record<string, unknown>>;
  status: Generated<ImportStatus>;
  created_by: Opt<string>;
  created_at: Timestamp;
  finished_at: Opt<Date>;
}

export interface ReceiptTable {
  id: Generated<string>;
  organization_id: string;
  own_no: Opt<string>;
  kind: Generated<ReceiptKind>;
  payee: Opt<string>;
  reason: Opt<string>;
  invoice_no: Opt<string>;
  invoice_on: Opt<string>;
  service_from: Opt<string>;
  service_to: Opt<string>;
  paid_on: Opt<string>;
  amount_cents: number;
  net_cents: Opt<number>;
  invoice_cents: Opt<number>;
  credit_of: Opt<string>;
  payment_proof: Opt<PaymentProof>;
  object_count: Opt<number>;
  object_place: Opt<string>;
  object_until: Opt<string>;
  split_note: Opt<string>;
  note: Opt<string>;
  state: Generated<ReceiptState>;
  left_out_reason: Opt<string>;
  agent_draft: Generated<boolean>;
  import_run_id: Opt<string>;
  import_row: Opt<number>;
  created_by: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AllocationTable {
  id: Generated<string>;
  organization_id: string;
  receipt_id: string;
  project_id: string;
  line_id: string;
  line_kind: Generated<'expense'>;
  basis: Basis;
  cents: number;
  share_bp: Opt<number>;
}

export interface ReceiptReasonTable {
  id: Generated<string>;
  organization_id: string;
  receipt_id: string;
  rule: ReasonRule;
  funding_id: Opt<string>;
  reason: string;
  created_by: Opt<string>;
  created_at: Timestamp;
}

export interface ReceiptFileTable {
  organization_id: string;
  receipt_id: string;
  file_id: string;
  role: FileRole;
}

export interface IncomeTable {
  id: Generated<string>;
  organization_id: string;
  project_id: string;
  line_id: string;
  line_kind: Generated<'income'>;
  funding_id: Opt<string>;
  received_on: string;
  cents: number;
  payer: string;
  reason: string;
  spent_on: Opt<string>;
  file_id: Opt<string>;
  import_run_id: Opt<string>;
  import_row: Opt<number>;
  created_by: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ImportRowTable {
  organization_id: string;
  run_id: string;
  row_no: number;
  raw: Json<unknown>;
  parsed: ColumnType<unknown, string | null | undefined, string | null>;
  errors: Json<unknown[]>;
  decision: Generated<Decision>;
  match_id: Opt<string>;
  result: ColumnType<unknown, string | null | undefined, string | null>;
}

export interface ImportMappingTable {
  organization_id: string;
  layout: ImportLayout;
  signature: string;
  mapping: Json<Record<string, unknown>>;
  updated_at: Timestamp;
}

export interface ProofTable {
  id: Generated<string>;
  organization_id: string;
  funding_id: string;
  kind: ProofKind;
  from_on: string;
  to_on: string;
  version: Generated<number>;
  replaces_id: Opt<string>;
  correction_reason: Opt<string>;
  report: Opt<string>;
  explanations: Json<Record<string, string>>;
  seen: Json<string[]>;
  plan_version_id: Opt<string>;
  sha256: Opt<string>;
  pdf_file_id: Opt<string>;
  xlsx_file_id: Opt<string>;
  frozen_at: Opt<Date>;
  frozen_by: Opt<string>;
  filed_on: Opt<string>;
  filed_how: Opt<string>;
  reopened_at: Opt<Date>;
  outcome: Opt<string>;
  outcome_on: Opt<string>;
  created_by: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ProofRowTable {
  id: Generated<string>;
  organization_id: string;
  proof_id: string;
  side: LineKind;
  position: number;
  line_id: string;
  receipt_id: Opt<string>;
  income_id: Opt<string>;
  day: string;
  party: string;
  reason: string;
  own_no: Opt<string>;
  invoice_no: Opt<string>;
  invoice_on: Opt<string>;
  payment_cents: number;
  net_cents: Opt<number>;
  invoice_cents: Opt<number>;
  basis: Opt<Basis>;
  cents: number;
  note: Opt<string>;
}

export interface Database {
  vn_settings: VnSettingsTable;
  digest_sent: DigestSentTable;
  project: ProjectTable;
  project_access: ProjectAccessTable;
  funding: FundingTable;
  funding_letter: FundingLetterTable;
  funding_condition: FundingConditionTable;
  budget_line: BudgetLineTable;
  plan_version: PlanVersionTable;
  plan_amount: PlanAmountTable;
  import_run: ImportRunTable;
  import_row: ImportRowTable;
  import_mapping: ImportMappingTable;
  receipt: ReceiptTable;
  allocation: AllocationTable;
  receipt_reason: ReceiptReasonTable;
  receipt_file: ReceiptFileTable;
  income: IncomeTable;
  proof: ProofTable;
  proof_row: ProofRowTable;
  organization: OrganizationTable;
  app_user: AppUserTable;
  session: SessionTable;
  totp_recovery_code: TotpRecoveryCodeTable;
  webauthn_credential: WebauthnCredentialTable;
  webauthn_challenge: WebauthnChallengeTable;
  oidc_identity: OidcIdentityTable;
  audit_event: AuditEventTable;
  number_sequence: NumberSequenceTable;
  role: RoleTable;
  role_grant: RoleGrantTable;
  api_token: ApiTokenTable;
  person: PersonTable;
  consent: ConsentTable;
  erasure_log: ErasureLogTable;
  custom_field: CustomFieldTable;
  folder: FolderTable;
  file: FileTable;
  mail_template: MailTemplateTable;
  message: MessageTable;
  delivery: DeliveryTable;
  suppression: SuppressionTable;
  task: TaskTable;
  saved_view: SavedViewTable;
  job: JobTable;
  webhook: WebhookTable;
  webhook_delivery: WebhookDeliveryTable;
  idempotency_key: IdempotencyKeyTable;
  instance_setting: InstanceSettingTable;
  operator_event: OperatorEventTable;
}

export type AppUser = Selectable<AppUserTable>;

export function createDb(connectionString: string) {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: 10 }) }),
  });
}

export type Db = Kysely<Database>;
