const { validate: isUuid } = require('uuid');
const MarkChangeLog = require('../models/MarkChangeLog');
const TermExamMarks = require('../models/TermExamMarks');
const ocrJobStore = require('./ocrJobStore');
const { parseTermExamMark } = require('./termExamMarks');

const PARTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const QUESTIONS = ['1', '2', '3', '4', '5', '6', '7', '8'];
const OCR_LOOKUP_TIMEOUT_MS = 2000;

const cellText = (marks, part, question) => String(marks?.[part]?.[question] ?? '').trim();

// '5' and '5.0' are the same mark
const isSameMark = (a, b) => a === b || parseTermExamMark(a) === parseTermExamMark(b);

// Cells whose saved value changed. With listOcrCorrections, also cells saved differently from the OCR reading:
// clearing a mark that OCR invented leaves the saved value blank before and after, but it is still a correction.
const diffMarks = (previousMarks, newMarks, ocr = null, listOcrCorrections = false) => {
  const changes = [];
  for (const question of QUESTIONS) {
    for (const part of PARTS) {
      const previousValue = cellText(previousMarks, part, question);
      const newValue = cellText(newMarks, part, question);
      const ocrValue = ocr ? cellText(ocr.marks, part, question) : null;

      const changed = !isSameMark(previousValue, newValue);
      const corrected = listOcrCorrections && ocr && !isSameMark(ocrValue, newValue);
      if (!changed && !corrected) continue;

      changes.push({
        question,
        part,
        ocrValue,
        previousValue,
        newValue,
        flagged: Boolean(ocr?.review?.[part]?.includes(question))
      });
    }
  }
  return changes;
};

// Reads the OCR result from the server's own job store, so the log does not depend on what the client reports.
// Returns null if the job is unknown, expired or belongs to another record. Saving marks must not wait for Redis:
// its client retries forever while disconnected, hence the timeout.
const findOcrReading = async (ocrJobId, { userId, studentId, courseId, section }) => {
  let timer;
  try {
    const job = await Promise.race([
      ocrJobStore.getJob(ocrJobId),
      new Promise(resolve => { timer = setTimeout(resolve, OCR_LOOKUP_TIMEOUT_MS, null); })
    ]);
    const matches = job && job.status === 'completed' && job.marks
      && job.userId === String(userId)
      && job.studentId === String(studentId)
      && job.courseId === String(courseId)
      && (job.section || null) === (section || null);
    return matches ? { marks: job.marks, review: job.review } : null;
  } catch (error) {
    console.error('OCR reading lookup error:', error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const author = (user) => ({ changedBy: user._id, changedByName: user.name, changedByEmail: user.email });

// Saves a student's marks together with a log entry. The entry is written first, so marks are never changed
// without one; it is withdrawn if the marks are not saved. Returns null if other saves keep getting in first.
const saveMarksWithLog = async ({ studentId, courseId, section, update, user, ocrJobId }) => {
  const record = { student: studentId, course: courseId, section: section || null };
  const jobId = typeof ocrJobId === 'string' && isUuid(ocrJobId) ? ocrJobId : null;
  const ocr = jobId && await findOcrReading(jobId, { userId: user._id, studentId, courseId, section });

  for (let attempt = 0; attempt < 3; attempt++) {
    const previous = await TermExamMarks.findOne(record).select('marks lastModified').lean();
    // Corrections to one OCR reading are listed once, on the first save that used it
    const firstUse = Boolean(ocr) && !(await MarkChangeLog.exists({ ...record, ocrJobId: jobId }));
    const entry = await MarkChangeLog.create({
      ...record,
      ...author(user),
      action: 'save',
      ocrJobId: jobId,
      ocrReadingFound: Boolean(ocr),
      changes: diffMarks(previous?.marks, update.marks, ocr, firstUse)
    });

    let saved = null;
    try {
      saved = await TermExamMarks.findOneAndUpdate(
        // Matches only if nobody saved since `previous` was read
        previous ? { _id: previous._id, lastModified: previous.lastModified ?? null } : record,
        update,
        { new: true, upsert: !previous, runValidators: true }
      );
    } finally {
      if (!saved) await MarkChangeLog.deleteOne({ _id: entry._id });
    }
    if (saved) return saved;
  }
  return null;
};

// Call before deleting the marks that match `filter`
const logMarkDeletions = async (filter, user) => {
  const records = await TermExamMarks.find(filter).select('student course section marks').lean();
  await MarkChangeLog.insertMany(records.map(record => ({
    student: record.student,
    course: record.course,
    section: record.section,
    ...author(user),
    action: 'delete',
    changes: diffMarks(record.marks, {})
  })));
};

module.exports = { diffMarks, saveMarksWithLog, logMarkDeletions };
