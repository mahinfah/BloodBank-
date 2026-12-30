import { BloodGroup, ComponentType } from '../db/index.js';

const { A_POS, A_NEG, B_POS, B_NEG, AB_POS, AB_NEG, O_POS, O_NEG } = BloodGroup;

/**
 * Which groups a patient can receive, exact group first.
 * A blood bank must confirm these tables before launch. The hospital still
 * cross-matches every unit and makes the final decision.
 */
const RED_CELLS: Record<BloodGroup, BloodGroup[]> = {
  [O_NEG]: [O_NEG],
  [O_POS]: [O_POS, O_NEG],
  [A_NEG]: [A_NEG, O_NEG],
  [A_POS]: [A_POS, A_NEG, O_POS, O_NEG],
  [B_NEG]: [B_NEG, O_NEG],
  [B_POS]: [B_POS, B_NEG, O_POS, O_NEG],
  [AB_NEG]: [AB_NEG, A_NEG, B_NEG, O_NEG],
  [AB_POS]: [AB_POS, AB_NEG, A_POS, B_POS, A_NEG, B_NEG, O_POS, O_NEG],
};

/** Whole blood also carries the donor's plasma, so the ABO letter must be the same. */
const WHOLE_BLOOD: Record<BloodGroup, BloodGroup[]> = {
  [O_NEG]: [O_NEG],
  [O_POS]: [O_POS, O_NEG],
  [A_NEG]: [A_NEG],
  [A_POS]: [A_POS, A_NEG],
  [B_NEG]: [B_NEG],
  [B_POS]: [B_POS, B_NEG],
  [AB_NEG]: [AB_NEG],
  [AB_POS]: [AB_POS, AB_NEG],
};

/** Groups that may be given to this patient, best choice first. */
export function compatibleGroups(
  patient: BloodGroup,
  component: ComponentType,
): BloodGroup[] {
  if (component === ComponentType.RED_CELLS) return RED_CELLS[patient];
  if (component === ComponentType.WHOLE_BLOOD) return WHOLE_BLOOD[patient];
  // Platelets and plasma follow other rules, so only the exact group is suggested.
  return [patient];
}
