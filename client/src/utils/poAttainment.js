const mappedCOsByPO = (programOutcomes, combinedMapping) => {
  const entries = Object.entries(combinedMapping);
  return programOutcomes.map((_, index) => entries
    .filter(([, outcomes]) => outcomes.includes(index + 1))
    .map(([co]) => co));
};

const courseMapping = (courseOutcomes) => Object.fromEntries(courseOutcomes.map(co => [
  String(co.cloNumber || '').replace('CLO', 'CO'),
  (co.ploAssessed || '').split(',').map(value => parseInt(value.trim(), 10)),
]));

export const computePOValues = (students, programOutcomes, mapping, binary = false) => {
  if (!students?.length || !programOutcomes?.length || !mapping) return [];

  const mappedCOs = mappedCOsByPO(programOutcomes, mapping);
  return students.map(({ rollNumber, coValues }) => ({
    rollNumber,
    poValues: mappedCOs.map(cos => {
      if (cos.length === 0) return null;
      if (binary) return Number(cos.some(co => (coValues?.[co] || 0) >= 55));

      const weight = 1 / cos.length;
      const mean = cos.reduce((sum, co) => sum + (coValues?.[co] || 0) * weight, 0);
      return Number((mean / 100).toFixed(4));
    }),
  }));
};

export const computeCoursePOValues = (students, courseOutcomes, programOutcomes, binary = false) => (
  courseOutcomes?.length ? computePOValues(students, programOutcomes, courseMapping(courseOutcomes), binary) : []
);

export const summarizeBinaryPO = (rows, poIndex) => {
  const assessed = rows.map(row => row.poValues[poIndex]).filter(value => value != null);
  if (assessed.length === 0) return null;

  const count = assessed.filter(value => value === 1).length;
  return { count, proportion: count / assessed.length };
};
