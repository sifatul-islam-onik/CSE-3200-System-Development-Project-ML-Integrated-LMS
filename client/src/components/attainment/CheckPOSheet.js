import React from 'react';
import * as XLSX from 'xlsx';
import { SheetLoader } from './LoadingSpinner';

import { computeCoursePOValues } from '../../utils/poAttainment';

// Formula: =IF(IF(POCalc!val >= 0.55, 1, 0) = POCalcMax!val, "Ok", "Prob")
const PO_THRESHOLD = 0.55;

const CheckPOSheet = ({ selectedCourse, clos, programOutcomes, poCalcStudents, theoryCoAttainmentData }) => {
  if (!programOutcomes || programOutcomes.length === 0) return <SheetLoader label="Loading Program Outcomes…" />;
  if (!poCalcStudents || poCalcStudents.length === 0) return <SheetLoader label="Loading Students…" />;

  const courseCode = selectedCourse?.courseCode || '';
  const lastDigit = parseInt(courseCode.charAt(courseCode.length - 1));
  const isTheoryCourse = lastDigit % 2 === 1;

  const safeClos = clos || [];
  const poCalcRows   = computeCoursePOValues(theoryCoAttainmentData, safeClos, programOutcomes);
  const poCalcMaxRows = computeCoursePOValues(theoryCoAttainmentData, safeClos, programOutcomes, true);

  // Build lookup maps by rollNumber for fast access
  const poCalcMap   = Object.fromEntries(poCalcRows.map(r => [String(r.rollNumber).trim(), r.poValues]));
  const poCalcMaxMap = Object.fromEntries(poCalcMaxRows.map(r => [String(r.rollNumber).trim(), r.poValues]));

  const getCheck = (rollNumber, poIdx) => {
    const roll = String(rollNumber).trim();
    const calcVal = poCalcMap[roll]?.[poIdx];
    const maxVal = poCalcMaxMap[roll]?.[poIdx];
    if (calcVal == null || maxVal == null) return '--';
    const binary   = calcVal >= PO_THRESHOLD ? 1 : 0;
    return binary === maxVal ? 'Ok' : 'Prob';
  };

  const noData = !theoryCoAttainmentData?.length || !safeClos.length;

  const handleExportToExcel = () => {
    if (!isTheoryCourse || noData) return;
    const wb = XLSX.utils.book_new();
    const poNames = programOutcomes.map((po, idx) => po.poCode || `PO${idx + 1}`);
    const header = ['Roll', ...poNames];
    const dataRows = poCalcStudents.map(student => [
      student.rollNumber,
      ...programOutcomes.map((_, pIdx) => getCheck(student.rollNumber, pIdx)),
    ]);
    const ws = XLSX.utils.aoa_to_sheet([header, ...dataRows]);
    XLSX.utils.book_append_sheet(wb, ws, 'Check PO');
    XLSX.writeFile(wb, `CheckPO_${courseCode}.xlsx`);
  };

  return (
    <section className="check-po-section">
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '10px' }}>
        <button
          onClick={handleExportToExcel}
          style={{ backgroundColor: '#27ae60', color: '#fff', border: 'none', borderRadius: '6px', padding: '8px 18px', cursor: 'pointer', fontWeight: '600', fontSize: '14px' }}
        >
          Export to Excel
        </button>
      </div>
      <h3>Check PO</h3>
      {!isTheoryCourse && (
        <p style={{ padding: '20px', color: '#7f8c8d' }}>
          Check PO is computed from Theory only data. Select the theory course or navigate to it.
        </p>
      )}
      {isTheoryCourse && noData && (
        <p style={{ padding: '20px', color: '#7f8c8d' }}>No attainment data available.</p>
      )}
      {isTheoryCourse && !noData && (
        <div style={{ marginTop: '20px' }}>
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
                  {programOutcomes.map((_, pIdx) => {
                    const result = getCheck(student.rollNumber, pIdx);
                    const resultStyle = {
                      Ok: { color: '#155724', backgroundColor: '#d4edda' },
                      Prob: { color: '#721c24', backgroundColor: '#f8d7da' },
                    }[result];
                    return (
                      <td key={pIdx} style={{
                        textAlign: 'center',
                        fontWeight: 'bold',
                        ...resultStyle,
                      }}>
                        {result}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}
    </section>
  );
};

export default CheckPOSheet;
