import React, { useState, useEffect } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faClockRotateLeft } from '@fortawesome/free-solid-svg-icons';
import { getMarkHistory } from '../services/termExamMarksService';

const isOcrCorrection = ({ ocrValue, newValue }) =>
  ocrValue != null && ocrValue !== newValue && parseFloat(ocrValue) !== parseFloat(newValue);

const describe = (entry) => {
  if (entry.action === 'delete') return 'Marks deleted';
  if (entry.changes.length === 0) return 'Saved without changes';
  if (!entry.ocrJobId) return 'Saved';
  if (!entry.ocrReadingFound) return 'Saved from an OCR result that had expired, so its readings are not shown';
  const corrected = entry.changes.filter(isOcrCorrection).length;
  return `Saved from an OCR result, ${corrected} cell${corrected === 1 ? '' : 's'} different from the reading`;
};

// Who saved this student's marks, when, and what changed. `savedMarks` is passed so the list reloads after a save.
const MarkHistory = ({ studentId, courseId, section, savedMarks }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [entries, setEntries] = useState(null);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    let isCurrent = true;
    setHasError(false);
    getMarkHistory(studentId, courseId, section)
      .then(response => { if (isCurrent) setEntries(response.data); })
      .catch(error => {
        console.error('Error loading mark history:', error);
        if (isCurrent) setHasError(true);
      });
    return () => { isCurrent = false; };
  }, [isOpen, studentId, courseId, section, savedMarks]);

  return (
    <div className="mark-history">
      <button type="button" className="btn btn-outline" aria-expanded={isOpen} onClick={() => setIsOpen(open => !open)}>
        <FontAwesomeIcon icon={faClockRotateLeft} /> {isOpen ? 'Hide history' : 'History'}
      </button>
      {isOpen && hasError && <p className="mark-history-note">The history could not be loaded.</p>}
      {isOpen && !hasError && !entries && <p className="mark-history-note">Loading history...</p>}
      {isOpen && !hasError && entries && entries.length === 0 && (
        <p className="mark-history-note">No saves recorded for this student yet.</p>
      )}
      {isOpen && !hasError && entries && entries.map(entry => (
        <div key={entry._id} className="mark-history-entry">
          <p className="mark-history-author">
            <strong>{entry.changedByName}</strong> ({entry.changedByEmail}), {new Date(entry.createdAt).toLocaleString()}
          </p>
          <p className="mark-history-note">{describe(entry)}</p>
          {entry.changes.length > 0 && (
            <div className="mark-history-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Cell</th>
                    {entry.ocrReadingFound && <th>OCR read</th>}
                    <th>Before</th>
                    <th>Saved</th>
                  </tr>
                </thead>
                <tbody>
                  {entry.changes.map(change => (
                    <tr key={`${change.question}${change.part}`} className={isOcrCorrection(change) ? 'mark-history-corrected' : undefined}>
                      <td>Q{change.question}{change.part}</td>
                      {entry.ocrReadingFound && <td>{change.ocrValue || 'blank'}</td>}
                      <td>{change.previousValue || 'blank'}</td>
                      <td>{change.newValue || 'blank'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default MarkHistory;
