export type UserRole = 'admin' | 'manager' | 'staff';
export type SalaryType = 'monthly' | 'hourly';
export type AttendanceMode = 'selfie_only' | 'location_only' | 'both';
export type AttendanceStatus =
  | 'present'
  | 'half_day'
  | 'late'
  | 'absent'
  | 'invalid'
  | 'punch_error';
export type CanonicalAttendanceStatus = 'present' | 'half_day' | 'invalid' | 'absent';
export type ApprovalStatus = 'approved' | 'pending' | 'rejected';
export type PaymentStatus = 'paid' | 'pending';
export type OtpChannel = 'sms' | 'whatsapp';
export type LeaveType = 'casual' | 'paid' | 'sick' | 'unpaid';
export type LeaveStatus = 'pending' | 'approved' | 'rejected';
export type AnnouncementCategory = 'holiday' | 'notice';
export type SubscriptionPlan = 'trial' | 'starter' | 'pro';
export type OnboardingStatus = 'pending' | 'approved' | 'rejected';
export type EmployeeDocType = 'aadhaar' | 'pan' | 'resume' | 'photo' | 'other';
export type HrLetterType = 'offer' | 'appointment' | 'joining' | 'experience';

export interface CompanySettings {
  id: number;
  organization_id?: string | null;
  company_name: string;
  address: string;
  phone: string;
  email: string;
  gst_cin?: string;
  logo_url: string | null;
  signature_url: string | null;
  hr_name: string;
  hr_designation: string;
  updated_at?: string;
}

export interface Organization {
  id: string;
  name: string;
  logo_url: string | null;
  subscription_plan: SubscriptionPlan;
  staff_limit: number;
  created_at: string;
}

export interface Branch {
  id: string;
  organization_id?: string | null;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
  created_at: string;
}

export interface UserProfile {
  id: string;
  organization_id?: string | null;
  emp_code?: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  designation?: string | null;
  department?: string | null;
  joining_date?: string | null;
  blood_group?: string | null;
  emergency_contact?: string | null;
  address?: string | null;
  bank_account?: string | null;
  ifsc_code?: string | null;
  onboarding_status?: OnboardingStatus;
  profile_photo_url?: string | null;
  role: UserRole;
  branch_id: string | null;
  base_salary: number;
  salary_type: SalaryType;
  attendance_mode: AttendanceMode;
  is_active: boolean;
  registered_device_id?: string | null;
  registered_device_label?: string | null;
  device_status?: 'approved' | 'pending' | 'rejected' | null;
  created_at: string;
  branches?: Branch | null;
  organizations?: Organization | null;
}

export interface ManagerPermissions {
  id: number;
  can_manage_staff: boolean;
  can_manage_letters: boolean;
  can_approve_attendance: boolean;
  can_view_payroll: boolean;
  can_generate_payroll: boolean;
  can_edit_locations: boolean;
}

export interface EmployeeDocument {
  id: string;
  organization_id?: string | null;
  user_id: string;
  doc_type: EmployeeDocType;
  doc_number?: string;
  file_name?: string;
  file_url: string;
  verified_by_admin?: boolean;
  uploaded_at: string;
}

export interface LetterContentJson {
  reference_no: string;
  employee_name: string;
  emp_code: string;
  employee_email: string;
  employee_address: string;
  designation: string;
  department: string;
  branch_name: string;
  joining_date: string;
  relieving_date?: string;
  reporting_manager: string;
  probation_days: number;
  working_hours: string;
  salary_type: SalaryType;
  monthly_gross: number;
  annual_ctc: number;
  basic_salary: number;
  hra: number;
  special_allowance: number;
  standard_deductions: number;
  custom_remarks?: string;
}

export interface GeneratedLetter {
  id: string;
  organization_id?: string | null;
  user_id: string;
  letter_type: HrLetterType;
  issue_date: string;
  content_json: LetterContentJson;
  issued_by: string | null;
  created_at: string;
  users?: Pick<
    UserProfile,
    'id' | 'emp_code' | 'full_name' | 'email' | 'designation' | 'department' | 'role'
  > | null;
}

export interface OtpVerification {
  id: string;
  phone: string;
  channel: OtpChannel;
  otp_code: string;
  expires_at: string;
  verified: boolean;
  attempts: number;
  created_at: string;
}

