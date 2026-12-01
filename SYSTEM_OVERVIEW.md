# NMLPhil Online Quotation System — System Overview

> National Metrology Laboratory (NML), ITDI, DOST  
> Last updated: July 2026 | v2.1

---

## 1. Purpose

A web-based platform that allows customers of the National Metrology Laboratory (NML) to submit calibration service quotation requests online, and allows NML staff to review, price, and deliver official quotation documents — replacing paper forms and manual email threads.

---

## 2. Technology Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Vanilla JS (ES modules), HTML, Tailwind CSS |
| Backend / Auth | Supabase (PostgreSQL + auth) via a Firebase-compatible shim (`public/js/db.js`) |
| Email | Google Apps Script (`code.gs`) — sends all outbound emails via GmailApp |
| PDF | jsPDF (client-side PDF generation from quote data) |
| Image uploads | Cloudinary (item-chat image attachments) |
| Deployment | Vercel (static site; no server-side code other than GAS) |
| CSS build | Tailwind CLI (`npm run build:css`) — must be rebuilt after adding new utility classes |

---

## 3. Repository Structure

```
nmlquotesystemv2/
├── public/
│   ├── index.html              # Main SPA shell + all modals
│   ├── staff-manual.html       # Printable staff manual (this file)
│   ├── js/
│   │   ├── app.js              # Auth, routing, global init
│   │   ├── db.js               # Supabase/Firebase shim
│   │   ├── email.js            # Email sending via GAS fetch
│   │   ├── quote-details.js    # Main quote-details page logic (largest file)
│   │   ├── quote-form.js       # Customer quote submission form
│   │   ├── staff-management.js # Manage Staff page
│   │   ├── labs.js             # Manage Laboratories page
│   │   ├── services.js         # Manage Services / catalogue
│   │   ├── reports.js          # Reports page
│   │   ├── backup.js           # Backup & export
│   │   ├── feedback.js         # User feedback
│   │   ├── activity-log.js     # Activity log
│   │   └── dashboard/
│   │       ├── insights.js     # Dashboard / insights page
│   │       └── active-quotes.js
│   └── styles/
│       ├── tailwind-input.css  # Tailwind directives (source)
│       └── tailwind.css        # Compiled output (committed)
├── code.gs                     # Google Apps Script (email sender)
├── supabase-schema.sql         # DB schema reference
├── tailwind.config.js
├── package.json
└── vercel.json
```

---

## 4. Data Model (Firestore / Supabase)

All data lives in the `quotations` collection. Each document is one quote:

```
quotation {
  id                  string   (auto-generated)
  status              string   (see §5 below)
  submittedAt         timestamp
  customerName        string
  salutation          string
  position            string
  companyName         string
  address             string
  customerEmail       string
  equipment[]         array of EquipmentItem
  messages[]          array of Message
  logs[]              array of LogEntry
  isArchived          boolean
  completionEmailSent boolean
  cancelReason        string   (if status === 'Canceled')
}

EquipmentItem {
  id          string
  name        string
  make        string
  model       string
  sn          string
  id_no       string
  laboratory  string    (primary lab)
  remarks     string    (customer-submitted remarks)
  calPoints   string    (customer-submitted cal points)
  assignedStaff string[]
  staffNotes  string    (internal, staff-only)
  staffRemarks string   (customer-visible; printed in PDF Remarks column)  ← Jul 2026
  isSuspended boolean   (amber warning visible to all)                     ← Jul 2026
  isReady     boolean
  isNotOffered boolean
  services[]  array of ServiceLine
  itemMessages[] array of Message
  itemChatLastStaffMsg timestamp
  itemChatLastCustMsg  timestamp
}

ServiceLine {
  id            string
  serviceName   string
  sampleType    string
  laboratory    string
  range         string
  method        string
  fee           number
  quantity      number
  isReady       boolean
  serviceOffered boolean
  onSite        boolean
  onSiteDays    number
  onSiteDistance string
  onSiteFee     number
  nominalValue  string   (Mass Standards / specific sample types only)  ← Jul 2026
}
```

