const parseTermExamMark = (value) => {
  if (value == null || (typeof value === 'string' && value.trim() === '')) return null;
  if (typeof value === 'string' && !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) return NaN;
  if (typeof value !== 'string' && typeof value !== 'number') return NaN;

  const mark = Number(value);
  return Number.isFinite(mark) && mark >= 0 ? mark : NaN;
};

const isMarkObject = (value) => value && Object.getPrototypeOf(value) === Object.prototype;

const validateTermExamMarks = (marks, section, distribution = []) => {
  if (!isMarkObject(marks)) return { error: 'Marks must be grouped by question part' };

  const questionOffset = section === 'B' ? 4 : 0;
  let total = 0;
  for (const [part, questions] of Object.entries(marks)) {
    if (!/^[a-g]$/.test(part) || !isMarkObject(questions)) return { error: 'Invalid question part' };

    for (const [question, value] of Object.entries(questions)) {
      if (!/^[1-8]$/.test(question)) return { error: `Invalid question ${question}` };
      const mark = parseTermExamMark(value);
      if (mark === null) continue;
      if (Number.isNaN(mark)) return { error: `Q${question}${part} must be a non-negative number` };

      const localQuestion = Number(question) - questionOffset;
      if (section && (localQuestion < 1 || localQuestion > 4)) {
        return { error: `Q${question}${part} is outside Section ${section}` };
      }
      const field = `Q${localQuestion}${part}`;
      const maximum = distribution.reduce((sum, row) => sum + (Number(row[field]) || 0), 0);
      if (distribution.length > 0 && mark > maximum) {
        return { error: `Q${question}${part} exceeds its allocation of ${maximum}` };
      }
      total += mark;
    }
  }
  if (!Number.isFinite(total)) return { error: 'Combined marks exceed the supported range' };
  return { totalMarks: Number(total.toFixed(2)) };
};

module.exports = { parseTermExamMark, validateTermExamMarks };
