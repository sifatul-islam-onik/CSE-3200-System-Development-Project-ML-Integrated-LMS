import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import MarkEntry from '../../components/MarkEntry';
import { getTermExamMarks, saveTermExamMarks, getMarkHistory } from '../../services/termExamMarksService';
import { submitOCRJob, getOCRJobStatus, getQueueStatus } from '../../services/ocrJobService';
import { getSectionAData } from '../../services/attainmentService';
import { getCourseProfile } from '../../services/courseProfileService';

// Explicit factories, because the real services import axios as an ES module, which this Jest setup does not parse
jest.mock('../../services/termExamMarksService', () => ({
  getTermExamMarks: jest.fn(), saveTermExamMarks: jest.fn(), getMarkHistory: jest.fn()
}));
jest.mock('../../services/ocrJobService', () => ({
  submitOCRJob: jest.fn(), getOCRJobStatus: jest.fn(), getQueueStatus: jest.fn()
}));
jest.mock('../../services/attainmentService', () => ({ getSectionAData: jest.fn(), saveSectionAData: jest.fn() }));
jest.mock('../../services/courseProfileService', () => ({ getCourseProfile: jest.fn() }));

const blankMarks = () => Object.fromEntries(
  ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(row => [
    row, Object.fromEntries(['1', '2', '3', '4', '5', '6', '7', '8'].map(q => [q, '']))
  ])
);

const course = { _id: 'course1', courseCode: 'CSE-2101' };
const students = [
  { _id: 'student1', name: 'Student One', roll: '1' },
  { _id: 'student2', name: 'Student Two', roll: '2' }
];

describe('MarkEntry with an OCR result', () => {
  let container;
  let root;
  let saved;

  const cell = (row, question) => container.querySelector(`[data-row="${row}"][data-col="${question}"]`);
  const button = (label) => Array.from(container.querySelectorAll('button')).find(b => b.textContent.includes(label));
  const click = async (label) => { await act(async () => { button(label).click(); }); };
  const type = async (input, value) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  beforeEach(async () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    saved = {};
    const ocrMarks = blankMarks();
    ocrMarks.a['1'] = '5';

    getQueueStatus.mockResolvedValue({ success: false });
    getCourseProfile.mockResolvedValue({ success: false });
    getSectionAData.mockResolvedValue({
      success: true,
      data: { sectionARows: [{ coNumber: 'CO1', Q1a: 35, Q2a: 35, Q3a: 35, Q4a: 35 }], sectionBRows: [] }
    });
    getTermExamMarks.mockImplementation(async (studentId) => {
      if (!saved[studentId]) throw new Error('404');
      return { success: true, data: { marks: saved[studentId], imageUrl: null } };
    });
    saveTermExamMarks.mockImplementation(async ({ studentId, marks }) => {
      saved[studentId] = marks;
      return { success: true };
    });
    submitOCRJob.mockResolvedValue({ success: true, jobId: 'job1' });
    getOCRJobStatus.mockResolvedValue({
      success: true,
      data: { jobId: 'job1', studentId: 'student1', status: 'completed', progress: 100, marks: ocrMarks, review: null }
    });

    // jsdom does not decode images; the grid only needs the upload to reach the OCR service
    global.URL.createObjectURL = () => 'data:image/jpeg;base64,AA==';
    global.URL.revokeObjectURL = () => {};
    global.Image = class { set src(_) { setTimeout(() => this.onerror(), 0); } };
    jest.spyOn(console, 'error').mockImplementation(() => {});

    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
    await act(async () => {
      root.render(<MarkEntry course={course} students={students} section="A" onClose={() => {}} />);
    });

    const fileInput = container.querySelector('input[type="file"]');
    Object.defineProperty(fileInput, 'files', { value: [new File(['x'], 'script.jpg', { type: 'image/jpeg' })] });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    await click('Process Image'); // submits the script and moves to student 2
    await click('Previous');
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    jest.restoreAllMocks();
  });

  it('keeps the teacher\'s correction when returning to a student', async () => {
    expect(cell('a', '1').value).toBe('5');

    await type(cell('a', '1'), '6');
    await click('Next');
    expect(saved.student1.a['1']).toBe('6');

    await click('Previous');
    expect(cell('a', '1').value).toBe('6');

    await click('Next');
    expect(saved.student1.a['1']).toBe('6');
  });

  it('sends the OCR job only with the marks it pre-filled', async () => {
    await click('Next');
    expect(saveTermExamMarks).toHaveBeenLastCalledWith(expect.objectContaining({ studentId: 'student1', ocrJobId: 'job1' }));

    await type(cell('a', '1'), '4');
    await click('Save');
    expect(saveTermExamMarks).toHaveBeenLastCalledWith(expect.objectContaining({ studentId: 'student2', ocrJobId: null }));
  });

  it('shows who changed a mark, what OCR read and what was saved', async () => {
    getMarkHistory.mockResolvedValue({
      success: true,
      data: [{
        _id: 'entry1', action: 'save', changedByName: 'Test Teacher', changedByEmail: 'teacher@university.edu',
        createdAt: '2026-12-26T08:00:00.000Z', ocrJobId: 'job1', ocrReadingFound: true,
        changes: [
          { question: '1', part: 'a', ocrValue: '5', previousValue: '', newValue: '6', flagged: true },
          { question: '2', part: 'a', ocrValue: '4', previousValue: '', newValue: '4.0', flagged: false }
        ]
      }]
    });
    await click('History');

    expect(getMarkHistory).toHaveBeenCalledWith('student1', 'course1', 'A');
    const history = container.querySelector('.mark-history');
    expect(history.textContent).toContain('Test Teacher');
    expect(history.textContent).toContain('1 cell different from the reading');
    const corrected = Array.from(history.querySelectorAll('.mark-history-corrected'));
    expect(corrected.map(row => Array.from(row.cells).map(c => c.textContent))).toEqual([['Q1a', '5', 'blank', '6']]);
  });
});