---

## 5. Quote Status Lifecycle

```
New Quote Submitted
       ↓
  Under Review     ← initial status after submission
       ↓
In Progress
       ↓
 Quote Ready      ← auto-set when all items marked Ready
       ↓
  For Approval
       ↓
  Completed        ← Archiver / Admin only; triggers PDF email
       ↓
  (Archived)       ← Archiver / Admin only; removes from active dashboard
```

`Canceled` is reachable from any non-terminal status. Only Archivers and Admins can set Completed or Canceled.

---

## 6. Key Files & Functions

### `quote-details.js`

The largest and most complex file. Key exports and globals:

| Function | Purpose |
|----------|---------|
| `loadQuoteDetails(quoteId)` | Main entry point; subscribes to Firestore real-time updates |
| `renderQuoteDetails(data)` | Builds the full page HTML from quote data |
| `buildItemCard(item)` | Renders one equipment item card (services, controls, chat) |
| `buildServiceRow(svc)` | Renders a single service line within an item |
| `openEditServiceModal(...)` | Populates and opens the Edit Service modal |
| `saveEditService()` | Saves modal edits back to Firestore |
| `toggleItemReady(...)` | Mark/unmark global item ready; auto-promotes to Quote Ready |
| `markLabReady(...)` | Mark/unmark per-lab ready (multi-lab items); auto-promotes ← Jul 2026 |
| `toggleItemSuspended(...)` | Toggle isSuspended on an item ← Jul 2026 |
| `updateItemStaffRemarks(...)` | Save staffRemarks on an item ← Jul 2026 |
| `updateServiceField(...)` | Generic per-service field update (used for nominalValue) ← Jul 2026 |
| `generatePDF(quoteId)` | Client-side PDF via jsPDF |
| `sendCompletionEmail(quoteId)` | Calls GAS to email PDF to customer |

**Module-level constants (added Jul 2026):**
```js
const MASS_NOMINAL_TYPES = ['Free Nominal Test Weights', 'Test Weight'];
const needsNominal = (svc) =>
  svc.laboratory === 'Mass Standards' && MASS_NOMINAL_TYPES.includes(svc.sampleType);
```

**Multi-lab rendering:**
- `svcByLab` — `Map<labName, ServiceLine[]>` built from item.services
- `isMultiLab` — `svcByLab.size > 1`
- When `isMultiLab`: global Mark Ready hidden; per-lab buttons rendered in each lab header
- `JSON.stringify(lab)` used in onclick attributes for safe lab name passing

### `db.js`

Firebase-compatible shim over Supabase. Exports `getDoc`, `setDoc`, `updateDoc`, `deleteDoc`, `onSnapshot`, `collection`, `query`, `runTransaction`, `arrayUnion`, `deleteField`, etc. All Firestore-style calls go through this layer.

### `email.js`

Calls the Google Apps Script web app URL with `method: 'POST'` to send emails. GAS handles actual email delivery via `GmailApp`. All outbound emails (new quote notification to metrology@itdi.dost.gov.ph, analyst notifications, completion email with PDF) go through this path.

### `code.gs`

Google Apps Script. Has `doPost(e)` handler that reads `to`, `subject`, and `htmlBody` from the POST body and calls `GmailApp.sendEmail()`. Deployed as a web app under the NML Google account.

---

## 7. PDF Structure

The PDF is generated client-side using jsPDF. Structure:

1. **NML letterhead** — logo (`nml.png`), agency name, address, contact
2. **Customer address block** — name in ALL CAPS, company, address
3. **Greeting line** — "Dear [SALUTATION] [NAME IN CAPS],"
4. **Quotation table** — 5 columns:
   - Service
   - Quantity
   - Fee per Unit
   - Total Amount
   - Remarks
