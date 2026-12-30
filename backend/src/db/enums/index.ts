// Shared enums. Names match the PostgreSQL enum types in schema.sql.
export enum Role {
  ADMIN = 'ADMIN',
  HOSPITAL_STAFF = 'HOSPITAL_STAFF',
  DONOR = 'DONOR',
  REQUESTER = 'REQUESTER',
}
export enum BloodGroup {
  A_POS = 'A+',
  A_NEG = 'A-',
  B_POS = 'B+',
  B_NEG = 'B-',
  AB_POS = 'AB+',
  AB_NEG = 'AB-',
  O_POS = 'O+',
  O_NEG = 'O-',
}
export enum ComponentType {
  WHOLE_BLOOD = 'WHOLE_BLOOD',
  RED_CELLS = 'RED_CELLS',
  PLATELETS = 'PLATELETS',
  PLASMA = 'PLASMA',
}
export enum StaffStatus {
  INVITED = 'INVITED',
  ACTIVE = 'ACTIVE',
  REVOKED = 'REVOKED',
}
export enum ReportReason {
  FAKE_REQUEST = 'FAKE_REQUEST',
  HARASSMENT = 'HARASSMENT',
  SPAM = 'SPAM',
  FALSE_INFORMATION = 'FALSE_INFORMATION',
  OTHER = 'OTHER',
}
export enum ReportStatus {
  OPEN = 'OPEN',
  UNDER_REVIEW = 'UNDER_REVIEW',
  ACTION_TAKEN = 'ACTION_TAKEN',
  DISMISSED = 'DISMISSED',
}
export enum CampStatus {
  OPEN = 'OPEN',
  FULL = 'FULL',
  CANCELLED = 'CANCELLED',
  COMPLETED = 'COMPLETED',
}
export enum Urgency {
  NORMAL = 'NORMAL',
  URGENT = 'URGENT',
  CRITICAL = 'CRITICAL',
}
export enum RequestStatus {
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
  OPEN = 'OPEN',
  STOCK_HELD = 'STOCK_HELD',
  SEARCHING = 'SEARCHING',
  MATCHED = 'MATCHED',
  FULFILLED = 'FULFILLED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
}
export enum ResponseStatus {
  ASKED = 'ASKED',
  ACCEPTED = 'ACCEPTED',
  STANDBY = 'STANDBY',
  DECLINED = 'DECLINED',
  WITHDRAWN = 'WITHDRAWN',
  DONATED = 'DONATED',
  CLOSED = 'CLOSED',
}
export enum RegistrationStatus {
  REGISTERED = 'REGISTERED',
  ATTENDED = 'ATTENDED',
}
export enum LedgerType {
  IN = 'IN',
  OUT = 'OUT',
}
export enum Gender {
  MALE = 'MALE',
  FEMALE = 'FEMALE',
  OTHER = 'OTHER',
}
export enum HoldStatus {
  ACTIVE = 'ACTIVE',
  HANDED_OVER = 'HANDED_OVER',
  RELEASED = 'RELEASED',
  EXPIRED = 'EXPIRED',
}
export enum MemberStatus {
  INVITED = 'INVITED',
  ACTIVE = 'ACTIVE',
  DECLINED = 'DECLINED',
  LEFT = 'LEFT',
}
export enum Channel {
  EMAIL = 'EMAIL',
  WEB_PUSH = 'WEB_PUSH',
}
export enum NotificationStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
}

/** A request in one of these stages is still being worked on. */
export const LIVE_REQUEST = [
  RequestStatus.PENDING_VERIFICATION,
  RequestStatus.OPEN,
  RequestStatus.STOCK_HELD,
  RequestStatus.SEARCHING,
  RequestStatus.MATCHED,
];
