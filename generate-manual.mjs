import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  HeadingLevel, AlignmentType, WidthType, BorderStyle, ShadingType,
  PageNumber, NumberFormat, Header, Footer, PageBreak, TableOfContents,
  ImageRun, convertInchesToTwip, convertMillimetersToTwip,
} from 'docx';
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ─── Colour palette ──────────────────────────────────────────────────────────
const C = {
  navy:   '58783F',
  blue:   'AB5949',
  white:  'FFFFFF',
  gray50: 'F8FAFC',
  gray200:'E5E7EB',
  gray400:'9CA3AF',
  gray700:'374151',
  green:  '166534',
  greenBg:'DCFCE7',
  yellow: '854D0E',
  yellowBg:'FEF9C3',
  red:    '991B1B',
  redBg:  'FEE2E2',
  indigoBg:'E0E7FF',
  indigo: '3730A3',
  blueBg: 'DBEAFE',
  blueText:'1E40AF',
  purpleBg:'FAF5FF',
  purple: 'A855F7',
};

// ─── Helpers ─────────────────────────────────────────────────────────────────
const mm = convertMillimetersToTwip;
const inch = convertInchesToTwip;

function run(text, opts = {}) {
  return new TextRun({
    text,
    font: 'Century Gothic',
    size: opts.size || 22,           // half-points (22 = 11pt)
    bold: opts.bold || false,
    italics: opts.italic || false,
    color: opts.color || '1a1a2e',
    break: opts.break,
  });
}

function para(children, opts = {}) {
  return new Paragraph({
    children: Array.isArray(children) ? children : [children],
    heading: opts.heading,
    alignment: opts.align || AlignmentType.LEFT,
    spacing: { before: opts.before ?? 60, after: opts.after ?? 60, line: opts.line ?? 280 },
    indent: opts.indent ? { left: mm(opts.indent) } : undefined,
    bullet: opts.bullet ? { level: 0 } : undefined,
    numbering: opts.numbering,
    shading: opts.shading,
    border: opts.border,
  });
}

function h1(text) {
  return para(
    [run(text, { bold: true, size: 28, color: C.white })],
    {
      heading: HeadingLevel.HEADING_1,
      before: 120, after: 80,
      shading: { type: ShadingType.SOLID, color: C.navy, fill: C.navy },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: C.blue } },
    }
  );
}

function h2(text, number) {
  return para(
    [run(`${number}.  ${text}`, { bold: true, size: 26, color: C.navy })],
    {
      heading: HeadingLevel.HEADING_1,
      before: 200, after: 80,
      border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: C.blue } },
    }
  );
}

function h3(text) {
  return para(
    [run(text, { bold: true, size: 23, color: C.navy })],
    { heading: HeadingLevel.HEADING_2, before: 160, after: 60,
      border: { left: { style: BorderStyle.SINGLE, size: 10, color: C.blue } },
      indent: 4 }
  );
}

function h4(text) {
  return para(
    [run(text, { bold: true, size: 22, color: C.gray700 })],
    { heading: HeadingLevel.HEADING_3, before: 120, after: 40 }
  );
}

function body(text, opts = {}) {
  return para([run(text, { size: 22, ...opts })], { before: 40, after: 40 });
}

function bullet(text, bold = '') {
  const kids = [];
  if (bold) { kids.push(run(bold, { bold: true, size: 22 })); }
  kids.push(run(text, { size: 22 }));
  return para(kids, { bullet: true, before: 30, after: 30, indent: 6 });
}

function callout(emoji, label, text, bgColor, borderColor) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    margins: { top: mm(1), bottom: mm(1), left: mm(2), right: mm(2) },
    rows: [new TableRow({ children: [
      new TableCell({
        width: { size: 8, type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.SOLID, color: bgColor, fill: bgColor },
        borders: cellBorder(borderColor, true),
        children: [para([run(emoji, { size: 24 })], { align: AlignmentType.CENTER, before: 60, after: 60 })],
      }),
      new TableCell({
        width: { size: 92, type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.SOLID, color: bgColor, fill: bgColor },
        borders: cellBorder(borderColor, false),
        children: [
          para([run(label, { bold: true, size: 22 }), run('  ' + text, { size: 22 })],
            { before: 60, after: 60 }),
        ],
      }),
    ] })],
  });
}

function spacer(size = 80) {
  return para([run('')], { before: size, after: 0 });
}

function pageBreak() {
  return para([new TextRun({ text: '', break: 1 })]);
}

function cellBorder(color, isLeft) {
  const side = { style: BorderStyle.SINGLE, size: isLeft ? 18 : 2, color };
  const thin  = { style: BorderStyle.SINGLE, size: 2, color: 'E5E7EB' };
  return { top: thin, bottom: thin, left: isLeft ? side : thin, right: thin };
}

function headerRow(cols, widths) {
  return new TableRow({
    tableHeader: true,
    children: cols.map((c, i) => new TableCell({
      width: { size: widths[i], type: WidthType.PERCENTAGE },
      shading: { type: ShadingType.SOLID, color: C.navy, fill: C.navy },
      borders: { top: noBorder(), bottom: noBorder(), left: noBorder(), right: noBorder() },
      children: [para([run(c, { bold: true, size: 20, color: C.white })], { before: 60, after: 60 })],
    })),
  });
}

function dataRow(cells, widths, shade = false) {
  return new TableRow({
    children: cells.map((c, i) => new TableCell({
      width: { size: widths[i], type: WidthType.PERCENTAGE },
      shading: shade ? { type: ShadingType.SOLID, color: C.gray50, fill: C.gray50 } : undefined,
      borders: {
        top: { style: BorderStyle.SINGLE, size: 1, color: C.gray200 },
        bottom: { style: BorderStyle.SINGLE, size: 1, color: C.gray200 },
        left: noBorder(), right: noBorder(),
      },
      children: [para([run(String(c), { size: 20 })], { before: 50, after: 50 })],
    })),
  });
}

function noBorder() { return { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }; }

function table(cols, widths, rows) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      headerRow(cols, widths),
      ...rows.map((r, i) => dataRow(r, widths, i % 2 === 1)),
    ],
  });
}

function step(n, boldLabel, text) {
  return para(
    [
      run(`${n}.  `, { bold: true, size: 22, color: C.navy }),
      run(boldLabel, { bold: true, size: 22 }),
      run(text, { size: 22 }),
    ],
    { before: 50, after: 50, indent: 0 }
  );
}

function figure(filename, caption) {
  const data = readFileSync(join(__dirname, 'public/screenshots', filename));
  const sourceWidth = data.readUInt32BE(16);
  const sourceHeight = data.readUInt32BE(20);
  const width = 570;
  const height = Math.round(width * sourceHeight / sourceWidth);
  return [
    para([new ImageRun({ data, transformation: { width, height }, type: 'png' })],
      { align: AlignmentType.CENTER, before: 100, after: 40 }),
    para([run(caption, { size: 18, italic: true, color: C.gray700 })],
      { align: AlignmentType.CENTER, before: 0, after: 120 }),
  ];
}

