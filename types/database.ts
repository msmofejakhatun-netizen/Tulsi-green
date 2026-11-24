export type UserRole = 'admin' | 'manager' | 'staff';
export type SalaryType = 'monthly' | 'hourly';
export type AttendanceMode = 'selfie_only' | 'location_only' | 'both';
export type AttendanceStatus = 'present' | 'half_day' | 'late' | 'absent';
export type ApprovalStatus = 'approved' | 'pending' | 'rejected';
export type PaymentStatus = 'paid' | 'pending';
export type OtpChannel = 'sms' | 'whatsapp';
export type LeaveType = 'casual' | 'paid' | 'sick' | 'unpaid';
export type LeaveStatus = 'pending' | 'approved' | 'rejected';
export type AnnouncementCategory = 'holiday' | 'notice';
export type SubscriptionPlan = 'trial' | 'starter' | 'pro';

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
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  branch_id: string | null;
  base_salary: number;
  salary_type: SalaryType;
  attendance_mode: AttendanceMode;
  is_active: boolean;
  created_at: string;
  branches?: Branch | null;
  organizations?: Organization | null;
}

export interface ManagerPermissions {
  id: number;
  can_manage_staff: boolean;
  can_approve_attendance: boolean;
  can_view_payroll: boolean;
  can_generate_payroll: boolean;
  can_edit_locations: boolean;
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
  punch_in_time: string | null;
  punch_out_time: string | null;
  punch_in_lat: number | null;
  punch_in_lng: number | null;
  punch_in_selfie_url: string | null;
  punch_out_selfie_url: string | null;
  status: AttendanceStatus;
  approval_status: ApprovalStatus;
  created_at?: string;
  users?: Pick<UserProfile, 'id' | 'full_name' | 'email' | 'phone' | 'role' | 'branch_id'> | null;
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
  updated_at?: string;
}
