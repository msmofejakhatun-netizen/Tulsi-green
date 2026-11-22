export type UserRole = 'admin' | 'manager' | 'staff';
export type SalaryType = 'monthly' | 'hourly';
export type AttendanceMode = 'selfie_only' | 'location_only' | 'both';
export type AttendanceStatus = 'present' | 'half_day' | 'late' | 'absent';
export type ApprovalStatus = 'approved' | 'pending' | 'rejected';
export type PaymentStatus = 'paid' | 'pending';
export type OtpChannel = 'sms' | 'whatsapp';

export interface Branch {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
  created_at: string;
}

export interface UserProfile {
  id: string;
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