// ─── Document sections ───────────────────────────────────────────────────────
const children = [

  // ══ COVER ══════════════════════════════════════════════════════════════════
  para([
    new ImageRun({ data: readFileSync(join(__dirname, 'public/nml.png')), transformation: { width: 105, height: 80 }, type: 'png' }),
    run('        '),
    new ImageRun({ data: readFileSync(join(__dirname, 'public/presentation/itdi.png')), transformation: { width: 70, height: 70 }, type: 'png' }),
  ], { align: AlignmentType.CENTER, before: mm(18), after: 260 }),
  para([run('NMLPhil Online Quotation System', { bold: true, size: 56, color: C.navy })],
    { align: AlignmentType.CENTER, before: 0, after: 200 }),
  para([run('Staff Operations Manual', { size: 32, color: C.blue })],
    { align: AlignmentType.CENTER, before: 0, after: 80 }),
  para([run('A practical guide to quotation processing, administration, reporting, and support', { size: 20, color: C.gray700 })],
    { align: AlignmentType.CENTER, before: 0, after: 120 }),
  para([run('VERSION 2.1  |  SEPTEMBER 2026  |  INTERNAL USE ONLY', { bold: true, size: 18, color: C.navy })],
    { align: AlignmentType.CENTER, before: 0, after: 400 }),
  para([run('National Metrology Laboratory (NML)', { bold: true, size: 22, color: C.navy })],
    { align: AlignmentType.CENTER, before: 0, after: 40 }),
  para([run('Industrial Technology Development Institute (ITDI)', { size: 22, color: C.gray700 })],
    { align: AlignmentType.CENTER, before: 0, after: 40 }),
  para([run('Department of Science and Technology (DOST)', { size: 22, color: C.gray700 })],
    { align: AlignmentType.CENTER, before: 0, after: 40 }),
  para([run('DOST Compound, General Santos Avenue, Bicutan, Taguig City', { size: 22, color: C.gray700 })],
    { align: AlignmentType.CENTER, before: 0, after: 40 }),
  para([run('metrology@itdi.dost.gov.ph  |  (02) 8683-7750 to 69 local 2272', { size: 22, color: C.gray700 })],
    { align: AlignmentType.CENTER, before: 0, after: 0 }),
  pageBreak(),

  // ══ FOREWORD AND DOCUMENT RESPONSIBILITY ══════════════════════════════════
  h1('Foreword'),
  body('The National Metrology Laboratory of the Philippines uses the NMLPhil Online Quotation System to receive, evaluate, price, issue, and retain customer requests for calibration-service quotations. This manual provides a common operating reference so authorised personnel can perform those activities consistently, securely, and with an auditable record.'),
  body('The procedures describe the roles and controls available in the current release of the system. Staff should apply them together with approved NML policies, the current schedule of fees and charges, and instructions issued by the responsible laboratory section. Where an on-screen function or approved policy has changed, the current authorised instruction takes precedence and this manual should be reviewed.'),
  body('Careful use of the system supports accurate quotations, timely customer communication, protection of account credentials, and traceability of staff actions.'),
  spacer(100),
  h3('Document Responsibility'),
  table(
    ['Document role', 'Responsibility'],
    [34, 66],
    [
      ['Document owner', 'National Metrology Laboratory, Industrial Technology Development Institute, DOST'],
      ['Document custodian', 'Designated NMLPhil system administrator'],
      ['Intended users', 'Authorised NML staff, Archivers, and Administrators'],
      ['Approval', 'Authorised NML approving official'],
      ['Classification', 'Internal use only'],
      ['Review trigger', 'Material workflow, role, security, fee, interface, or policy change'],
    ]
  ),
  callout('ℹ️', 'Document control:', 'Names, signatures, approval dates, and the next review date should be entered by the document owner when this manual is formally issued.', C.blueBg, C.blueText),
  pageBreak(),

  // ══ TABLE OF CONTENTS ══════════════════════════════════════════════════════
  h1('Table of Contents'),
  spacer(80),
  ...([
    ['1.', 'System Overview'],
    ['2.', 'Staff Roles & Permissions'],
    ['3.', 'Accessing the Staff Portal'],
    ['4.', 'Staff Portal Navigation'],
    ['5.', 'Quote Lifecycle & Status Workflow'],
    ['6.', 'Active Quotes & Dashboard Overview'],
    ['7.', 'Quote Details Page'],
    ['8.', 'Manage Staff'],
    ['9.', 'Manage Laboratories'],
    ['10.', 'Manage Services'],
    ['11.', 'Reports'],
    ['12.', 'Backup & Export'],
    ['13.', 'User Feedback'],
    ['14.', 'Activity Log'],
    ['15.', 'Profile & Password Management'],
    ['16.', 'Troubleshooting'],
    ['', 'References'],
    ['', 'Acknowledgements'],
    ['Annex A.', 'Quick Reference Card'],
  ].map(([n, t]) => para(
    [run(n + '  ', { bold: true, size: 22, color: C.navy }), run(t, { size: 22 })],
    { before: 40, after: 40,
      border: { bottom: { style: BorderStyle.DOTTED, size: 2, color: C.gray200 } } }
  ))),
  pageBreak(),

  // ══ LISTS, SCOPE, ABBREVIATIONS, AND TERMINOLOGY ═══════════════════════════
  h1('List of Tables'),
  ...([
    'Table 1. Staff roles and permissions',
    'Table 2. Quote status workflow',
    'Table 3. Staff portal navigation and role access',
    'Table 4. Dashboard indicators',
    'Table 5. Pricing controls',
    'Table 6. Item readiness states',
    'Table 7. Staff alert banners',
    'Table 8. Key operating rules',
    'Table 9. Sidebar route reference',
    'Table 10. Contact and support reference',
  ].map((text) => body(text))),
  spacer(100),
  h1('List of Figures'),
  ...([
    'Figure 3.1. Staff Portal access page',
    'Figure 4.1. Staff Portal navigation',
    'Figure 6.1. Active Quotes table',
    'Figure 7.1. Quote Details page overview',
    'Figure 7.1a. Customer Information section',
    'Figure 7.2. Staff assignment controls',
    'Figure 7.3. Service pricing controls',
    'Figure 7.4. Item readiness states',
    'Figure 7.5. Quote status update panel',
    'Figure 7.6. Customer messaging section',
    'Figure 7.8. Completion email and PDF controls',
  ].map((text) => body(text))),
  pageBreak(),

  h1('Scope'),
  body('This manual covers staff use and administration of the NMLPhil Online Quotation System, including access, roles, quote processing, equipment-item assignment, service pricing, status control, customer communication, archiving, reports, backups, feedback, audit logs, and profile management.'),
  body('It applies to authorised NML personnel who use the staff portal. It does not replace technical calibration procedures, quality-system procedures, cybersecurity policies, records-retention requirements, or the approved schedule of fees and charges.'),
  spacer(100),
  h1('Abbreviations'),
  table(
    ['Abbreviation', 'Meaning'],
    [28, 72],
    [
      ['CSV', 'Comma-separated values'],
      ['DOST', 'Department of Science and Technology'],
      ['ITDI', 'Industrial Technology Development Institute'],
      ['NML', 'National Metrology Laboratory of the Philippines'],
      ['PDF', 'Portable Document Format'],
      ['RRU', 'Requests Receiving Unit'],
      ['URL', 'Uniform Resource Locator'],
    ]
  ),
  spacer(100),
  h1('Terminologies'),
  table(
    ['Term', 'Definition'],
    [30, 70],
    [
      ['Active quote', 'A quotation request that has not been archived and remains available for operational action.'],
      ['Analyst', 'A staff member assigned to review, price, or otherwise act on an equipment item.'],
      ['Archived quote', 'A completed or canceled quote moved out of the active work queue without deleting its record.'],
      ['Equipment item', 'A customer-submitted instrument or artefact for which one or more calibration services are requested.'],
      ['Laboratory section', 'The NML organisational unit responsible for a calibration service.'],
      ['Quote Ready', 'The system status reached when all required equipment items or laboratory sections are marked Ready.'],
      ['Ready', 'Confirmation that the responsible staff member has completed the required pricing review for an item or lab section.'],
      ['Role', 'A permission grouping, such as Staff, Archiver, or Administrator, that controls available actions.'],
    ]
  ),
  pageBreak(),

  // ══ 1. OVERVIEW ════════════════════════════════════════════════════════════
  h2('System Overview', 1),
  body('The NMLPhil Online Quotation System is a web-based platform that allows customers of the National Metrology Laboratory (NML) to request calibration service quotations online, and allows NML staff to manage, price, and deliver those quotations — all without paper forms or manual email threads.'),
  body('The system is accessible at any time from any modern browser. No installation is required. Data is stored securely in a cloud database with row-level access controls.'),
  h3('What the System Covers'),
  bullet('Customer self-service quote requests (equipment, services, contact details)'),
  bullet('Staff workflow: assign, price, mark ready, update status, send email'),
  bullet('Automated new-quote notification to the NML metrology inbox (metrology@itdi.dost.gov.ph)'),
  bullet('Automated completion email with PDF quotation attached (customer name printed in capitals)'),
  bullet('Internal messaging between staff and customers per quote, with manual reminder tools'),
  bullet('Per-item chat with image attachments; unread indicators on dashboards'),
  bullet('Reports, backups, feedback, and audit trail'),

  // ══ 2. ROLES ═══════════════════════════════════════════════════════════════
  h2('Staff Roles & Permissions', 2),
  body('Every staff account belongs to one or more roles. Roles are assigned by an Administrator and stored in the system configuration.'),

  spacer(40),
  table(
    ['Role', 'Who Has It', 'Key Permissions'],
    [20, 20, 60],
    [
      ['Regular Staff', 'All Staff', 'View/search quotes, assign staff, price services, mark items ready, add/delete services, message customers, update status (except Completed & Canceled)'],
      ['Archiver', 'Assigned by Admin', 'All Regular Staff permissions + set Completed/Canceled status, archive/unarchive quotes, generate PDF backups'],
      ['Administrator', 'Assigned by Admin', 'All Archiver permissions + add/remove staff accounts, assign roles, manage laboratories, delete equipment items'],
      ['Dual Account', 'Staff email used as customer', 'On login, choose "Staff Portal" for full staff access or "Customer" for customer dashboard. Can switch via top-right menu.'],
    ]
  ),
  spacer(80),
  callout('⚠️', 'Important:', 'You cannot remove your own account. If your account needs to be removed, ask another Administrator. The system will always prevent deletion of the last remaining Administrator.', C.yellowBg, C.yellow),
  pageBreak(),

  // ══ 3. ACCESS ══════════════════════════════════════════════════════════════
  h2('Accessing the Staff Portal', 3),
  h3('3.1  First-Time Login'),
  ...figure('sc_0.png', 'Figure 3.1. Staff Portal access page. Select Sign in with Email to open the secure authentication form.'),
  step(1, 'Open the system URL ', 'in your browser (Chrome or Edge recommended).'),
  step(2, 'Click the Staff Portal button ', 'on the home page, or navigate directly to #/admin-login.'),
  step(3, 'Enter your assigned staff email address ', 'and the temporary password provided by your Administrator.'),
  step(4, 'Change your password immediately ', '— the system detects the temporary flag and prompts you.'),
  step(5, 'After setting your password, ', 'you are redirected to the Staff Dashboard automatically.'),
  spacer(60),
  h3('3.2  Changing Your Temporary Password'),
  body('Go to Profile (top-right avatar menu) → Change Password. Enter your current password, then your new password twice. Passwords must be at least 6 characters.'),
  spacer(40),
  callout('💡', 'Tip:', 'Use a strong password of at least 12 characters combining letters, numbers, and symbols. Never share your credentials — each person must have their own account.', C.purpleBg, C.purple),
  spacer(60),
  h3('3.3  Session & Inactivity Timeout'),
  body('The system monitors mouse movement and key presses. If your browser tab is idle for an extended period, you will be automatically signed out to protect sensitive data. Simply log in again to resume. Activity in a hidden/minimised tab does not count toward the timer.'),

  // ══ 4. NAVIGATION ══════════════════════════════════════════════════════════
  h2('Staff Portal Navigation', 4),
  ...figure('sc_1.png', 'Figure 4.1. Staff Portal after login. The sidebar contains the navigation links available to the signed-in role.'),
  body('Once logged in, the left sidebar provides access to all staff sections. The current section is highlighted in blue.'),
  spacer(40),
  table(
    ['Sidebar Item', 'URL', 'Description', 'Who Can Access'],
    [22, 24, 34, 20],
    [
      ['Dashboard', '#/admin-dashboard', 'Insights overview: stat cards, status distribution, lab workload, recent quotes', 'All Staff'],
      ['Active Quotes', '#/admin', 'Live dashboard of all non-archived quotes', 'All Staff'],
      ['Archived Quotes', '#/admin-archived', 'Quotes that have been archived', 'All Staff'],
      ['Reports', '#/reports', 'Charts, stats, and CSV export', 'All Staff'],
      ['Not Offered Items', '#/admin-not-offered', 'Items marked as "Not Offered" across all quotes', 'All Staff'],
      ['Backup', '#/admin-backup', 'PDF backup of quotes by date range', 'Archiver / Admin'],
      ['User Feedback', '#/admin-feedback', 'Feedback submitted through the app', 'All Staff'],
      ['Activity Log', '#/admin-activity-log', 'Staff login history & quote edit log', 'All Staff'],
      ['Manage Staff', '#/manage-staff', 'Add/remove staff, assign roles', 'Admin only'],
      ['Manage Laboratories', '#/manage-labs', 'Add/rename/remove laboratory sections', 'Admin only'],
      ['Manage Services', '#/manage-services', 'View calibration service catalogue', 'Admin only'],
    ]
  ),
  spacer(80),
  callout('ℹ️', 'Note:', 'The Manage section (Staff, Laboratories, Services) is only visible in the sidebar when you are logged in as an Administrator. Regular staff and Archivers will not see these options.', C.blueBg, C.blueText),
  pageBreak(),

  // ══ 5. LIFECYCLE ═══════════════════════════════════════════════════════════
  h2('Quote Lifecycle & Status Workflow', 5),
  body('Every quote moves through a defined set of statuses. Understanding the flow is essential to using the system correctly.'),
  spacer(40),
  para([
    run('New Request', { bold: true, size: 22, color: C.blueText }),
    run('  →  Pending Customer Info  →  Pending Pricing  →  Quote Ready  →  Completed', { size: 22, color: C.gray700 }),
  ], { before: 60, after: 60 }),
  para([run('Any stage can also be set to Canceled by an Archiver or Admin.', { size: 20, italic: true, color: C.gray400 })],
    { before: 0, after: 80 }),
  table(
    ['Status', 'Meaning', 'Who Sets It', 'Notes'],
    [18, 30, 27, 25],
    [
      ['New Request', 'Customer submitted the form. Awaiting staff review.', 'System (automatic)', 'Default on creation.'],
      ['Pending Customer Info', 'Staff need more details from customer before pricing.', 'Any Staff', 'Use when information is incomplete.'],
      ['Pending Pricing', 'Pricing is being calculated. Customer info is complete.', 'Any Staff', 'Common intermediate state.'],
      ['Quote Ready', 'All items marked Ready.', 'System (auto) or Any Staff', 'Triggered automatically when last item is marked Ready.'],
      ['Completed', 'Quote finalised. Email with PDF can now be sent.', 'Archiver / Admin only', 'All items must be Ready. Pricing visible to customer.'],
      ['Canceled', 'Quote will not proceed. A reason is required.', 'Archiver / Admin only', 'Cancellation reason is logged and displayed.'],
    ]
  ),
  spacer(80),
  callout('⚠️', 'Overdue Alert:', 'If a quote remains in a pending status for more than 2 days, a red warning triangle appears next to the date on the dashboard. These quotes are sorted to the top of the list.', C.yellowBg, C.yellow),
  spacer(60),
  callout('✅', 'Pricing Visibility:', 'Customers can only see item pricing once the quote reaches Completed status. Before that, they see "Pricing available upon completion."', C.greenBg, C.green),

  // ══ 6. DASHBOARD ═══════════════════════════════════════════════════════════
  h2('Active Quotes & Dashboard Overview', 6),
  h3('6.0  Dashboard (Insights Overview)'),
  body('Access via sidebar → Dashboard (#/admin-dashboard). Provides a high-level picture of the current state of all quotes without browsing individual records.'),
  spacer(40),
  table(
    ['Card / Section', 'What It Shows'],
    [30, 70],
    [
      ['Total Quotes', 'Combined count of all active and archived quotes.'],
      ['In Progress', 'Quotes currently in New Request, Pending Customer Info, or Pending Pricing.'],
      ['Overdue', 'Quotes that have been in a pending status for more than 2 days.'],
      ['Completed', 'Quotes that have reached the Completed status.'],
      ['Canceled', 'Quotes that have been marked Canceled.'],
      ['Status Breakdown', 'Proportional stacked bar showing all statuses at a glance.'],
      ['Items by Laboratory', 'Horizontal bar chart ranking labs by total item count.'],
      ['Recently Updated', 'Last 6 quotes that received any update, sorted newest first.'],
    ]
  ),
  spacer(40),
  callout('ℹ️', 'Note:', 'The Dashboard counts all quotes (including archived) to give a complete historical picture. Active Quotes (sidebar → Active Quotes) shows only non-archived quotes for day-to-day work.', C.blueBg, C.blueText),
  spacer(60),
  h3('6.1  Viewing & Searching Quotes'),
  ...figure('sc_2.png', 'Figure 6.1. Active Quotes table showing assignment, unread item-chat, and overdue indicators.'),
  body('The Active Quotes dashboard loads all non-archived quotes when you first visit. The table shows:'),
  spacer(40),
  table(
    ['Column', 'What It Shows'],
    [25, 75],
    [
      ['Quote ID', 'Unique identifier. Click the eye icon to open full details.'],
      ['Customer Name', 'Full name of the person who submitted the request.'],
      ['Company', 'Organisation or agency. Hover truncated names to see full text.'],
      ['Analyst(s)', 'Staff assigned to any item in the quote.'],
      ['Progress', 'Circular ring showing % of items marked Ready.'],
      ['Status', 'Colour-coded badge reflecting the current workflow stage.'],
      ['Date', 'Date submitted. Red triangle = overdue (>2 days pending).'],
      ['Actions', 'View button; archive/unarchive button (Archiver/Admin only).'],
    ]
  ),
  spacer(80),
  h3('6.2  Filters & Search'),
  bullet('Search bar — ', 'type any part of the Quote ID, customer name, or company name for instant filtering.'),
  bullet('Laboratory filter — ', 'show only quotes with items assigned to a specific laboratory section.'),
  bullet('Date filter — ', 'filter quotes by their submission date.'),
  bullet('Assigned to Me — ', 'checkbox to show only quotes where at least one item is assigned to your account.'),
  bullet('Items per page — ', 'choose 10, 25, or 50 rows per page.'),
  bullet('Pagination — ', 'Previous / Next buttons with a counter showing "X–Y of Z".'),
  spacer(80),
  h3('6.3  Dashboard Indicators'),
  table(
    ['Indicator', 'Meaning'],
    [35, 65],
    [
      ['🔴 Animated red dot next to Quote ID', 'You have an unfinished item assigned to you in this quote.'],
      ['🔴 Pulse dot next to Quote ID', 'New unread message from the customer in the main chat.'],
      ['"Item" orange pill next to Quote ID', 'Unread message from the customer in an item-level chat. Disappears when you open the quote.'],
      ['⚠️ Red triangle next to date', 'Quote has been pending for more than 2 days. Needs attention.'],
      ['Progress ring — grey (0%)', 'No items have been marked Ready yet.'],
      ['Progress ring — blue (1–99%)', 'Some items are Ready. X/Y shows count out of total.'],
      ['Progress ring — green (100%)', 'All items are Ready. The quote can now be Completed.'],
    ]
  ),
  spacer(80),
  h3('6.4  Archived Quotes'),
  body('The Archived Quotes section shows quotes moved to the archive by an Archiver or Admin. You can search and view them as normal, but their data cannot be edited. Archivers and Admins can Unarchive a quote if needed.'),
  callout('⚠️', 'Note:', 'Only quotes with status Completed or Canceled can be archived. Active quotes cannot be archived until they reach a terminal status.', C.yellowBg, C.yellow),
  pageBreak(),

  // ══ 7. QUOTE DETAILS ═══════════════════════════════════════════════════════
  h2('Quote Details Page', 7),
  ...figure('sc_3.png', 'Figure 7.1. Quote Details page overview with customer information, equipment items, laboratory badges, and staff alerts.'),
  body('Click the View (eye) button on any dashboard row to open the Quote Details page. This is where all staff work on a quote happens.'),
  spacer(40),
  body('The page is divided into these sections (top to bottom):'),
  bullet('Header — Quote ID, submission date, current status badge, and Back button.'),
  bullet('Staff Alert Banners — context-sensitive banners (All items ready, Completion email not sent, Notify Analysts, Send Reminder). See §7.11 for the full list.'),
  bullet('Customer Information — Name, position, company, address, email. Staff can edit these details directly (see §7.1a).'),
  bullet('Update Status — Status dropdown + Save button (staff only).'),
  bullet('Equipment Items — All items with progress bar, ready breakdown, and per-item controls. Each item header shows one coloured badge per responsible laboratory section. Item cards also display Cal. Points / Denomination and Remarks if provided by the customer.'),
  bullet('Messages — Full conversation thread between staff and customer.'),
  bullet('Activity Log — Immutable audit trail of all changes made to the quote.'),
  bullet('Action Buttons — "Email Completed Quote" and "Download PDF" (active only when Completed).'),
  spacer(60),
  callout('ℹ️', 'Real-time updates:', 'The Quote Details page updates in real time. If another staff member makes a change while you have the page open, your view will refresh automatically without needing to reload.', C.blueBg, C.blueText),

  h3('7.1a  Editing Customer Information'),
  ...figure('sc_4.png', 'Figure 7.1a. Customer Information section and quote status controls.'),
  body('If a customer\'s details need to be corrected before sending the final quotation — for example, a misspelled name, wrong email address, or updated company — staff can edit the information directly from the Quote Details page.'),
  spacer(40),
  step(1, 'Open the quote and locate the Customer Information card near the top of the page.'),
  step(2, 'Click the Edit button (pencil icon) at the top-right corner of the card. The card switches to an editable form with fields for Salutation, Name, Position, Company, Address, and Email.'),
  step(3, 'Make your corrections, then click Save Changes. The page refreshes automatically and an entry is added to the Activity Log recording that staff updated the customer details.'),
  step(4, 'To discard changes, click Cancel — the card returns to the read-only view without saving.'),
  spacer(40),
  callout('⚠️', 'Important:', 'The Email field is what the system uses to send all notifications to the client. If it is incorrect, the customer will not receive the completion email or any chat reminders. Always verify the email before clicking "Email Completed Quote".', C.yellowBg, C.yellow),
  callout('ℹ️', 'Note:', 'The Edit button is only visible to staff and is hidden once the quote is Completed or Canceled. Locked quotes cannot have customer details changed.', C.blueBg, C.blueText),
  spacer(60),

  h3('7.1b  Staff Remarks (Visible to Customer & PDF)'),
  body('Staff can add a customer-facing Remark to an equipment item. The remark is visible on the customer quote-details page and is printed in the Remarks column of the official PDF quotation. Use it for scope limitations, submission instructions, pricing assumptions, or other information the customer needs for that item.'),
  step(1, 'Open the item and locate Staff Controls. ', ''),
  step(2, 'Enter the text in “Remarks (visible to customer & on PDF)”. ', 'The field has an amber border to distinguish it from internal Staff Notes.'),
  step(3, 'Click or tab away from the field. ', 'The value saves automatically and appears in a blue Remarks callout.'),
  callout('⚠️', 'Customer-facing content:', 'Do not place internal pricing decisions, staff-to-staff notes, credentials, or cost justifications in Remarks. Use Staff Notes for internal information.', C.yellowBg, C.yellow),
  spacer(60),

  h3('7.1c  Temporarily Suspending a Service'),
  body('Use temporary suspension when processing for an equipment item must be placed on hold because of missing samples, pending documents, scheduling constraints, or another temporary issue. The item stays in the quote and its fees remain in the total.'),
  step(1, 'Open the item and select Temporarily Suspend. ', ''),
  step(2, 'Confirm that the control changes to “Resume Service”. ', 'An amber suspension banner becomes visible to staff and the customer.'),
  step(3, 'Add a customer-facing Remark when the reason should be explained. ', ''),
  step(4, 'Select Resume Service when the hold is resolved. ', 'The banner is removed.'),
  callout('ℹ️', 'Pricing is unchanged:', 'Suspension is a communication state, not a pricing exclusion. Use Not Offered when a service must be excluded from the quotation total.', C.blueBg, C.blueText),
  spacer(60),

  h3('7.1  Assigning Staff to Items'),
  ...figure('sc_5.png', 'Figure 7.2. Staff assignment controls and analyst notification action.'),
  body('Each equipment item can be assigned to one or more staff members. Assignment tracks which analyst is responsible for which piece of equipment.'),
  step(1, 'Open the Quote Details page ', 'and locate the equipment item.'),
  step(2, 'Click the Assign Staff dropdown ', 'under the item.'),
  step(3, 'Select the staff member\'s name. ', 'The assignment is saved immediately and the analyst appears as a blue chip below the dropdown.'),
  step(4, 'The analyst\'s name appears in the dashboard "Analyst" column. ', 'An indigo "Notify Analysts" banner appears at the top of the quote.'),
  spacer(40),
  h4('Removing an Assignment'),
  body('Each assigned analyst appears as a blue pill chip below the dropdown. Click the × on any chip to immediately remove that person from the item. The removal is saved and recorded in the Activity Log.'),
  callout('⚠️', 'Note:', 'Removing an assignment does not notify the analyst by email. If the analyst has already started work on the item, inform them directly before removing.', C.yellowBg, C.yellow),
  spacer(40),
  h4('Notifying All Assigned Analysts'),
  body('Assigning a staff member to an item does not automatically send them an email. To notify analysts, use the Notify Analysts button in the indigo banner at the top of the quote page. This sends one grouped email per analyst listing only their assigned items — so an analyst on 3 items receives one email summarising all three, not three separate emails. Use this button once you have finished assigning all items, not after every individual assignment.'),
  spacer(60),
  callout('💡', 'Tip:', 'If an item is assigned to you and not yet marked Ready, the dashboard shows a pulsing red dot next to the Quote ID and your quote will be promoted toward the top of the list.', C.purpleBg, C.purple),

  h3('7.2  Pricing Services'),
  ...figure('sc_6.png', 'Figure 7.3. Service pricing controls for quantity, unit fee, laboratory section, and readiness.'),
  body('Services are the individual calibration tasks within an equipment item. Staff are responsible for confirming or overriding the listed fee and quantity.'),
  spacer(40),
  table(
    ['Control', 'Action'],
    [25, 75],
    [
      ['Quantity field', 'Number of units to be calibrated. Change and press Tab/Enter — saves automatically.'],
      ['Price field', 'Unit fee in Philippine Peso. Override the default catalogue price if needed.'],
      ['Edit button', 'Opens a modal to edit the service name, range, method, and fee in one place.'],
      ['Delete button', 'Removes this service line from the item permanently (confirmation required).'],
      ['Not Offered checkbox', 'Marks the service as not provided. Line is struck through; price excluded from total.'],
      ['+ Add Service button', 'Adds a new service line from the calibration catalogue or as a custom entry. The laboratory section of the selected Calibration Type is stored with the service automatically.'],
      ['Lab Section Divider', 'When an item has services from more than one lab, services are automatically grouped under a coloured header bar labelled with the laboratory name. See §7.10.'],
    ]
  ),
  spacer(80),
  callout('⚠️', 'Note:', 'Pricing controls are disabled once an item is marked Ready. To revise pricing, first unmark the item as Not Ready, make changes, then mark Ready again.', C.yellowBg, C.yellow),

  h3('7.2a  Nominal Value for Mass Standards'),
  body('Mass Standards services for Free Nominal Test Weights and Test Weight require a Nominal Value for each selected service line, such as 1 kg, 500 g, or 200 mg. The value identifies the weight denomination, appears on the item card, and is printed beside the service name in the PDF quotation.'),
  step(1, 'Select Mass Standards as the Calibration Type. ', ''),
  step(2, 'Select Free Nominal Test Weights or Test Weight as the Sample Type. ', ''),
  step(3, 'Enter the Nominal Value for every selected row before adding the services. ', ''),
  step(4, 'Review or edit the nominal value from the service row or Edit dialog. ', ''),
  callout('🚨', 'Required field:', 'The system blocks submission when an applicable service row has no Nominal Value. Complete the highlighted field before continuing.', C.redBg, C.red),

  h3('7.3  On-Site Fees'),
  body('If a service will be performed at the customer\'s location, an additional mobilisation fee applies.'),
  step(1, 'Check the On-site checkbox ', 'next to the service line.'),
  step(2, 'A modal appears ', 'asking for the number of days and whether the location is within or beyond 50 km from Bicutan.'),
  step(3, 'The system calculates the on-site fee ', 'based on the ITDI rate schedule. Confirm and save.'),
  step(4, 'An "On-site Fee" line ', 'is added below the service. Both fees are included in the total.'),
  body('To remove an on-site fee, uncheck the On-site checkbox. All on-site data is cleared immediately.'),

  h3('7.4  Marking Items Ready'),
  ...figure('sc_7.png', 'Figure 7.4. Equipment-item states before and after the item is marked Ready.'),
  step(1, 'Ensure at least one service ', 'has been added to the item (or the item is marked "Not Offered").'),
  step(2, 'Click Mark Ready. ', 'The item card turns green and shows "Ready".'),
  step(3, 'When the last item ', 'in the quote is marked Ready, the system automatically changes the status to Quote Ready.'),
  body('To unmark an item, click "✓ Mark Not Ready". The item reverts to an editable state.'),
  spacer(40),
  table(
    ['State', 'Visual Cue', 'Description'],
    [25, 25, 50],
    [
      ['Unreviewed', 'White card', 'Newly added item. No services priced yet.'],
      ['In Progress', 'White card with services', 'Services added but item not yet marked Ready.'],
      ['Ready', 'Green card, green badge', 'Analyst confirmed pricing. Counts toward progress ring.'],
      ['Not Offered', 'Counts as Ready', 'Service cannot be provided. Excluded from total.'],
    ]
  ),
  pageBreak(),

  h3('7.5  Updating Quote Status'),
  ...figure('sc_8.png', 'Figure 7.5. Quote status update panel and the all-items-ready prompt.'),
  step(1, 'Use the Update Status panel ', '(just below Customer Information) to select the new status.'),
  step(2, 'Click Save Status. ', ''),
  step(3, 'For Canceled: ', 'a prompt asks for a cancellation reason. This is saved and displayed permanently.'),
  step(4, 'For Completed: ', 'only available if all items are Ready. Only Archiver or Admin can set this.'),
  body('Every status change is recorded in the Activity Log with your name and a timestamp.'),

  h3('7.6  Messaging Customers & Chat Reminder'),
  ...figure('sc_9.png', 'Figure 7.6. Customer messaging section and reminder alert.'),
  body('Use the Messages section at the bottom of the Quote Details page to communicate with the customer about the overall quote.'),
  bullet('Type your message in the text area and click Send.'),
  bullet('Customers receive an email notification when staff send a message.'),
  bullet('Staff receive an email when a customer replies.'),
  bullet('Messages are timestamped and show the sender\'s name.'),
  bullet('Messaging is disabled for Completed and Canceled quotes.'),
  spacer(40),
  h4('Send Reminder (Unseen Chat)'),
  body('If the customer has not replied and the last message in the chat is from staff, an orange banner appears at the top of the quote. Click Send Reminder to send the customer a follow-up email prompting them to check their messages. The banner disappears automatically once the customer replies.'),
  callout('ℹ️', 'Note:', 'The Send Reminder banner appears for both the main message thread and item-level chats. If the last message in any chat is from staff, the banner is shown.', C.blueBg, C.blueText),

  h3('7.7  Item-Level Chat & Item Badge'),
  body('Each equipment item has its own Item Chat panel on the right side — separate from the main message thread.'),
  bullet('Both staff and customers can send messages in the item chat.'),
  bullet('The chat panel has a fixed scrollable height — it does not expand as messages are added. Scroll up to read older messages. The view auto-scrolls to the latest message after you send.'),
  bullet('Images can be attached (click the paperclip icon). Images are uploaded to cloud storage (Cloudinary) automatically.'),
  bullet('Item chats display the sender\'s name and laboratory section.'),
  bullet('No automatic email notification is sent for item chat messages — use the orange Send Reminder banner (§7.6) to alert the customer manually.'),
  bullet('Item chat is disabled when the quote is Completed or Canceled.'),
  spacer(40),
  h4('Item Badge on the Dashboard'),
  body('When a customer sends an item chat message that staff have not yet viewed, an orange "Item" pill appears next to the Quote ID in the Active Quotes table. On the customer dashboard, the same badge appears if staff have sent an unread item chat message. The badge disappears automatically the next time either party opens the quote details page.'),
  spacer(40),
  callout('💡', 'Tip:', 'Use Item Chat to ask the customer for details about a specific piece of equipment (serial number, range, readings) without cluttering the main message thread.', C.purpleBg, C.purple),

  h3('7.8  Sending the Completion Email & PDF'),
  ...figure('sc_10.png', 'Figure 7.8. Completion email and PDF download controls.'),
  step(1, 'Ensure all items are marked Ready ', 'and the status is Completed.'),
  step(2, 'Click the green Email Completed Quote button ', 'at the bottom of the page.'),
  step(3, 'The system generates a PDF ', 'and sends it to the customer\'s registered email via Google Apps Script.'),
  step(4, 'The Activity Log records ', '"Email sent to customer successfully."'),
  spacer(40),
  callout('⚠️', 'Note:', 'The Email Completed Quote button is greyed out until the status is Completed. Click it promptly after completing a quote so the customer is notified.', C.yellowBg, C.yellow),
  spacer(40),
  h4('Downloading the PDF Manually'),
  body('Click Download PDF (available only when Completed) to save a local copy. The PDF includes the NML letterhead, customer address block, equipment table with fees, payment instructions, and a QR code linking back to the quote.'),
  callout('ℹ️', 'PDF Formatting:', 'The customer\'s name is printed in ALL CAPITALS in both the address block and the greeting line of the PDF (e.g. "Dear MR. JUAN DELA CRUZ,"). This is by design for formal correspondence — the on-screen display uses the name as entered.', C.blueBg, C.blueText),

  h3('7.9  Archiving a Quote'),
  bullet('Click Archive Quote (visible to Archiver/Admin on Completed and Canceled quotes).'),
  bullet('Confirm the action. The quote moves from Active to Archived.'),
  bullet('To reverse: go to Archived Quotes, open the quote, and click Unarchive Quote.'),
  spacer(40),
  callout('🚨', 'Important:', 'Archiving is NOT deletion. All data is preserved. There is no delete function in the regular interface.', C.redBg, C.red),

  h3('7.10  Multi-Lab Items & Lab Dividers'),
  body('An equipment item may require calibration from more than one laboratory section — for example, a device that needs both Mass and Temperature calibration. The system tracks this automatically and provides visual cues so each analyst can identify their relevant services at a glance.'),
  spacer(40),
  h4('Lab Badges on the Item Header'),
  bullet('A single-lab item shows one coloured badge (e.g. "Mass & Density").'),
  bullet('A multi-lab item shows all responsible labs side by side (e.g. "Mass & Density" + "Temperature").'),
  bullet('The badge set updates automatically as services are added or deleted.'),
  spacer(40),
  h4('Lab Section Dividers Inside the Service List'),
  body('When two or more laboratory sections are present in a single item\'s services, the service list is split into labelled sections — one coloured header bar per lab, with its services listed beneath it. Services added via the Manual Entry toggle are not automatically assigned a lab and will appear under the item\'s primary laboratory section.'),
  spacer(40),
  h4('How Lab Tracking Works'),
  bullet('When a service is added via + Add Service using the dropdown, the selected Calibration Type is recorded as the laboratory for that service.'),
  bullet('The item header badges are computed from the item\'s primary lab (set on creation) plus the lab of each service added afterwards.'),
  bullet('Deleting all services from a particular lab removes that lab\'s divider and badge automatically.'),
  spacer(40),
  h4('Lab Filter Tabs'),
  body('When a quote has items from multiple labs, filter tabs appear at the top of the Equipment Items panel. A multi-lab item appears under every tab that matches one of its labs — not just the primary one.'),
  spacer(40),
  callout('💡', 'Analyst tip:', 'Use the lab filter tabs to see only items relevant to your section. Multi-lab items appear in your tab too, and the divider inside the service list makes it easy to find exactly which services are yours to price.', C.purpleBg, C.purple),
  spacer(60),

  h3('7.11  Staff Alert Banners Summary'),
  body('The following banners appear at the top of the Quote Details page (staff view only) when their condition is met. They disappear automatically once the condition is resolved.'),
  spacer(40),
  table(
    ['Colour', 'Title', 'Condition', 'Action'],
    [12, 26, 36, 26],
    [
      ['Blue', 'All items are ready!', 'All items marked Ready but status is not yet Completed.', 'Change status to Completed.'],
      ['Yellow', 'Completion email not yet sent', 'Status is Completed but the official email has not been sent.', 'Click "Email Completed Quote".'],
      ['Indigo', 'Notify Analysts', 'One or more items have an analyst assigned.', 'Click "Notify Analysts" to send one grouped email per analyst. No automatic email is sent on assignment — this button is the only way to notify analysts.'],
      ['Orange', 'Send Reminder', 'Last message in the main chat or any item chat is from staff (customer has not replied).', 'Click "Send Reminder" to email the customer.'],
    ]
  ),
  pageBreak(),

  // ══ 8. MANAGE STAFF ════════════════════════════════════════════════════════
  h2('Manage Staff', 8),
  callout('NOTE', 'Administrator access required:', 'The supplied staff account does not have permission to open this page. No administrator-only screenshot is included; the instructions below follow the controls documented in the system.', C.blueBg, C.blueText),
  body('Available to Administrators only. Access via sidebar → Manage → Staff.'),
  h3('Adding a New Staff Member'),
  step(1, 'Enter the email address ', '(must be the same email they will use to sign in).'),
  step(2, 'Select their Laboratory Section ', 'from the dropdown.'),
  step(3, 'Optionally check Archiver or Admin ', 'to grant elevated permissions.'),
  step(4, 'Click Add Staff. ', 'The account is flagged as requiring a password change on first login.'),
  step(5, 'Notify the new staff member ', 'of their temporary password via a secure channel.'),
  h3('Removing a Staff Member'),
  bullet('Find the staff card and click Remove. Confirm the action.'),
  bullet('You cannot remove your own account.'),
  bullet('The last Administrator cannot be removed.'),
  bullet('Removing a staff member revokes portal access but does not delete their auth account.'),
  h3('Staff Card Information'),
  body('Each card shows: email, laboratory section, last login date/time, and role badges (Admin, Archiver, Temp Password). The Temp Password badge means the account has not yet changed their temporary password.'),

  // ══ 9. MANAGE LABS ═════════════════════════════════════════════════════════
  h2('Manage Laboratories', 9),
  body('Available to Administrators only. Access via sidebar → Manage → Laboratories. Laboratories are the organisational units (sections) to which staff are assigned. Examples: Mass & Density, Temperature, Pressure, Electrical, Length, Volume.'),
  h3('Adding a Laboratory'),
  body('Type the laboratory name in the text field and click Add Lab. The lab appears in the list immediately.'),
  h3('Renaming a Laboratory'),
  body('Click Edit next to the lab name and enter the new name. The name is updated in the laboratory list AND in all staff assignments simultaneously.'),
  h3('Removing a Laboratory'),
  body('Click Remove. The system checks whether any staff are currently assigned to that laboratory. If yes, removal is blocked — re-assign those staff first.'),
  h3('Populating from Services'),
  body('If the laboratory list is empty, a link appears: "Populate from Calibration Services." Clicking it reads the top-level categories from the calibration service catalogue and adds them as laboratories automatically.'),

  // ══ 10. MANAGE SERVICES ════════════════════════════════════════════════════
  h2('Manage Services', 10),
  callout('NOTE', 'Administrator access required:', 'The supplied staff account does not have permission to open this page. No administrator-only screenshot is included; the instructions below follow the controls documented in the system.', C.blueBg, C.blueText),
  body('Available to Administrators only. Access via sidebar → Manage → Services. The Services Management page displays the full calibration service catalogue in a read-only grouped view, organised by Calibration Type → Sample Type → Service Name with minimum fee.'),
  body('The catalogue is loaded from the Supabase calibration_services database table. To add, edit, or delete services from the catalogue, direct database access is required via the Supabase Dashboard → Table Editor.'),
  spacer(40),
  callout('ℹ️', 'Note:', 'Staff can still add custom service lines to individual quote items using "+ Add Service" even if a service is not in the catalogue. The catalogue is used for suggestions and pre-filling the fee field.', C.blueBg, C.blueText),
  pageBreak(),

  // ══ 11. REPORTS ════════════════════════════════════════════════════════════
  h2('Reports', 11),
  body('Access via sidebar → Reports. The reports page provides an overview of quotation activity across all time or for a selected period.'),
  h3('Filters'),
  bullet('Month Filter — ', 'select a specific month/year or "All Time". Defaults to the current month.'),
  bullet('Section Filter — ', 'show only quotes that have items assigned to a specific laboratory section.'),
  h3('What the Page Shows'),
  table(
    ['Report Element', 'Description'],
    [35, 65],
    [
      ['Status Summary Cards', 'Count of quotes per status within the selected filter.'],
      ['Monthly Trend Chart', 'Line chart showing number of quotes created per month over all time.'],
      ['Top 10 Items', 'Most frequently requested equipment types ranked by frequency.'],
    ]
  ),
  spacer(80),
  h3('Exporting to CSV'),
  body('Click Export CSV to download a spreadsheet of all quotes. The CSV contains: Quote ID, Status, Customer Name, Company, Item Name, Item Fee, Assigned Staff, Total Price, and Date Created. CSV files open in Microsoft Excel or Google Sheets.'),

  // ══ 12. BACKUP ═════════════════════════════════════════════════════════════
  h2('Backup & Export', 12),
  body('Available to Archiver and Admin roles. Access via sidebar → Backup. Generates a PDF summary report of all quotes within a chosen date range — useful for monthly filing, audits, or management reports.'),
  step(1, 'Set the Start Date and End Date ', 'using the date pickers. Default range is the first of the current month to today.'),
  step(2, 'Click Download PDF Backup. ', ''),
  step(3, 'The system fetches all quotes ', 'in the date range, generates a landscape A4 PDF table, and triggers a browser download.'),
  body('The PDF includes columns: #, Quote ID, Customer, Company, Status, Items Count, Total (PHP), Date. Filename format: NMLPhil_Backup_2026-06-01_to_2026-06-30.pdf'),
  spacer(40),
  callout('💡', 'Tip:', "Run a monthly backup on the last working day of each month and file the PDF in the section's designated folder (network share or local archive) for record-keeping.", C.purpleBg, C.purple),

  // ══ 13. FEEDBACK ═══════════════════════════════════════════════════════════
  h2('User Feedback', 13),
  body('Access via sidebar → User Feedback. This page aggregates all feedback submitted by customers and visitors through the in-app feedback modal.'),
  h3('Filters'),
  body('Filter by From/To dates (default: last 30 days) and by Category (General, Bug/Issue, Feature Suggestion, Design/UI, Performance, Other). Click Filter to apply.'),
  h3('What the Table Shows'),
  table(
    ['Column', 'Description'],
    [25, 75],
    [
      ['Date', 'Submission date and time (Philippine Time).'],
      ['Category', 'Type of feedback selected by the user.'],
      ['Rating', 'Star rating (1–5) if provided.'],
      ['Message', 'Full text of the feedback.'],
      ['Submitted By', 'Name and email (if not anonymous). Anonymous submissions show "Anonymous".'],
    ]
  ),
  spacer(80),
  body('Click Export CSV to download all currently loaded feedback rows as a spreadsheet.'),

  // ══ 14. ACTIVITY LOG ═══════════════════════════════════════════════════════
  h2('Activity Log', 14),
  body('Access via sidebar → Activity Log. A full audit trail of staff activity displayed in a terminal-style interface, drawing from two sources:'),
  table(
    ['Event Type', 'Source', 'What It Records'],
    [20, 35, 45],
    [
      ['Login', 'admin_activity_log table (Supabase)', 'Who logged into the staff portal and when.'],
      ['Quote Change', 'Per-quote logs array (Firestore)', 'Status changes, assignments, items marked ready, services added, notes updated, emails sent.'],
    ]
  ),
  spacer(80),
  h3('Reading the Log'),
  body('Events are displayed in a dark terminal window, sorted newest first. Each line shows the timestamp, staff name in brackets, event description, and the Quote ID (click to open the quote). Up to 500 events are loaded from Supabase at once.'),
  spacer(40),
  body('Events are color-coded by type:'),
  bullet('Green — login events.'),
  bullet('Blue — quote changes (status, services, notes).'),
  bullet('Yellow — warnings or flagged actions.'),
  bullet('White — general events.'),
  spacer(40),
  h3('Pagination'),
  body('Events are shown 50 per page. Use the Previous and Next buttons at the bottom of the terminal to navigate. The current page and total pages are displayed in the center.'),
  spacer(40),
  h3('Filtering'),
  bullet('All Events — shows both logins and quote changes.'),
  bullet('Logins Only — shows only staff portal login events.'),
  bullet('Quote Changes Only — shows only quote-related actions.'),
  spacer(40),
  h3('Exporting the Log'),
  body('Click the Export CSV button to download the currently filtered events as a CSV file. The filename includes the export date (e.g., nml-activity-log-2026-06-30.csv). The export contains: Date/Time, Staff, Event, Quote ID.'),
  spacer(40),
  callout('ℹ️', 'Note:', "Login records are stored in Supabase. Quote change logs are stored inside each quote's data. Both are read-only — they cannot be edited or deleted through the interface.", C.blueBg, C.blueText),
  pageBreak(),

  // ══ 15. PROFILE ════════════════════════════════════════════════════════════
  h2('Profile & Password Management', 15),
  body('Access via the avatar/name at the top-right of any page → Profile Settings (or navigate to #/profile).'),
  h3('What You Can Do'),
  bullet('Change Password — Enter current password → new password → confirm → click Save. Minimum 6 characters.'),
  bullet('View Account Info — See your email address and account creation date.'),
  bullet('Sign Out — Use the Sign Out button in the top navigation or sidebar to end your session securely.'),
  spacer(40),
  callout('🚨', 'Forgot your password?', 'On the login page, click Forgot Password and enter your staff email. An email with a reset link will be sent to you. The link expires after a short period — use it promptly.', C.redBg, C.red),

  // ══ 16. TROUBLESHOOTING ════════════════════════════════════════════════════
  h2('Troubleshooting', 16),

  h3('Login & Access Problems'),

  h4('"Access Denied. You are not registered as a staff member."'),
  callout('🚨', 'Cause:', 'Your email is not in the staff configuration, or you clicked the wrong login path. Fix: Ask your Administrator to confirm your email is registered under Manage → Staff. Ensure you are logging in via the Staff Portal button.', C.redBg, C.red),

  h4('Incorrect password / login fails.'),
  callout('⚠️', 'Fix:', 'Click Forgot Password on the login page to receive a reset link. If you never set a personal password, use the temporary password provided by the Administrator.', C.yellowBg, C.yellow),

  h4('After login, I am redirected to "New Quote Request" instead of the dashboard.'),
  callout('⚠️', 'Cause:', 'A leftover redirect from a previous browser session. Fix: This has been patched — staff are always redirected to #/admin after login. If you see this, clear your browser\'s sessionStorage and log in again.', C.yellowBg, C.yellow),

  h4('Search bar is pre-filled with my email after login.'),
  callout('⚠️', 'Cause:', 'Browser autofill using saved credentials. Fix: This has been patched (autocomplete disabled on the search bar). Clear the field manually if it appears.', C.yellowBg, C.yellow),

  h3('Quote & Workflow Problems'),

  h4('"Completed" status is greyed out in the dropdown.'),
  callout('ℹ️', 'Cause:', 'Either (a) not all items are marked Ready, or (b) your account is not Archiver/Admin. Fix: Check the progress bar — find items not yet Ready and complete them. Refresh the page if the issue persists.', C.blueBg, C.blueText),

  h4('"Email Completed Quote" button is greyed out.'),
  callout('ℹ️', 'Cause:', 'The quote status is not yet Completed. Fix: Change the status to Completed first (requires all items to be Ready and Archiver/Admin role).', C.blueBg, C.blueText),

  h4('Cannot archive a quote — archive button is not visible.'),
  callout('ℹ️', 'Cause:', 'Either your role is not Archiver/Admin, or the quote is not in a terminal status. Fix: Bring the quote to Completed or Canceled status before archiving.', C.blueBg, C.blueText),

  h4('Cannot cancel a quote.'),
  callout('ℹ️', 'Cause:', 'Cancellation is restricted to Archiver and Admin roles. Fix: Ask an Archiver or Admin to cancel the quote and log the reason.', C.blueBg, C.blueText),

  h4('Cannot remove a laboratory.'),
  callout('⚠️', 'Cause:', 'One or more staff are assigned to that laboratory. Fix: Go to Manage → Staff, re-assign those staff to a different laboratory, then remove the empty laboratory.', C.yellowBg, C.yellow),

  h3('Email Problems'),

  h4('"Our email service is temporarily unavailable."'),
  callout('⚠️', 'Cause:', 'The Gmail SMTP via Supabase has hit a temporary rate limit, or SMTP config needs updating. Fix: Wait a few minutes and try again. If it persists, check Supabase Dashboard → Project Settings → Authentication → Email Provider and verify Gmail SMTP settings (host: smtp.gmail.com, port: 587, App Password).', C.yellowBg, C.yellow),

  h4('Customer did not receive the completion email.'),
  callout('ℹ️', 'Fix:', '(1) Check the Activity Log — if "Email sent to customer successfully" is not there, the send failed. (2) Verify the customer\'s email in the quote. (3) Ask the customer to check spam/junk folder. (4) Click "Email Completed Quote" again to resend. (5) If it still fails, manually send the PDF as an email attachment.', C.blueBg, C.blueText),

  h3('Performance & Display Problems'),

  h4('Page seems stuck or data is not refreshing.'),
  callout('💡', 'Fix:', 'Press F5 (or Ctrl+R) to reload the page. The Quote Details page will re-establish the real-time listener automatically. Avoid using the browser\'s back button to return to a quote — use the Back button inside the page.', C.purpleBg, C.purple),

  h4('Images in item chat show a broken icon.'),
  callout('ℹ️', 'Cause:', 'The image was deleted from Cloudinary (cloud storage) after it was uploaded. Cloudinary URLs do not expire on their own — a broken link means the resource no longer exists. Fix: Ask the sender to re-upload the image.', C.blueBg, C.blueText),

  h4('The chatbot assistant does not respond.'),
  callout('ℹ️', 'Fix:', 'If it shows a rate-limit message, wait 30 seconds and try again. If it shows an API error, a key may have expired (the chatbot uses Groq, with Google Gemini as a backup) — contact the system administrator to update GROQ_API_KEY or GEMINI_API_KEY in Vercel.', C.blueBg, C.blueText),
  pageBreak(),

  // ══ REFERENCES, ACKNOWLEDGEMENTS, AND ANNEX ════════════════════════════════
  h1('References'),
  body('1. National Metrology Laboratory, ITDI-DOST. NML Schedule of Fees and Charges, current approved edition.'),
  body('2. NMLPhil Online Quotation System. Production staff interface, role configuration, status workflow, and activity-log records.'),
  body('3. Applicable ITDI and NML policies on information security, records management, customer communication, and quality management.'),
  body('4. National Metrology Laboratory of the Philippines. NML Guidance Document No. B-3, Version 1.0, May 2025. Used as the structural and visual reference for this manual.'),
  spacer(120),
  h1('Acknowledgements'),
  body('This manual reflects the operational workflow implemented for NML staff and the interface guidance developed from system use, administrator review, and user feedback. Formal personal acknowledgements may be added by the document owner when the manual is approved for issue.'),
  callout('ℹ️', 'Approval note:', 'No individual author, reviewer, or approving-official names have been inserted because confirmed names and signatures were not supplied.', C.blueBg, C.blueText),
  pageBreak(),

  h2('Quick Reference Card', 'Annex A'),
  h3('Daily Workflow Summary'),
  step(1, 'Open the Dashboard page ', '— review stat cards and overdue counts for a quick system overview. Then open Active Quotes and address overdue (⚠️) and assigned-to-me (🔴) items first.'),
  step(2, 'Open new requests ', '— change status to "Pending Pricing". Contact customer if more info is needed.'),
  step(3, 'Price each item ', '— add services, set fees and quantities. Mark on-site if required.'),
  step(4, 'Mark items Ready ', 'when pricing is confirmed. The progress ring updates in real time.'),
  step(5, 'When all items are Ready ', '— status auto-changes to "Quote Ready". An Archiver/Admin sets it to Completed.'),
  step(6, 'Send the completion email ', '— click "Email Completed Quote". Customer receives the official quotation PDF.'),
  step(7, 'Archive the quote ', '(Archiver/Admin) to keep the active dashboard clean.'),
  spacer(80),
  h3('Key Rules at a Glance'),
  table(
    ['Rule', 'Detail'],
    [45, 55],
    [
      ['Who can set Completed?', 'Archiver or Admin only. All items must be Ready first.'],
      ['Who can Cancel?', 'Archiver or Admin only. A reason is mandatory.'],
      ['Who can Archive?', 'Archiver or Admin only. Quote must be Completed or Canceled.'],
      ['Who can add/remove staff?', 'Admin only.'],
      ['When does pricing show to customer?', 'Only when status is Completed.'],
      ['Can a customer add items?', 'Yes, if quote is not Completed/Canceled. Cannot remove or edit items already staff-ready.'],
      ['Can a customer edit item details?', '"Edit Details" button appears on each non-ready item. Customers can fix the name, make, model, S/N, and ID number.'],
      ['Multi-lab items?', 'One item can have services from multiple labs. Lab badges appear on the item header; services are divided by a coloured lab section bar. See §7.10.'],
      ['Overdue threshold', 'Pending quotes older than 2 days show ⚠️ and sort to the top.'],
      ['Real-time updates?', 'Yes. Quote Details page updates without refreshing.'],
    ]
  ),
  spacer(80),
  h3('Sidebar Route Reference'),
  table(
    ['Page', 'Hash URL', 'Minimum Role'],
    [35, 35, 30],
    [
      ['Dashboard', '#/admin-dashboard', 'Any Staff'],
      ['Active Dashboard', '#/admin', 'Any Staff'],
      ['Archived Dashboard', '#/admin-archived', 'Any Staff'],
      ['Reports', '#/reports', 'Any Staff'],
      ['Not Offered Items', '#/admin-not-offered', 'Any Staff'],
      ['Backup PDF', '#/admin-backup', 'Archiver / Admin'],
      ['User Feedback', '#/admin-feedback', 'Any Staff'],
      ['Activity Log', '#/admin-activity-log', 'Any Staff'],
      ['Manage Staff', '#/manage-staff', 'Admin'],
      ['Manage Laboratories', '#/manage-labs', 'Admin'],
      ['Manage Services', '#/manage-services', 'Admin'],
      ['Profile Settings', '#/profile', 'Any logged-in user'],
    ]
  ),
  spacer(80),
  h3('Contact & Support'),
  table(
    ['Need', 'Contact'],
    [50, 50],
    [
      ['Password reset / account issues', 'Your NML Administrator'],
      ['Quote workflow questions', 'NML Supervisor / Division Chief'],
      ['System bugs or errors', 'System developer / IT support'],
      ['Customer calibration inquiries', 'RRU — Local 2238 or metrology@itdi.dost.gov.ph'],
      ['ITDI Trunkline', '(02) 8683-7750 to 69'],
    ]
  ),
  spacer(80),
  callout('✅', 'Remember:', 'Every action you take in the system is logged in the Activity Log. Work carefully, communicate through the messaging features, and always verify the customer\'s email address before sending the completion notice.', C.greenBg, C.green),
  spacer(100),
  para(
    [run('This document is for internal NML staff use only. Do not share outside the organisation.  |  NMLPhil Online Quotation System — Staff Operations Manual — Version 2.1, September 2026  |  National Metrology Laboratory, ITDI, DOST', { size: 16, italic: true, color: C.gray400 })],
    { align: AlignmentType.CENTER, before: 80, after: 0 }
  ),
];