export interface AttendanceLog {
  id: string;
  organization_id?: string | null;
  user_id: string;
  branch_id: string | null;
  date: string;
  shift_slot?: number | null;
  shift_id?: string | null;
  punch_in_time: string | null;
  punch_out_time: string | null;
  punch_in_lat: number | null;
  punch_in_lng: number | null;
  punch_out_lat?: number | null;
  punch_out_lng?: number | null;
  punch_in_accuracy?: number | null;
  is_location_suspicious?: boolean | null;
  suspicious_reason?: string | null;
  punch_in_selfie_url: string | null;
  punch_out_selfie_url: string | null;
  status: AttendanceStatus;
  attendance_status?: CanonicalAttendanceStatus | null;
  is_late?: boolean | null;
  late_minutes?: number | null;
  is_early?: boolean | null;
  early_minutes?: number | null;
  worked_minutes?: number | null;
  break_minutes?: number | null;
  status_reason?: string | null;
  approval_status: ApprovalStatus;
  created_at?: string;
  users?: Pick<
    UserProfile,
    'id' | 'emp_code' | 'full_name' | 'email' | 'phone' | 'role' | 'branch_id'
  > | null;
  branches?: Pick<Branch, 'id' | 'name'> | null;
}

export interface PayrollRecord {
  id: string;
  organization_id?: string | null;
  user_id: string;
  month_year: string;
  total_days: number;
  present_days: number;
  overtime_hours: number;
  deductions: number;
  net_salary: number;
  payment_status: PaymentStatus;
  created_at: string;
  users?: UserProfile | null;
}

export interface ShiftTemplate {
  id: string;
  organization_id?: string | null;
  name: string;
  start_time: string; // 'HH:MM' 24h
  end_time: string; // 'HH:MM' 24h
  duration_minutes: number;
  is_open_shift?: boolean | null;
  created_at: string;
}

export interface StaffShift {
  id: string;
  organization_id?: string | null;
  user_id: string;
  branch_id: string | null;
  template_id?: string | null;
  shift_name: string;
  shift_date: string; // 'YYYY-MM-DD'
  start_time: string; // '09:00'
  end_time: string; // '18:00'
  duration_minutes: number;
  shift_order?: number;
  is_open_shift?: boolean | null;
  created_at: string;
  branches?: Pick<Branch, 'id' | 'name'> | null;
  users?: (Pick<UserProfile, 'id' | 'full_name' | 'email' | 'role' | 'branch_id'> & {
    branches?: Pick<Branch, 'id' | 'name'> | null;
  }) | null;
}

export interface LeaveBalance {
  id: string;
  organization_id?: string | null;
  user_id: string;
  casual_total: number;
  paid_total: number;
  sick_total: number;
  unpaid_used: number;
  created_at: string;
}

export interface LeaveRequest {
  id: string;
  organization_id?: string | null;
  user_id: string;
  leave_type: LeaveType;
  start_date: string; // 'YYYY-MM-DD'
  end_date: string; // 'YYYY-MM-DD'
  days_count: number;
  reason: string;
  status: LeaveStatus;
  created_at: string;
  users?: (Pick<UserProfile, 'id' | 'full_name' | 'email' | 'phone' | 'role' | 'branch_id'> & {
    branches?: Pick<Branch, 'id' | 'name'> | null;
  }) | null;
}

export interface Announcement {
  id: string;
  organization_id?: string | null;
  title: string;
  message: string;
  category?: AnnouncementCategory;
  event_date?: string | null;
  created_at: string;
}

export interface AppSettings {
  id: number;
  leaves_enabled: boolean;
  full_day_hours: number;
  half_day_hours: number;
  grace_minutes: number;
  day_cutoff_time?: string | null;
  updated_at?: string;
}

export type DeviceChangeStatus = 'pending' | 'approved' | 'rejected';

export interface DeviceChangeRequest {
  id: string;
  user_id: string;
  requested_device_id: string;
  requested_device_label: string;
  status: DeviceChangeStatus;
  reviewed_by: string | null;
  created_at: string;
  reviewed_at: string | null;
  users?: (Pick<
    UserProfile,
    'id' | 'emp_code' | 'full_name' | 'email' | 'phone' | 'role' | 'registered_device_label' | 'registered_device_id'
  > & {
    branches?: Pick<Branch, 'id' | 'name'> | null;
  }) | null;
  reviewer?: Pick<UserProfile, 'id' | 'full_name' | 'role'> | null;
}

export type AdvancePaymentMode = 'Cash' | 'UPI' | 'Bank Transfer';
export type AdvanceStatus = 'pending' | 'approved' | 'rejected' | 'deducted';

export interface StaffAdvance {
  id: string;
  organization_id?: string | null;
  user_id: string;
  branch_id?: string | null;
  amount: number;
  advance_date: string; // 'YYYY-MM-DD'
  deduct_month: string; // 'YYYY-MM'
  payment_mode: AdvancePaymentMode;
  reason: string;
  photo_url: string | null;
  status: AdvanceStatus;
  approved_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  branches?: Pick<Branch, 'id' | 'name'> | null;
  users?: (Pick<
    UserProfile,
    'id' | 'emp_code' | 'full_name' | 'email' | 'phone' | 'role' | 'designation' | 'branch_id' | 'organization_id'
  > & {
    branches?: Pick<Branch, 'id' | 'name'> | null;
  }) | null;
  approver?: Pick<UserProfile, 'id' | 'full_name' | 'role'> | null;
}


