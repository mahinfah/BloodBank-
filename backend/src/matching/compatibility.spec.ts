import { BloodGroup, ComponentType } from '../db/index.js';
import { compatibleGroups } from './compatibility.js';

describe('compatibleGroups', () => {
  const groups = Object.values(BloodGroup);

  /** The biological rule, written another way: every antigen of the donor must exist in the patient. */
  const antigens = (g: string) => [
    ...g.replace('O', '').replace('-', '').replace('+', 'D'),
  ];
  const suits = (donor: string, patient: string) =>
    antigens(donor).every((a) => antigens(patient).includes(a));

  it.each(groups)('red cells for %s follow the antigen rule', (patient) => {
    expect(
      [...compatibleGroups(patient, ComponentType.RED_CELLS)].sort(),
    ).toEqual(groups.filter((d) => suits(d, patient)).sort());
  });

  it.each(groups)('whole blood for %s keeps the same ABO letter', (patient) => {
    const abo = (g: string) => g.slice(0, -1);
    expect(
      [...compatibleGroups(patient, ComponentType.WHOLE_BLOOD)].sort(),
    ).toEqual(
      groups.filter((d) => abo(d) === abo(patient) && suits(d, patient)).sort(),
    );
  });

  it('always puts the exact group first', () => {
    for (const component of Object.values(ComponentType)) {
      for (const g of groups) expect(compatibleGroups(g, component)[0]).toBe(g);
    }
  });
});