5. **Per equipment item:**
   - Item header row (colspan 4 for equipment details + col 5 for `staffRemarks`) ← Jul 2026
   - Suspended notice inside col 1–4 if `isSuspended` ← Jul 2026
   - One service row per `ServiceLine` (incl. `[Nominal: X]` for Mass Standards) ← Jul 2026
6. **Totals row** — sum of all non-excluded services
7. **Payment instructions**
8. **QR code** — links to the live quote URL
9. **Signatories block**

---

## 8. Features Added July 2026

### 8.1 Staff Remarks (customer-visible)
- Field: `item.staffRemarks` (string)
- Shown to all users as a blue callout box below the item's service list
- Printed in the PDF Remarks column on the item header row
- Editable via amber-bordered textarea in Staff Controls; auto-saves on change
- Different from `item.staffNotes` (internal only)

### 8.2 Temporarily Suspend / Resume
- Field: `item.isSuspended` (boolean)
- Toggle button in Staff Controls: "Temporarily Suspend" (gray) / "⚠ Resume Service" (amber)
- When `true`: amber warning "Service Temporarily Suspended" visible to all users
- Printed as a note in the PDF equipment cell
- Does **not** affect pricing — item still counts toward totals

### 8.3 Per-Lab Mark Ready
- Triggered when `svcByLab.size > 1` (item has services from 2+ labs)
- Global Mark Ready button is hidden; per-lab buttons appear in each lab group header
- `markLabReady(quoteId, itemId, labName, ready)` sets `isReady` on all services for that lab
- Auto-promotes quote to "Quote Ready" when all labs in all items are ready

### 8.4 Nominal Value for Mass Standards
- Applies when `svc.laboratory === 'Mass Standards'` and `svc.sampleType` is `'Free Nominal Test Weights'` or `'Test Weight'`
- Required field — blocks submission if blank
- Added as a column in the Add Service table (between Range and Method)
- Shown inline in service row; editable via inline input or Edit modal
- Stored as `svc.nominalValue` and `svc.sampleType`
- Printed as `[Nominal: X]` next to service name in PDF

### 8.5 Edit Customer Information
- Staff-only "Edit" button on the Customer Information card
- Inline form: Salutation, Name, Position, Company, Address, Email
- Saves via `updateDoc`; logs to Activity Log; hidden on locked/completed quotes

### 8.6 Other (earlier 2026)
- No auto-email on staff assignment — only the "Notify Analysts" button triggers analyst emails
- Logo changed from `itdi.png` to `nml.png`
- Forced password change prompt removed from sign-in flow

---

## 9. Deployment

- **Platform:** Vercel (Hobby plan)
- **Source:** GitHub repo (must be **public** — Hobby plan blocks deployments from non-owner commit authors on private repos)
- **Build:** None — static files served directly from `public/`
- **CSS rebuild required** after adding new Tailwind utility classes: `npm run build:css`
- **GAS deployment:** Separate; managed at script.google.com under the NML Google account. Re-deploy GAS if `code.gs` changes.

---

## 10. Environment / Config

- Supabase URL and anon key are in `public/js/config.js` (committed; anon key is safe to expose)
- The `service_role` key is **never** in the client code — Supabase RLS handles access control
- Cloudinary credentials are in `public/js/config.js` (upload preset, cloud name)
- GAS web app URL is in `public/js/email.js`
- No `.env` files are used (Vercel static deployment; no server runtime)

---

## 11. Staff Manual

The printable staff manual is at `public/staff-manual.html`. It is a self-contained HTML file (no external dependencies) designed for printing to A4. Open it in any browser and use Print → Save as PDF.

Sections:
1. System Overview
2. Staff Roles & Permissions
3. Accessing the Staff Portal
4. Staff Portal Navigation
5. Quote Lifecycle & Status Workflow
6. Active Quotes & Dashboard Overview
7. Quote Details Page (core workflow)
8. Manage Staff
9. Manage Laboratories
10. Manage Services
11. Reports
12. Backup & Export
13. User Feedback
14. Activity Log
15. Profile & Password Management
16. Troubleshooting
17. Quick Reference Card
