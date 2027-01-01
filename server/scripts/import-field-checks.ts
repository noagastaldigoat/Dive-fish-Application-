/**
 * Turn pasted field-check messages into SQL for the field_reports table.
 *
 *   npx tsx scripts/import-field-checks.ts < messages.txt > reports.sql
 *
 * Paste any number of reports (one per "FIELD CHECK" line). Reports that
 * can't be read are listed on stderr and left out. Re-running the SQL adds
 * nothing twice. Reporter names become short codes and are not stored.
 */
import { readFileSync } from 'node:fs';
import { parseFieldCheck, splitReports, toInsertSql, type FieldReportRow } from '../lib/fieldReports.js';

const text = readFileSync(0, 'utf8');
const rows: FieldReportRow[] = [];
for (const t of splitReports(text)) {
  const r = parseFieldCheck(t);
  if (r.ok) rows.push(r.row);
  else console.error(`SKIPPED (${r.error}):\n${r.text.split('\n')[0]}\n`);
}
console.error(`${rows.length} report(s) ready.`);
process.stdout.write(toInsertSql(rows));
