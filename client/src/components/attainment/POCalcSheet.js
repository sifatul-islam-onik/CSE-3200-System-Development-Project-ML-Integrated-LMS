import React from 'react';
import * as XLSX from 'xlsx';

import { computeCoursePOValues, computePOValues } from '../../utils/poAttainment';

const POTablePlaceholder = ({ title, programOutcomes, poCalcStudents }) => (
  <div style={{ marginTop: '20px' }}>
    <h4 style={{ marginBottom: '15px', color: '#065f46' }}>{title}</h4>
    <div style={{ overflowX: 'auto' }}>
    <table className="co-po-map-table" style={{ minWidth: 'max-content', borderCollapse: 'separate', borderSpacing: 0, overflow: 'visible' }}>
      <thead>
        <tr>
          <th style={{ backgroundColor: '#047857', color: 'white', position: 'sticky', left: 0, top: 0, zIndex: 12 }}>Roll</th>
          {programOutcomes.map((po, idx) => (
            <th key={idx} style={{ backgroundColor: '#047857', color: 'white', position: 'sticky', top: 0, zIndex: 10 }}>
              {po.poCode || `PO${idx + 1}`}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {poCalcStudents.map((student, sIdx) => (
          <tr key={sIdx}>
            <td style={{ textAlign: 'center', fontWeight: 'bold', backgroundColor: '#e8f4f8', position: 'sticky', left: 0, zIndex: 1 }}>
              {student.rollNumber}
            </td>
            {programOutcomes.map((_, pIdx) => (
              <td key={pIdx} style={{ textAlign: 'center' }}>-</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  </div>
);

// ── Computed table ────────────────────────────────────────────────────────────
const POTableComputed = ({ title, programOutcomes, computedRows }) => {
  if (!computedRows || computedRows.length === 0) {
    return (
      <div className="table-container" style={{ marginTop: '20px' }}>
        <h4 style={{ marginBottom: '15px', color: '#065f46' }}>{title}</h4>
        <p style={{ padding: '20px', color: '#7f8c8d' }}>No attainment data available.</p>
      </div>
    );
  }
  return (
    <div style={{ marginTop: '20px' }}>
      <h4 style={{ marginBottom: '15px', color: '#065f46' }}>{title}</h4>
      <div style={{ overflowX: 'auto' }}>
      <table className="co-po-map-table" style={{ minWidth: 'max-content', borderCollapse: 'separate', borderSpacing: 0, overflow: 'visible' }}>
        <thead>
          <tr>
            <th style={{ backgroundColor: '#047857', color: 'white', position: 'sticky', left: 0, top: 0, zIndex: 12 }}>Roll</th>
            {programOutcomes.map((po, idx) => (
              <th key={idx} style={{ backgroundColor: '#047857', color: 'white', position: 'sticky', top: 0, zIndex: 10 }}>
                {po.poCode || `PO${idx + 1}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {computedRows.map((row, rIdx) => (
            <tr key={rIdx}>
              <td style={{ textAlign: 'center', fontWeight: 'bold', backgroundColor: '#e8f4f8', position: 'sticky', left: 0, zIndex: 1 }}>
                {row.rollNumber}
              </td>
              {row.poValues.map((val, pIdx) => (
                <td key={pIdx} style={{ textAlign: 'center' }}>
                  {val ?? '--'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
};

// ── Main component ────────────────────────────────────────────────────────────
const POCalcSheet = ({ selectedCourse, clos, programOutcomes, poCalcStudents, theoryCoAttainmentData, labCourseClos, labCoAttainmentData, combinedCoAttainmentData, combinedCOPOMatrix }) => {
  const courseCode = selectedCourse?.courseCode || '';
  const lastDigit = parseInt(courseCode.charAt(courseCode.length - 1));
  const isTheoryCourse = lastDigit % 2 === 1;
  const isLabCourse = lastDigit % 2 === 0;

  if (!programOutcomes || programOutcomes.length === 0) return <p>Loading Program Outcomes...</p>;
  if (!poCalcStudents || poCalcStudents.length === 0) return <p>Loading Students...</p>;

  // Theory only: =MMULT(COCalc!$AB5:$AG5, COPOMap!P$13:P$18)
  // COCalc!col = CO Attainment (Theory) %, COPOMap!col = Normalized CO-PO Mapping (theory course)
  const theoryPORows = computeCoursePOValues(theoryCoAttainmentData, clos || [], programOutcomes);

  // Lab Only: =MMULT(LabActivity!$AK32:$AP32, COPOMap!P$23:P$28)
  // LabActivity!col = CO attainment from lab activity, COPOMap!col = Normalized CO-PO Mapping (lab course)
  const labPORows = computeCoursePOValues(labCoAttainmentData, labCourseClos || [], programOutcomes);

  // Theory+Lab: =MMULT(COCalc!$AB5:$AG5, COPOMap!P$13:P$18)/100
  // COCalc!col = CO Attainment (Theory+Lab) %, COPOMap!col = Normalized Combined CO-PO Mapping
  const combinedPORows = computePOValues(combinedCoAttainmentData, programOutcomes, combinedCOPOMatrix);

  const handleExportToExcel = () => {
    const wb = XLSX.utils.book_new();
    const poNames = programOutcomes.map((po, idx) => po.poCode || `PO${idx + 1}`);

    const buildSheet = (computedRows) => {
      const header = ['Roll', ...poNames];
      const dataRows = computedRows.map(row => [row.rollNumber, ...row.poValues.map(value => value ?? '--')]);
      return XLSX.utils.aoa_to_sheet([header, ...dataRows]);
    };

    if (isTheoryCourse && theoryPORows.length > 0)
      XLSX.utils.book_append_sheet(wb, buildSheet(theoryPORows), 'Theory only');
    if (isLabCourse && labPORows.length > 0)
      XLSX.utils.book_append_sheet(wb, buildSheet(labPORows), 'Lab only');
    if (combinedPORows.length > 0)
      XLSX.utils.book_append_sheet(wb, buildSheet(combinedPORows), 'Theory+Lab');

    if (wb.SheetNames.length === 0) return;
    XLSX.writeFile(wb, `POCalc_${courseCode}.xlsx`);
  };

  return (
    <section className="po-calc-section">
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '10px' }}>
        <button
          onClick={handleExportToExcel}
          style={{ backgroundColor: '#27ae60', color: '#fff', border: 'none', borderRadius: '6px', padding: '8px 18px', cursor: 'pointer', fontWeight: '600', fontSize: '14px' }}
        >
          Export to Excel
        </button>
      </div>
      <h3>PO Calculation</h3>
      {isTheoryCourse && (
        <POTableComputed
          title="Theory only"
          programOutcomes={programOutcomes}
          computedRows={theoryPORows}
        />
      )}
      {isLabCourse && (
        <POTableComputed
          title="Lab Only"
          programOutcomes={programOutcomes}
          computedRows={labPORows}
        />
      )}
      <POTableComputed
        title="Theory+Lab"
        programOutcomes={programOutcomes}
        computedRows={combinedPORows}
      />
    </section>
  );
};

export default POCalcSheet;
