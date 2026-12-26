const mongoose = require('mongoose');

// One entry per save or deletion of a student's term exam marks. Entries are only ever added:
// no route edits or removes them, and they outlive the marks, the course batch and the user accounts.
const markChangeLogSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  course: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: true
  },
  section: {
    type: String,
    default: null
  },
  action: {
    type: String,
    enum: ['save', 'delete'],
    required: true
  },
  changedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // Copied from the account, because an admin can delete it later
  changedByName: String,
  changedByEmail: String,
  // The OCR job that pre-filled the grid, or null when the marks were typed in
  ocrJobId: {
    type: String,
    default: null
  },
  // False when the job had already expired from Redis, so its readings could not be recorded
  ocrReadingFound: {
    type: Boolean,
    default: false
  },
  changes: [{
    _id: false,
    question: { type: String, required: true },
    part: { type: String, required: true },
    // null: no OCR reading is known for this save. '': OCR read the cell as blank.
    ocrValue: { type: String, default: null },
    previousValue: { type: String, default: '' },
    newValue: { type: String, default: '' },
    // The grid highlighted this cell for checking
    flagged: { type: Boolean, default: false }
  }]
}, {
  timestamps: { createdAt: true, updatedAt: false }
});

markChangeLogSchema.index({ course: 1, student: 1, section: 1, createdAt: -1 });

module.exports = mongoose.model('MarkChangeLog', markChangeLogSchema);