// ─── Assemble document ───────────────────────────────────────────────────────
const doc = new Document({
  title: 'NMLPhil Online Quotation System — Staff Operations Manual',
  description: 'Internal staff operations manual for the NMLPhil Online Quotation System',
  creator: 'National Metrology Laboratory, ITDI-DOST',
  features: { updateFields: true },
  styles: {
    default: {
      document: {
        run: { font: 'Century Gothic', size: 22 },
        paragraph: { spacing: { line: 280 } },
      },
    },
  },
  sections: [{
    properties: {
      titlePage: true,
      page: {
        margin: { top: mm(25), bottom: mm(20), left: mm(20), right: mm(20) },
      },
    },
    headers: {
      first: new Header({ children: [new Paragraph('')] }),
      default: new Header({
        children: [
          para(
            [
              run('NMLPhil Online Quotation System  |  Staff Operations Manual', { bold: true, size: 16, color: C.gray700 }),
              run('    |    NML Staff Manual No. SM-QMS-01', { bold: true, size: 16, color: C.navy }),
            ],
            { after: 0, before: 0 }
          ),
          para([run('Version 2.1 – September 2026', { bold: true, size: 16, color: C.navy })], { align: AlignmentType.RIGHT, after: 0, before: 0 }),
        ],
      }),
    },
    footers: {
      first: new Footer({ children: [new Paragraph('')] }),
      default: new Footer({
        children: [
          new Paragraph({
            children: [
              new TextRun({ text: 'INTERNAL USE ONLY   |   Page ', font: 'Century Gothic', bold: true, size: 18, color: C.blue }),
              new TextRun({ children: [PageNumber.CURRENT], font: 'Century Gothic', size: 18, color: C.gray700 }),
              new TextRun({ text: ' of ', font: 'Century Gothic', size: 18, color: C.gray700 }),
              new TextRun({ children: [PageNumber.TOTAL_PAGES], font: 'Century Gothic', size: 18, color: C.gray700 }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 0 },
          }),
        ],
      }),
    },
    children,
  }],
});

const buffer = await Packer.toBuffer(doc);
const outPath = join(__dirname, 'public/NMLPhil_Staff_Manual_v2_enhanced.docx');
writeFileSync(outPath, buffer);
console.log('Done →', outPath);
