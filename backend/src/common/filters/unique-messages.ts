/** Plain messages for database rules that stop duplicates. */
export const UNIQUE_MESSAGES: Record<string, string> = {
  uq_users_email: 'This email is already registered',
  uq_users_phone: 'This phone number is already registered',
  uq_hospitals_license: 'A hospital with this licence number already exists',
  uq_blood_requests_live:
    'This patient already has an open request for the same blood at this hospital',
  uq_response_one_commitment:
    'You are already helping with another request. Withdraw from it first',
  uq_abuse_reports_active: 'You already have an open report about this person',
  uq_donor_circle_active: 'This patient already has an active donor circle',
  uq_block: 'You already blocked this person',
  uq_request_review: 'This request already has a review',
  uq_donor_profile_user: 'You already have a donor profile',
  uq_inventory:
    'Stock for this group and component already exists; please retry',
  uq_camp_registration: 'You are already registered for this camp',
};
