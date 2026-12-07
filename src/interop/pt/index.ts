/* Packet Tracer interop, Layer A: plain (already decoded) PT XML ↔ Network Atlas board. No .pkt/.pka decoding here.
   File ▸ Import: importPtXml(text) → {board, report}; show report.banner on the board and report.notes in a report card.
   File ▸ Export: exportPtXml(board) → {xml, dropped}; list `dropped` before saving. */
export {importPtXml,importPt,PT_SCALE,type ImportReport} from './import.ts';
export {exportPtXml,type ExportResult} from './export.ts';
export {readPt,writePt,type PtFile,type PtDevice,type PtLink,type PtNote} from './schema.ts';
export {mapPtModel,ptModelFor,type ModelMap,type ModelMatch} from './models.ts';
export {mapPtCable,ptCableFor} from './cables.ts';
