export type StaffRole = "admin" | "customer_relations" | "jeweler";
export type JobType = "repair" | "appraisal" | "cleaning" | "custom_design";
export type WorkOrderStatus =
  | "intake" | "needs_quote" | "ready_to_send" | "awaiting_approval"
  | "in_progress" | "ready_for_pickup" | "closed";
export type QuoteStatus = "ready_to_send" | "sent" | "approved" | "declined" | "superseded";
export type LeadSource = "powerfulform" | "ring_facet" | "clientbook" | "walk_in" | "phone" | "email" | "other";
export type LeadStatus = "new" | "contacted" | "quoted" | "appointment_set" | "won" | "lost";
export type AppointmentKind =
  | "ring_consult" | "custom_consult" | "appraisal" | "repair_drop_off" | "pickup" | "design_review" | "other";
export type AttachmentKind = "photo" | "appraisal_pdf" | "document";
export type UploadStatus = "pending" | "uploaded" | "failed";

export interface Staff {
  id: string;
  full_name: string;
  short_name: string;
  email: string;
  role: StaffRole;
  active: boolean;
}

export interface Customer {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  notes: string;
  clientbook_url: string | null;
  lightspeed_customer_id: string | null;
  created_at: Date;
}

export interface WorkOrder {
  id: string;
  number: string;
  customer_id: string;
  lead_id: string | null;
  job_type: JobType;
  title: string;
  item_description: string;
  intake_condition: string;
  requires_quote: boolean;
  status: WorkOrderStatus;
  assigned_to: string | null;
  target_date: string | null;
  notes: string;
  shopify_order_ref: string | null;
  lightspeed_ref: string | null;
  picked_up_at: Date | null;
  closed_reason: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface QuoteVersion {
  id: string;
  work_order_id: string;
  version: number;
  price: string; // numeric kept as an exact string, never converted to a float
  scope: string;
  turnaround: string;
  status: QuoteStatus;
  created_by: string;
  created_at: Date;
  sent_by: string | null;
  sent_at: Date | null;
  sent_via: string | null;
  decided_by: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  follow_up_date: string | null;
}

export interface Lead {
  id: string;
  customer_id: string | null;
  source: LeadSource;
  interest: string;
  details: string;
  status: LeadStatus;
  owner_id: string | null;
  next_step: string | null;
  due_date: string | null;
  intake_submission_id: string | null;
  created_at: Date;
}

export interface IntakeSubmission {
  id: string;
  source: "powerfulform" | "ring_facet";
  external_submission_id: string | null;
  email_message_id: string | null;
  gmail_thread_id: string | null;
  submitted_at: Date;
  contact_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  interest: string;
  message: string;
  payload: Record<string, unknown>;
  review_status: "pending" | "imported" | "dismissed";
  lead_id: string | null;
}

export interface Appointment {
  id: string;
  customer_id: string;
  lead_id: string | null;
  work_order_id: string | null;
  kind: AppointmentKind;
  starts_at: Date;
  ends_at: Date;
  staff_id: string | null;
  notes: string;
  booked_via: string;
  canceled_at: Date | null;
}

export interface Attachment {
  id: string;
  customer_id: string;
  work_order_id: string | null;
  kind: AttachmentKind;
  file_name: string;
  mime_type: string;
  size_bytes: string;
  storage_path: string;
  upload_status: UploadStatus;
  upload_attempts: number;
  last_error: string | null;
  uploaded_by: string | null;
  created_at: Date;
  uploaded_at: Date | null;
}

export interface Activity {
  id: string;
  occurred_at: Date;
  actor_id: string | null;
  actor_name: string | null;
  customer_id: string | null;
  work_order_id: string | null;
  work_order_number?: string | null;
  lead_id: string | null;
  action: string;
  summary: string;
}

export const STATUS_FLOW: WorkOrderStatus[] = [
  "intake", "needs_quote", "ready_to_send", "awaiting_approval", "in_progress", "ready_for_pickup", "closed",
];
