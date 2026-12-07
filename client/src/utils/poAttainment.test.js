import { computeCoursePOValues, computePOValues, summarizeBinaryPO } from './poAttainment';

const outcomes = ['PO1', 'PO2', 'PO3'];
const clos = [{ cloNumber: 'CLO1', ploAssessed: '1, 3' }, { cloNumber: 'CO2', ploAssessed: '1' }];
const mapping = { CO1: [1, 3], CO2: [1] };
const students = [
  { rollNumber: 'one', coValues: { CO1: 0, CO2: 0 } },
  { rollNumber: 'two', coValues: { CO1: 54, CO2: 56 } },
];

test('preserves mapped zero and an unmapped PO separately in both course and combined reports', () => {
  const normalized = [[0, null, 0], [0.55, null, 0.54]];
  expect(computeCoursePOValues(students, clos, outcomes).map(row => row.poValues)).toEqual(normalized);
  expect(computePOValues(students, outcomes, mapping).map(row => row.poValues)).toEqual(normalized);
});

test('reports zero achievers, an unassessed PO, and positive achievement separately', () => {
  const rows = computePOValues(students, outcomes, mapping, true);
  expect(rows.map(row => row.poValues)).toEqual([[0, null, 0], [1, null, 0]]);
  expect(summarizeBinaryPO(rows, 0)).toEqual({ count: 1, proportion: 0.5 });
  expect(summarizeBinaryPO(rows, 1)).toBeNull();
  expect(summarizeBinaryPO(rows, 2)).toEqual({ count: 0, proportion: 0 });
});
