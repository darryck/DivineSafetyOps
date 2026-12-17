import { offlineClient } from './offline.js';
import { createTrainingPlayer, attemptReviewMarkup, attemptListMarkup, showTrainingFile } from './training-player.js?v=20261230-training-v13'; // Same version as in index.html, so an update never mixes old and new files.
import { ROLE_LABELS, COMPANY_ROLES, ruleFits, roleFor } from './role-rules.js?v=20261230-training-v13';
import { writable, watchWriting } from './writing.js?v=20261230-training-v13';
import qrcode from './vendor/qrcode/qrcode.js';

const app = document.querySelector('#app');

const PRODUCT_NAME = 'Divine SafetyOps';
const PRODUCT_LOGO_SRC = '/icons/divine-safetyops-brand-v2.png';
const PRODUCT_COMPANY = 'Divine Automation';
const PRODUCT_TAGLINE = 'Keep safety work visible, assigned, and closed.';

const state = {
  me: null,
  activeOrgId: localStorage.getItem('safety.activeOrgId') || null,
  page: 'dashboard',
  mobileOpen: false,
  sidebarCollapsed: localStorage.getItem('safety.sidebarCollapsed') === '1',
  data: {},
  flash: null,
  modal: null,
  taking: null, // The training someone is working through, shown in place of the page.
  viewAs: null, // An administrator looking at the app as someone else. Nothing can be changed meanwhile.
  assistantOpen: false,
  assistantLoading: false,
  demoMode: false
};


function productLogoMarkup(label = PRODUCT_NAME, extraClass = '') {
  return `<span class="logo-mark logo-mark-image ${extraClass}"><img src="${PRODUCT_LOGO_SRC}" alt="${escapeHtml(label)} logo" /></span>`;
}

function assistantRobotIconMarkup() {
  return `<svg class="assistant-bot-icon" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path class="safety-hardhat" d="M16 27c0-8 6-15 14-16v-3h4v3c8 1 14 8 14 16h3v6H13v-6h3Z"/><path class="bot-head" d="M18 31h28v18c0 5-4 9-9 9H27c-5 0-9-4-9-9V31Z"/><rect class="bot-face" x="23" y="36" width="18" height="13" rx="6"/><circle class="bot-eye" cx="28" cy="42" r="2"/><circle class="bot-eye" cx="36" cy="42" r="2"/><path class="bot-mouth" d="M28 47h8"/><path class="bot-ear" d="M14 37h4v10h-4c-2 0-3-2-3-5s1-5 3-5Zm36 0h-4v10h4c2 0 3-2 3-5s-1-5-3-5Z"/></svg>`;
}

const ROLE_PERMISSIONS = {
  OWNER: ['*'],
  ADMIN: ['organization.manage','facilities.manage','members.view','members.manage','invitations.manage','audit.view','tasks.view','tasks.create','tasks.manage','tasks.comment','tasks.complete','tasks.verify','reports.view','reports.create','reports.manage','corrective.view','corrective.create','corrective.manage','corrective.work','corrective.verify','compliance.view','compliance.manage','compliance.work','compliance.verify','training.view','training.manage','training.settings','training.work','training.verify','documents.view','documents.manage','documents.approve','documents.acknowledge','inspections.view','inspections.manage','inspections.perform','inspections.verify','incidents.view','incidents.create','incidents.investigate','incidents.recordkeeping','assets.view','assets.manage','assets.inspect','assets.maintain','assets.authorize','chemicals.view','chemicals.manage','chemicals.review','jsa.view','jsa.manage','jsa.approve','jsa.acknowledge','permits.view','permits.request','permits.manage','permits.review','permits.approve','permits.acknowledge','permits.work','emergency.view','emergency.manage','emergency.perform','emergency.verify','contractors.view','contractors.manage','contractors.approve','contractors.access','visitors.view','visitors.manage','environmental.view','environmental.manage','environmental.work','environmental.verify','analytics.view','analytics.export','assistant.use','integrations.view','integrations.manage','integrations.sync','security.view','security.manage','security.review','pilot.view','pilot.manage','pilot.export','pilot.ops.view','pilot.ops.manage','pilot.feedback.manage','notifications.view','notifications.manage'],
  EHS_ADMIN: ['members.view','audit.view','tasks.view','tasks.create','tasks.manage','tasks.comment','tasks.complete','tasks.verify','reports.view','reports.create','reports.manage','corrective.view','corrective.create','corrective.manage','corrective.work','corrective.verify','compliance.view','compliance.manage','compliance.work','compliance.verify','training.view','training.manage','training.settings','training.work','training.verify','documents.view','documents.manage','documents.approve','documents.acknowledge','inspections.view','inspections.manage','inspections.perform','inspections.verify','incidents.view','incidents.create','incidents.investigate','incidents.recordkeeping','assets.view','assets.manage','assets.inspect','assets.maintain','assets.authorize','chemicals.view','chemicals.manage','chemicals.review','jsa.view','jsa.manage','jsa.approve','jsa.acknowledge','permits.view','permits.request','permits.manage','permits.review','permits.approve','permits.acknowledge','permits.work','emergency.view','emergency.manage','emergency.perform','emergency.verify','contractors.view','contractors.manage','contractors.approve','contractors.access','visitors.view','visitors.manage','environmental.view','environmental.manage','environmental.work','environmental.verify','analytics.view','analytics.export','assistant.use','integrations.view','security.view','security.review','pilot.view','pilot.manage','pilot.export','pilot.ops.view','pilot.ops.manage','pilot.feedback.manage','notifications.view','notifications.manage'],
  SAFETY_MANAGER: ['tasks.view','tasks.create','tasks.manage','tasks.comment','tasks.complete','tasks.verify','reports.view','reports.create','reports.manage','corrective.view','corrective.create','corrective.manage','corrective.work','corrective.verify','compliance.view','compliance.manage','compliance.work','compliance.verify','training.view','training.manage','training.settings','training.work','training.verify','documents.view','documents.manage','documents.approve','documents.acknowledge','inspections.view','inspections.manage','inspections.perform','inspections.verify','incidents.view','incidents.create','incidents.investigate','incidents.recordkeeping','assets.view','assets.manage','assets.inspect','assets.maintain','assets.authorize','chemicals.view','chemicals.manage','chemicals.review','jsa.view','jsa.manage','jsa.approve','jsa.acknowledge','permits.view','permits.request','permits.manage','permits.review','permits.approve','permits.acknowledge','permits.work','emergency.view','emergency.manage','emergency.perform','emergency.verify','contractors.view','contractors.manage','contractors.approve','contractors.access','visitors.view','visitors.manage','environmental.view','environmental.manage','environmental.work','environmental.verify','analytics.view','analytics.export','assistant.use','integrations.view','security.view','security.review','pilot.view','pilot.manage','pilot.export','pilot.ops.view','pilot.ops.manage','pilot.feedback.manage','notifications.view','notifications.manage'],
  SUPERVISOR: ['tasks.view','tasks.create','tasks.manage','tasks.comment','tasks.complete','reports.view','reports.create','reports.manage','corrective.view','corrective.create','corrective.manage','corrective.work','compliance.view','compliance.work','training.view','training.manage','training.work','documents.view','documents.manage','documents.acknowledge','inspections.view','inspections.manage','inspections.perform','incidents.view','incidents.create','incidents.investigate','assets.view','assets.inspect','assets.maintain','chemicals.view','jsa.view','jsa.manage','jsa.acknowledge','permits.view','permits.request','permits.manage','permits.acknowledge','permits.work','emergency.view','emergency.manage','emergency.perform','contractors.view','contractors.manage','contractors.access','visitors.view','visitors.manage','environmental.view','environmental.work','analytics.view','assistant.use','pilot.view'],
  EMPLOYEE: ['tasks.view','tasks.comment','tasks.complete','reports.view','reports.create','corrective.view','corrective.work','compliance.view','compliance.work','training.view','training.work','documents.view','documents.acknowledge','inspections.view','inspections.perform','assets.view','chemicals.view','jsa.view','jsa.acknowledge','permits.view','permits.acknowledge','permits.work','emergency.view','assistant.use'],
  AUDITOR: ['audit.view','tasks.view','reports.view','corrective.view','compliance.view','training.view','documents.view','inspections.view','incidents.view','assets.view','chemicals.view','jsa.view','permits.view','emergency.view','contractors.view','visitors.view','environmental.view','analytics.view','assistant.use','analytics.export','assistant.use','integrations.view','security.view','security.review','pilot.view','pilot.export','pilot.ops.view','notifications.view'],
  OCC_HEALTH: ['tasks.view','tasks.create','tasks.comment','tasks.complete','reports.view','reports.create','corrective.view','corrective.work','compliance.view','compliance.work','training.view','training.work','documents.view','documents.acknowledge','inspections.view','inspections.perform','incidents.view','incidents.create','incidents.investigate','assets.view','chemicals.view','jsa.view','permits.view','emergency.view','contractors.view','visitors.view','environmental.view','assistant.use'],
  EXECUTIVE: ['members.view','audit.view','tasks.view','reports.view','corrective.view','compliance.view','training.view','documents.view','inspections.view','incidents.view','assets.view','chemicals.view','jsa.view','permits.view','emergency.view','contractors.view','visitors.view','environmental.view','analytics.view','assistant.use','analytics.export','integrations.view','security.view','security.review','pilot.view','pilot.export','pilot.ops.view','notifications.view']
};

const TASK_STATUS_LABELS = {
  OPEN: 'Open', IN_PROGRESS: 'In progress', WAITING: 'Waiting', COMPLETED: 'Completed', VERIFIED: 'Verified', CANCELLED: 'Cancelled'
};
const TASK_PRIORITY_LABELS = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', CRITICAL: 'Critical' };
const TASK_CATEGORY_LABELS = {
  GENERAL: 'General', COMPLIANCE: 'Compliance', CORRECTIVE_ACTION: 'Corrective action', TRAINING: 'Training',
  INSPECTION: 'Inspection', DOCUMENT_REVIEW: 'Document review', INCIDENT_FOLLOWUP: 'Incident follow-up', CERTIFICATION: 'Certification'
};

const REPORT_TYPE_LABELS = {
  UNSAFE_CONDITION: 'Unsafe condition',
  UNSAFE_BEHAVIOR_PROCESS: 'Unsafe behavior / process',
  NEAR_MISS: 'Near miss',
  INJURY: 'Injury',
  ILLNESS: 'Illness',
  EQUIPMENT: 'Equipment issue',
  CHEMICAL: 'Chemical issue',
  PPE: 'PPE issue',
  ENVIRONMENTAL: 'Environmental issue',
  SAFETY_RETALIATION: 'Safety reporting / retaliation concern',
  OTHER: 'Other safety concern'
};
const REPORT_STATUS_LABELS = {
  RECEIVED: 'Received', UNDER_REVIEW: 'Under review', ACTION_ASSIGNED: 'Action assigned',
  CORRECTED: 'Corrected', VERIFIED: 'Verified', CLOSED: 'Closed'
};
const REPORT_RISK_LABELS = { UNASSESSED: 'Unassessed', LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', CRITICAL: 'Critical' };

const CORRECTIVE_STATUS_LABELS = {
  OPEN: 'Open', IN_PROGRESS: 'In progress', READY_FOR_VERIFICATION: 'Ready for verification',
  VERIFIED: 'Verified', CLOSED: 'Closed', CANCELLED: 'Cancelled'
};
const CONTROL_TYPE_LABELS = {
  UNSPECIFIED: 'Not selected', ELIMINATION: 'Elimination', SUBSTITUTION: 'Substitution', ENGINEERING: 'Engineering control',
  ADMINISTRATIVE: 'Administrative / work-practice control', PPE: 'PPE', MULTIPLE: 'Multiple controls'
};
const REINSPECTION_LABELS = { NOT_REQUIRED: 'Not required', PENDING: 'Pending', PASS: 'Pass', FAIL: 'Fail' };


const COMPLIANCE_STATUS_LABELS = { PENDING: 'Pending', IN_PROGRESS: 'In progress', COMPLETED: 'Completed', VERIFIED: 'Verified', SKIPPED: 'Skipped' };
const APPLICABILITY_LABELS = { PENDING_REVIEW: 'Needs review', APPLICABLE: 'Applicable', NOT_APPLICABLE: 'Not applicable' };
const RECURRENCE_LABELS = { ONE_TIME: 'One time', WEEKLY: 'Weekly', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', SEMIANNUAL: 'Every 6 months', ANNUAL: 'Annual', CUSTOM_DAYS: 'Custom days' };
const ENV_PROGRAM_TYPE_LABELS = { TIER_II:'Tier II / chemical inventory', TRI:'TRI', SPCC:'SPCC', SWPPP:'Stormwater / SWPPP', RCRA:'Hazardous waste / RCRA', AIR_EMISSIONS:'Air emissions', WATER:'Water / wastewater', VOC:'VOC tracking', DOT:'DOT hazardous materials', OTHER:'Other environmental program' };
const ENV_APPLICABILITY_LABELS = { PENDING_REVIEW:'Needs review', APPLICABLE:'Applicable', NOT_APPLICABLE:'Not applicable' };
const ENV_OBLIGATION_TYPE_LABELS = { FILING:'Filing', INSPECTION:'Inspection', SAMPLING:'Sampling', REPORTING:'Reporting', RECORDKEEPING:'Recordkeeping', TRAINING:'Training', OTHER:'Other' };
const ENV_INSTANCE_STATUS_LABELS = { PENDING:'Pending', IN_PROGRESS:'In progress', COMPLETED:'Awaiting verification', VERIFIED:'Verified', SKIPPED:'Skipped' };
const ENV_RECORD_TYPE_LABELS = { SAMPLE:'Sample', INSPECTION:'Inspection record', SUBMISSION:'Submission', WASTE_SHIPMENT:'Waste shipment', MANIFEST:'Manifest', EMISSION_READING:'Emission reading', WATER_READING:'Water reading', VOC_READING:'VOC reading', DOT_SHIPMENT:'DOT shipment', OTHER:'Other record' };
const PROFILE_ATTRIBUTE_LABELS = {
  hasPortableExtinguishers: 'Portable fire extinguishers', hasLockoutTagout: 'Lockout/tagout activities',
  hasRequiredRespiratorUse: 'Required respirator use', hasTightFittingRespirators: 'Tight-fitting respirator use', hasPoweredIndustrialTrucks: 'Powered industrial trucks / forklifts',
  hasConfinedSpaces: 'Permit-required or other confined spaces', hasHotWork: 'Hot work',
  hasFallExposure: 'Fall exposure', hasHazardousChemicals: 'Hazardous chemicals', hasNoiseExposure85Db: 'Noise exposure at/above 85 dBA TWA',
  hasBloodborneExposure: 'Occupational bloodborne-pathogen exposure', psmCoveredProcess: 'OSHA PSM-covered process', oshaRecordkeepingCovered: 'OSHA Part 1904 recordkeeping covered',
  isHazardousWasteSQG: 'RCRA small quantity generator (SQG)', isHazardousWasteLQG: 'RCRA large quantity generator (LQG)',
  hasSPCCCoveredOilStorage: 'SPCC-covered oil storage/discharge potential', epcraTier2Covered: 'EPCRA Tier II reporting covered', triCovered: 'TRI reporting covered',
  hasHazmatEmployees: 'DOT/PHMSA hazmat employees', performsConstructionWork: 'Performs OSHA Part 1926 construction work'
};

const TRAINING_STATUS_LABELS = { ASSIGNED: 'Assigned', IN_PROGRESS: 'In progress', COMPLETED: 'Awaiting verification', VERIFIED: 'Verified', EXPIRED: 'Expired', WAIVED: 'Waived' };
const TRAINING_DELIVERY_LABELS = { INSTRUCTOR_LED: 'Instructor-led', ONLINE: 'Online', TOOLBOX_TALK: 'Toolbox talk', ON_THE_JOB: 'On-the-job / practical', DOCUMENT_REVIEW: 'Document review', OTHER: 'Other' };
const TRAINING_MATERIAL_LABELS = { TRAINING_DOCUMENT: 'Training Document', TRAINING_VIDEO: 'Training Video', PROCEDURE: 'Procedure / SOP', INSTRUCTOR_GUIDE: 'Instructor Guide', OTHER: 'Other Supporting Document' };
const CERT_STATUS_LABELS = { ACTIVE: 'Active', EXPIRED: 'Expired', REVOKED: 'Revoked', PENDING_RENEWAL: 'Pending renewal' };

const DOCUMENT_TYPE_LABELS = { POLICY: 'Policy', PROCEDURE: 'Procedure', SAFETY_PROGRAM: 'Safety program', EMERGENCY_PLAN: 'Emergency plan', FORM: 'Form', WORK_INSTRUCTION: 'Work instruction', OTHER: 'Other' };
const DOCUMENT_VERSION_STATUS_LABELS = { DRAFT: 'Draft', IN_REVIEW: 'In review', APPROVED: 'Approved', PUBLISHED: 'Published', SUPERSEDED: 'Superseded', ARCHIVED: 'Archived' };
const DOCUMENT_ACK_STATUS_LABELS = { ASSIGNED: 'Awaiting acknowledgment', ACKNOWLEDGED: 'Acknowledged', WAIVED: 'Waived' };

const INSPECTION_STATUS_LABELS = { SCHEDULED: 'Scheduled', IN_PROGRESS: 'In progress', SUBMITTED: 'Awaiting verification', VERIFIED: 'Verified', CANCELLED: 'Cancelled' };
const INSPECTION_RESULT_LABELS = { COMPLIANT: 'Compliant', FINDING: 'Finding', NA: 'N/A' };
const INSPECTION_RECURRENCE_LABELS = { ONE_TIME: 'One time', DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', ANNUAL: 'Annual', CUSTOM_DAYS: 'Custom days' };

const INCIDENT_TYPE_LABELS = { INJURY: 'Injury', ILLNESS: 'Illness', NEAR_MISS: 'Near miss', PROPERTY_DAMAGE: 'Property damage', ENVIRONMENTAL: 'Environmental', OTHER: 'Other' };
const INCIDENT_STATUS_LABELS = { DRAFT: 'Draft', UNDER_INVESTIGATION: 'Under investigation', RECORDABILITY_REVIEW: 'Recordability review', CLOSED: 'Closed' };
const RECORDABILITY_LABELS = { PENDING: 'Needs review', NOT_RECORDABLE: 'Not recordable', RECORDABLE: 'Recordable' };
const SEVERE_REPORTING_LABELS = { NOT_REQUIRED: 'Not indicated', PENDING_REVIEW: 'Potential reportable event', REPORTED: 'Reported', NOT_REPORTABLE: 'Reviewed — not reportable' };
const CASE_CLASSIFICATION_LABELS = { DEATH: 'Death', DAYS_AWAY: 'Days away from work', JOB_TRANSFER_RESTRICTION: 'Job transfer / restriction', OTHER_RECORDABLE: 'Other recordable case' };
const HEALTH_OUTCOME_LABELS = { INJURY: 'Injury', SKIN_DISORDER: 'Skin disorder', RESPIRATORY_CONDITION: 'Respiratory condition', POISONING: 'Poisoning', HEARING_LOSS: 'Hearing loss', OTHER_ILLNESS: 'Other illness' };

const ASSET_TYPE_LABELS = { FORKLIFT: 'Forklift / powered industrial truck', MACHINE: 'Machine', FIRE_EXTINGUISHER: 'Fire extinguisher', LADDER: 'Ladder', RESPIRATOR: 'Respirator', FALL_PROTECTION: 'Fall-protection equipment', EMERGENCY_SHOWER: 'Emergency shower / eyewash', AED: 'AED', OTHER: 'Other safety asset' };
const ASSET_STATUS_LABELS = { ACTIVE: 'Active', OUT_OF_SERVICE: 'Out of service', RETIRED: 'Retired' };
const ASSET_INSPECTION_LABELS = { PASS: 'Pass', FINDING: 'Finding', OUT_OF_SERVICE: 'Out of service' };
const ASSET_MAINTENANCE_LABELS = { RETURNED_TO_SERVICE: 'Returned to service', REMAINS_OUT_OF_SERVICE: 'Remains out of service', OTHER: 'Other' };
const ASSET_AUTH_LABELS = { OPERATOR: 'Operator', INSPECTOR: 'Inspector', MAINTENANCE: 'Maintenance', OTHER: 'Other' };
const CHEMICAL_REVIEW_LABELS = { PENDING_REVIEW: 'Needs review', APPROVED: 'Reviewed / approved', NEEDS_ACTION: 'Needs action' };
const CHEMICAL_SIGNAL_LABELS = { NONE: 'No signal word recorded', WARNING: 'Warning', DANGER: 'Danger' };
const CHEMICAL_HAZARD_CATEGORY_LABELS = { PHYSICAL: 'Physical hazard', HEALTH: 'Health hazard', ENVIRONMENTAL: 'Environmental hazard', OTHER: 'Other' };

const JSA_TEMPLATE_STATUS_LABELS = { DRAFT: 'Draft', APPROVED: 'Approved', ARCHIVED: 'Archived' };
const JSA_RUN_STATUS_LABELS = { DRAFT: 'Draft', READY: 'Ready', ACTIVE: 'Active', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };
const PERMIT_TYPE_LABELS = { HOT_WORK: 'Hot work', CONFINED_SPACE: 'Confined space', LOTO: 'Lockout / tagout', ELECTRICAL: 'Electrical work', LINE_BREAKING: 'Line breaking', ELEVATED_WORK: 'Elevated work', OTHER: 'Other' };
const PERMIT_STATUS_LABELS = { REQUESTED: 'Requested', UNDER_REVIEW: 'Under review', APPROVED: 'Approved', ACTIVE: 'Active', SUSPENDED: 'Suspended', CLOSED: 'Closed', CANCELLED: 'Cancelled' };
const PERMIT_WORKER_ROLE_LABELS = { RESPONSIBLE_PERSON: 'Responsible person', WORKER: 'Worker', FIRE_WATCH: 'Fire watch', ATTENDANT: 'Attendant', ENTRY_SUPERVISOR: 'Entry supervisor', QUALIFIED_PERSON: 'Qualified person', OTHER: 'Other' };
const PERMIT_ATTACHMENT_TYPE_LABELS = { EVIDENCE: 'Evidence', PLAN: 'Plan / procedure', CERTIFICATION: 'Certification', PHOTO: 'Photo', OTHER: 'Other' };

function can(permission) {
  if (state.demoMode) {
    const readOnly = new Set([
      'members.view','tasks.view','reports.view','corrective.view','compliance.view','training.view','documents.view',
      'inspections.view','incidents.view','assets.view','chemicals.view','jsa.view','permits.view','emergency.view',
      'contractors.view','visitors.view','environmental.view','analytics.view','assistant.use'
    ]);
    if (!readOnly.has(permission)) return false;
  }
  const role = activeMembership()?.role;
  const list = ROLE_PERMISSIONS[role] || [];
  return list.includes('*') || list.includes(permission);
}

function activeMembership() {
  if (!state.me?.memberships?.length) return null;
  return state.me.memberships.find((m) => m.organizationId === state.activeOrgId) || state.me.memberships[0];
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatDate(value, includeTime = false) {
  if (!value) return '—';
  let date;
  if (typeof value === 'number') {
    date = new Date(value * 1000);
  } else {
    const text = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) date = new Date(`${text}T12:00:00`);
    else if (/Z$|[+-]\d{2}:?\d{2}$/.test(text)) date = new Date(text);
    else date = new Date(`${text.replace(' ', 'T')}Z`);
  }
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(undefined, includeTime
    ? { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

function roleLabel(role) {
  return ROLE_LABELS[role] || role;
}

function setFlash(type, message, action = null) {
  if (type === 'success' && offlineClient.wasJustQueued()) message = `Saved offline — queued to sync. ${message}`;
  const flash = state.flash = { type, message, action };
  render();
  window.setTimeout(() => {
    if (state.flash !== flash) return;
    state.flash = null;
    document.querySelector('[data-flash]')?.remove(); // Only the message goes. Drawing the page again would take away what somebody is typing.
  }, action ? 12000 : 4500);
}

document.addEventListener('click', (event) => { if (event.target.closest('[data-flash-action]')) state.flash?.action?.go(); });

function alertHtml() {
  if (!state.flash) return '';
  const { type, message, action } = state.flash;
  return `<div class="alert ${escapeHtml(type)}" data-flash>${escapeHtml(message)}${action ? ` <button type="button" class="link-button" data-flash-action>${escapeHtml(action.label)}</button>` : ''}</div>`;
}

// Counted so that closing a popup can wait until what was saved from it has really been saved.
const requests = { active: 0, changes: 0, changing: 0, failedChanges: 0 };

async function api(path, options = {}) {
  const change = !['GET', 'HEAD'].includes(String(options.method || 'GET').toUpperCase());
  if (state.viewAs && change && !options.recordsNothing) throw Object.assign(new Error(`You are viewing the app as ${state.viewAs.name}, so nothing can be changed here.`), { status: 403, code: 'VIEW_AS_READ_ONLY' });
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData) && !headers.has('content-type')) headers.set('content-type', 'application/json');
  addWorkspaceHeaders(headers);
  const request = { ...options, headers, credentials: 'same-origin' };
  const { modal } = state;
  const form = modal?.submitted;
  requests.active += 1;
  if (change) { requests.changes += 1; requests.changing += 1; }
  try {
    // What someone else sees is never mixed into this person's offline copy.
    const response = state.viewAs ? await fetch(path, request) : await offlineClient.fetch(path, request, state.activeOrgId);
    let payload = {};
    try { payload = await response.json(); } catch { payload = {}; }
    if (!response.ok) {
      if (response.status === 401 && path !== '/api/auth/login') {
        state.me = null;
        state.data = {};
        state.viewAs = null;
      }
      const err = new Error(payload.error || `Request failed (${response.status})`);
      err.status = response.status;
      err.code = payload.code;
      throw err;
    }
    if (change && form) modal.touched?.delete(form); // Saved, so closing need not ask about it.
    return payload;
  } catch (err) {
    if (change) requests.failedChanges += 1;
    throw err;
  } finally {
    requests.active -= 1;
    if (change) requests.changing -= 1;
  }
}

function addWorkspaceHeaders(headers) {
  if (state.activeOrgId) headers.set('x-organization-id', state.activeOrgId);
  if (state.viewAs) headers.set('x-view-as', state.viewAs.userId);
}

function saveTextFile(name, text) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: name });
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function downloadApiFile(path, filename) {
  const headers = new Headers();
  addWorkspaceHeaders(headers);
  const response = await fetch(path, { headers, credentials: 'same-origin' });
  if (!response.ok) {
    let payload = {}; try { payload = await response.json(); } catch {}
    throw new Error(payload.error || `Download failed (${response.status})`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}

async function boot() {
  if (location.pathname === '/demo') {
    state.demoMode = true;
    app.innerHTML = '<div class="loading"><div><div class="spinner"></div><p>Opening public demo workspace…</p></div></div>';
    try {
      await api('/api/demo/start', { method:'POST', body:JSON.stringify({}) });
      state.me = await api('/api/auth/me');
      if (!state.me.authenticated) throw new Error('Public demo session could not be started.');
      establishActiveOrg();
      await loadPage(requestedPageFromUrl(), { historyMode:'replace' });
    } catch (err) {
      app.innerHTML = `<div class="auth-card-wrap"><div class="auth-card"><div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div><h2>Public demo unavailable</h2><p>${escapeHtml(err.message)}</p><a class="primary" href="/">Return to sign in</a></div></div>`;
    }
    return;
  }
  if (/^\/(?:implementation-feedback|pilot-feedback)\//.test(location.pathname)) {
    history.replaceState({}, '', '/');
  }
  const publicChemicalMatch = location.pathname.match(/^\/chemical\/([^/]+)$/);
  if (publicChemicalMatch) {
    await renderPublicChemical(decodeURIComponent(publicChemicalMatch[1]));
    return;
  }
  const publicAssetMatch = location.pathname.match(/^\/asset\/([^/]+)$/);
  if (publicAssetMatch) {
    await renderPublicAsset(decodeURIComponent(publicAssetMatch[1]));
    return;
  }
  const publicTrainingMatch = location.pathname.match(/^\/training\/([^/]+)$/);
  if (publicTrainingMatch) {
    await renderPublicTraining(decodeURIComponent(publicTrainingMatch[1]));
    return;
  }
  const publicReportMatch = location.pathname.match(/^\/report\/([^/]+)$/);
  if (publicReportMatch) {
    await renderPublicReporting(decodeURIComponent(publicReportMatch[1]));
    return;
  }
  const invite = new URL(location.href).searchParams.get('invite');
  if (invite) {
    await renderInvite(invite);
    return;
  }
  app.innerHTML = '<div class="loading"><div><div class="spinner"></div><p>Loading safety workspace…</p></div></div>';
  try {
    await enterWorkspace();
    if (!state.me || state.me.mustChangePassword) return;
    offlineClient.warmWorkspace(state.activeOrgId).catch(() => {});
  } catch (err) {
    renderAuth('login', err.message);
  }
}

// Signed in: to the page in the address, so a link to a training still works after signing in.
async function enterWorkspace() {
  state.me = await api('/api/auth/me');
  if (!state.me.authenticated) { state.me = null; renderAuth('login'); return; }
  if (state.me.mustChangePassword) { renderFirstPassword(); return; }
  if (!state.me.memberships.length) { const { noAccess } = state.me; state.me = null; renderAuth('login', noAccess); return; }
  establishActiveOrg();
  const take = trainingFromUrl();
  await loadPage(requestedPageFromUrl(), { historyMode: 'replace' });
  if (take) await openTrainingAssignment(take, { push: false });
}

// Someone with a temporary password chooses their own before anything else opens.
function renderFirstPassword() {
  app.innerHTML = writable(`<div class="auth-card-wrap first-password"><div class="auth-card"><div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div><h2>Welcome, ${escapeHtml(state.me.user.name)}</h2><p>Choose a password of your own. You will use it from now on.</p>
    <form id="first-password-form"><input type="hidden" autocomplete="username" value="${escapeHtml(state.me.user.email)}" /><div class="field"><label>New password<input name="newPassword" type="password" autocomplete="new-password" minlength="12" required /></label><small>At least 12 characters with uppercase, lowercase, and a number.</small></div><div id="first-password-error"></div><button class="primary full" type="submit">Continue</button></form></div></div>`);
  document.querySelector('#first-password-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('button');
    button.disabled = true;
    try { await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ newPassword: form.elements.newPassword.value }) }); await enterWorkspace(); }
    catch (err) { document.querySelector('#first-password-error').innerHTML = `<div class="alert error" role="alert">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
}

const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || '';

function establishActiveOrg() {
  const memberships = state.me?.memberships || [];
  if (!memberships.length) return;
  if (!memberships.some((m) => m.organizationId === state.activeOrgId)) {
    state.activeOrgId = memberships[0].organizationId;
  }
  localStorage.setItem('safety.activeOrgId', state.activeOrgId);
  offlineClient.setOrganization(state.activeOrgId);
}

function requestedPageFromUrl() {
  if (location.pathname !== '/' && location.pathname !== '/demo') return 'dashboard';
  return new URL(location.href).searchParams.get('view') || 'dashboard';
}

const trainingFromUrl = () => new URL(location.href).searchParams.get('take');

function pageUrl(page) {
  const base = (typeof state !== 'undefined' && state.demoMode) ? '/demo' : '/';
  return page === 'dashboard' ? base : `${base}?view=${encodeURIComponent(page)}`;
}

function syncPageHistory(page, mode = 'auto') {
  if (mode === 'none') return;
  const url = pageUrl(page);
  const currentPage = history.state?.page || requestedPageFromUrl();
  if (mode === 'replace' || !history.state?.page) {
    history.replaceState({ page }, '', url);
    return;
  }
  if (currentPage !== page || history.state?.take) history.pushState({ page }, '', url);
}

function renderAuth(mode = 'login', errorMessage = '') {
  const isRegister = mode === 'register';
  app.innerHTML = writable(`
    <div class="auth-shell">
      <section class="auth-brand">
        <div>
          <div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div>
          <h1>${PRODUCT_TAGLINE}</h1>
          <p>Report hazards, manage corrective actions, inspections, training, compliance, incidents, equipment, and supporting evidence in one connected workspace.</p>
          <div class="brand-points">
            <div class="brand-point"><span class="brand-dot"></span><span>Role-based access keeps each organization and facility appropriately scoped.</span></div>
            <div class="brand-point"><span class="brand-dot"></span><span>Field teams can capture safety work from desktop or mobile, including offline-supported workflows.</span></div>
            <div class="brand-point"><span class="brand-dot"></span><span>Managers can follow work from report through assignment, evidence, verification, and closure.</span></div>
          </div>
        </div>
        <small>${PRODUCT_NAME} · A product of ${PRODUCT_COMPANY}</small>
      </section>
      <section class="auth-card-wrap">
        <div class="auth-card">
          <div class="auth-tabs">
            <button class="auth-tab ${!isRegister ? 'active' : ''}" data-auth-mode="login">Sign in</button>
            <button class="auth-tab ${isRegister ? 'active' : ''}" data-auth-mode="register">Create workspace</button>
          </div>
          <h2>${isRegister ? 'Create your workspace' : 'Welcome back'}</h2>
          <p>${isRegister ? 'Create a private workspace for your organization. The first account becomes the workspace owner.' : 'Sign in to your safety workspace.'}</p>
          ${errorMessage ? `<div class="alert error">${escapeHtml(errorMessage)}</div>` : ''}
          <form id="auth-form">
            ${isRegister ? `
              <div class="field"><label for="name">Your name</label><input id="name" name="name" autocomplete="name" required /></div>
              <div class="field"><label for="organizationName">Organization name</label><input id="organizationName" name="organizationName" autocapitalize="words" required /></div>
            ` : ''}
            <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required /></div>
            <div class="field">
              <label for="password">Password</label>
              <input id="password" name="password" type="password" autocomplete="${isRegister ? 'new-password' : 'current-password'}" required />
              ${isRegister ? '<small>At least 12 characters with uppercase, lowercase, and a number.</small>' : ''}
            </div>
            <button class="primary full" type="submit">${isRegister ? 'Create workspace' : 'Sign in'}</button>
          </form>
          ${!isRegister ? `<div class="demo-entry"><span>Want to see it first?</span><a class="secondary full demo-entry-button" href="/demo">Explore the public demo</a><small>No account required · sample manufacturing data · read-only</small></div><details class="sso-details"><summary>Use company SSO</summary><p class="muted">Available when your organization has single sign-on enabled.</p><form id="sso-login-form"><div class="field"><label>Work email</label><input name="email" type="email" autocomplete="email" placeholder="name@company.com" required /></div><button class="secondary full" type="submit">Continue with SSO</button></form></details>` : ''}
        </div>
      </section>
    </div>`);

  document.querySelectorAll('[data-auth-mode]').forEach((button) => {
    button.addEventListener('click', () => renderAuth(button.dataset.authMode));
  });
  document.querySelector('#sso-login-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email') || '').trim();
    if (email) window.location.assign(`/api/auth/sso/start?email=${encodeURIComponent(email)}`);
  });
  document.querySelector('#auth-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const authResult = await api(isRegister ? '/api/auth/register' : '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(isRegister ? { ...values, timeZone: browserTimeZone() } : values)
      });
      if (authResult.mfaRequired) { renderMfaChallenge(authResult.challengeToken); return; }
      await enterWorkspace();
    } catch (err) {
      renderAuth(mode, err.message);
    }
  });
}

function renderMfaChallenge(challengeToken, organizationId = null, message = 'Enter the code from your authenticator app or one unused recovery code.') {
  app.innerHTML = writable(`
    <div class="auth-shell">
      <section class="auth-brand">
        <div><div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div><h1>Verify your sign-in.</h1><p>Your password was accepted. Enter your second factor to finish signing in.</p></div>
        <small>${PRODUCT_NAME} · Secure sign-in</small>
      </section>
      <section class="auth-card-wrap"><div class="auth-card"><h2>Verify sign-in</h2><p>${escapeHtml(message)}</p><form id="mfa-login-form"><div class="field"><label>Authenticator or recovery code</label><input name="code" spellcheck="false" autocomplete="one-time-code" inputmode="numeric" required autofocus /></div><div id="mfa-login-error"></div><button class="primary full" type="submit">Verify and sign in</button></form><button class="ghost full" id="mfa-cancel" type="button">Cancel</button></div></section>
    </div>`);
  document.querySelector('#mfa-login-form')?.addEventListener('submit', async (event) => {
    event.preventDefault(); const button=event.currentTarget.querySelector('button[type="submit"]'); button.disabled=true;
    try { const code=new FormData(event.currentTarget).get('code'); await api('/api/auth/mfa',{method:'POST',body:JSON.stringify({challengeToken,code})}); if(organizationId) state.activeOrgId=organizationId; await enterWorkspace(); }
    catch(err){ const el=document.querySelector('#mfa-login-error'); if(el) el.innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled=false; }
  });
  document.querySelector('#mfa-cancel')?.addEventListener('click',()=>renderAuth('login'));
}

async function renderInvite(token) {
  app.innerHTML = '<div class="loading"><div><div class="spinner"></div><p>Checking invitation…</p></div></div>';
  try {
    const payload = await api(`/api/invitations/preview?token=${encodeURIComponent(token)}`);
    const invite = payload.invitation;
    app.innerHTML = writable(`
      <div class="auth-shell">
        <section class="auth-brand">
          <div>
            <div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div>
            <h1>You’ve been invited.</h1>
            <p>Join <strong>${escapeHtml(invite.organizationName)}</strong> as ${escapeHtml(roleLabel(invite.role))}.</p>
          </div>
          <small>Invitation access is limited to the workspace and facilities selected by its administrator.</small>
        </section>
        <section class="auth-card-wrap">
          <div class="auth-card">
            <h2>${invite.name ? `Welcome, ${escapeHtml(invite.name)}` : 'Accept invitation'}</h2>
            <p>${escapeHtml(invite.email)}</p>
            <div class="alert info">Role: <strong>${escapeHtml(roleLabel(invite.role))}</strong> · Facilities: <strong>${invite.facilityScope === 'ALL' ? 'All' : 'Selected'}</strong></div>
            <form id="invite-form">
              ${invite.existingAccount ? `
                <div class="field"><label for="password">Existing account password</label><input id="password" name="password" type="password" autocomplete="current-password" required /></div>
                <small>Because this email already has an account, enter its existing password to add this workspace.</small>
              ` : `
                ${invite.name ? '' : '<div class="field"><label for="name">Your name</label><input id="name" name="name" autocomplete="name" required /></div>'}
                <div class="field"><label for="password">Create password</label><input id="password" name="password" type="password" autocomplete="new-password" required /><small>At least 12 characters with uppercase, lowercase, and a number.</small></div>
              `}
              <div id="invite-error"></div>
              <button class="primary full" type="submit">Join workspace</button>
            </form>
          </div>
        </section>
      </div>`);
    document.querySelector('#invite-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const button = event.currentTarget.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        const accepted = await api('/api/invitations/accept', {
          method: 'POST',
          body: JSON.stringify({ ...values, token })
        });
        history.replaceState({}, '', '/');
        if (accepted.mfaRequired) { renderMfaChallenge(accepted.challengeToken, accepted.organizationId, 'This existing account has MFA enabled. Verify the second factor to finish signing in.'); return; }
        state.activeOrgId = accepted.organizationId;
        localStorage.setItem('safety.activeOrgId', state.activeOrgId);
        await enterWorkspace();
      } catch (err) {
        document.querySelector('#invite-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
        button.disabled = false;
      }
    });
  } catch (err) {
    app.innerHTML = `<div class="auth-card-wrap" style="min-height:100vh"><div class="auth-card"><h2>Invitation unavailable</h2><div class="alert error">${escapeHtml(err.message)}</div><button class="primary full" id="go-login">Go to sign in</button></div></div>`;
    document.querySelector('#go-login').addEventListener('click', () => { history.replaceState({}, '', '/'); renderAuth('login'); });
  }
}

function navItems() {
  const items = [{ id: 'dashboard', label: 'Home', tier: 'core' }];
  const hasSafetyWork = can('tasks.view') || can('reports.view') || can('corrective.view') || can('inspections.view') || can('incidents.view') || can('jsa.view') || can('permits.view') || can('emergency.view') || can('compliance.view');
  const hasPrograms = can('documents.view') || can('assets.view') || can('chemicals.view') || can('contractors.view') || can('visitors.view') || can('environmental.view') || can('compliance.view') || can('inspections.manage') || can('jsa.view') || can('permits.view') || can('emergency.view') || can('analytics.view');
  if (hasSafetyWork) items.push({ id: 'safety-work', label: 'Safety Work', tier: 'core' });
  const runsTraining = can('training.manage') || can('members.view');
  if (runsTraining) items.push({ id: 'people-training', label: 'People & Training', tier: 'core' });
  else if (can('training.view')) items.push({ id: 'training', label: 'My training', tier: 'core' });
  if (hasPrograms) items.push({ id: 'programs', label: 'Programs', tier: 'core' });

  // These pages remain available as focused drill-down screens, but never clutter normal navigation.
  if (can('tasks.view')) items.push({ id: 'tasks', label: 'Other follow-up', tier: 'hidden', parent: 'safety-work' });
  if (can('reports.view')) items.push({ id: 'reports', label: 'Safety reports', tier: 'hidden', parent: 'safety-work' });
  if (can('corrective.view')) items.push({ id: 'corrective', label: 'Corrective action records', tier: 'hidden', parent: 'programs' });
  if (can('inspections.view')) items.push({ id: 'inspections', label: 'Inspection setup & history', tier: 'hidden', parent: 'programs' });
  if (can('incidents.view')) items.push({ id: 'incidents', label: 'Incident records & OSHA', tier: 'hidden', parent: 'programs' });
  if (can('jsa.view') || can('permits.view')) items.push({ id: 'work-planning', label: 'High-risk work', tier: 'hidden', parent: 'programs' });
  if (can('emergency.view')) items.push({ id: 'emergency', label: 'Emergency readiness', tier: 'hidden', parent: 'programs' });
  if (can('compliance.view')) items.push({ id: 'compliance', label: 'Compliance program', tier: 'hidden', parent: 'programs' });
  if (can('documents.view')) items.push({ id: 'documents', label: 'Documents & SOPs', tier: 'hidden', parent: 'programs' });
  if (can('assets.view')) items.push({ id: 'assets', label: 'Equipment', tier: 'hidden', parent: 'programs' });
  if (can('chemicals.view')) items.push({ id: 'chemicals', label: 'Chemicals & SDS', tier: 'hidden', parent: 'programs' });
  if (can('contractors.view') || can('visitors.view')) items.push({ id: 'contractors', label: 'Contractors & visitors', tier: 'hidden', parent: 'programs' });
  if (can('environmental.view')) items.push({ id: 'environmental', label: 'Environmental & DOT', tier: 'hidden', parent: 'programs' });
  if (can('analytics.view')) items.push({ id: 'analytics', label: 'Safety trends', tier: 'hidden', parent: 'programs' });
  if (runsTraining && can('training.view')) items.push({ id: 'training', label: 'Training records', tier: 'hidden', parent: 'people-training' });
  if (can('members.view') || can('training.manage')) items.push({ id: 'people', label: 'People & access', tier: 'hidden', parent: 'people-training' });
  if (can('integrations.manage') && !state.demoMode) items.push({ id: 'employee-sync', label: 'Employee sync', tier: 'hidden', parent: 'people' });
  if ((can('integrations.manage') || can('training.manage')) && !state.demoMode) items.push({ id: 'employee-review', label: 'Employees to review', tier: 'hidden', parent: 'people' });
  if ((can('integrations.manage') || can('training.settings')) && !state.demoMode) items.push({ id: 'import-history', label: 'Import history', tier: 'hidden', parent: can('integrations.manage') ? 'people' : 'training-settings' });
  if (can('members.manage') && !state.demoMode) items.push({ id: 'role-rules', label: 'Role rules', tier: 'hidden', parent: 'people' });
  if (can('facilities.manage')) items.push({ id: 'facilities', label: 'Facilities', tier: 'hidden', parent: 'settings' });
  if (can('training.settings') && !state.demoMode) items.push({ id: 'training-settings', label: 'Lists', tier: 'hidden', parent: 'settings' });
  if (!state.demoMode) items.push({ id: 'settings', label: 'Settings', tier: 'footer' });
  if (!state.demoMode) items.push({ id: 'account', label: 'My account', tier: 'hidden', parent: 'settings' });
  return items;
}

function activePrimaryNavId() {
  const items = navItems(), find = (id) => items.find((item) => item.id === id);
  let current = find(state.page);
  while (current?.parent) current = find(current.parent);
  return current?.id || 'dashboard';
}

function navButton(item) {
  return `<button data-page="${item.id}" class="${activePrimaryNavId() === item.id ? 'active' : ''}">${escapeHtml(item.label)}</button>`;
}

function navMarkup() {
  const items = navItems();
  const core = items.filter((item) => item.tier === 'core');
  const footer = items.filter((item) => item.tier === 'footer');
  return `
    <div class="nav-section nav-core">${core.map(navButton).join('')}</div>
    <div class="nav-simple-footer">${footer.map(navButton).join('')}</div>`;
}

function pageTitle() {
  return navItems().find((item) => item.id === state.page)?.label || PRODUCT_NAME;
}

function parentPageMarkup() {
  const current = navItems().find((item) => item.id === state.page);
  if (!current?.parent) return '';
  const parent = navItems().find((item) => item.id === current.parent);
  if (!parent) return '';
  if (state.page === 'import-history' && state.data.history?.detail) return '<button class="context-back" type="button" id="run-back">← Import history</button>';
  return `<button class="context-back" type="button" data-parent-page="${escapeHtml(parent.id)}">← ${escapeHtml(parent.label)}</button>`;
}

function canUsePageAction(selector) {
  if (!selector) return false;
  const permissionBySelector = {
    '#new-task': 'tasks.create', '#new-report': 'reports.create', '#new-corrective': 'corrective.create',
    '#inspection-new-schedule': 'inspections.manage', '#inspection-new-template': 'inspections.manage',
    '#training-manual-assignment': 'training.manage', '#training-new-course': 'training.manage', '#incident-create': 'incidents.create',
    '#compliance-new-requirement': 'compliance.manage', '#document-new': 'documents.manage', '#new-work-permit': 'permits.request',
    '#new-emergency-drill': 'emergency.manage', '#new-asset': 'assets.manage', '#new-chemical': 'chemicals.manage',
    '#new-contractor-company': 'contractors.manage', '#new-environmental-program': 'environmental.manage', '#invite-person': 'invitations.manage',
    '#add-facility': 'facilities.manage', '#notifications-run-now': 'notifications.manage'
  };
  const permission = permissionBySelector[selector];
  return !permission || can(permission);
}

function quickActionsMarkup() {
  const actions = [];
  if (can('inspections.view')) actions.push(['inspection', 'Start inspection']);
  if (can('incidents.create')) actions.push(['incident', 'Log incident']);
  if (can('permits.request')) actions.push(['permit', 'Plan high-risk work']);
  if (can('emergency.manage')) actions.push(['drill', 'Schedule drill']);
  if (can('training.manage')) actions.push(['training', 'Assign training']);
  if (can('invitations.manage')) actions.push(['invite', 'Add employee']);
  if (!actions.length) return '';
  return `<details class="quick-actions"><summary class="secondary">+ New</summary><div class="quick-actions-menu">${actions.map(([id,label]) => `<button type="button" data-quick-action="${id}">${escapeHtml(label)}</button>`).join('')}</div></details>`;
}

function shell(content) {
  const membership = activeMembership();
  const memberships = state.me.memberships || [];
  app.innerHTML = writable(`
    <div class="app-shell ${state.sidebarCollapsed ? 'sidebar-collapsed' : ''}">
      ${state.mobileOpen ? '<button class="sidebar-overlay" id="sidebar-overlay" type="button" aria-label="Close navigation"></button>' : ''}
      <aside class="sidebar ${state.mobileOpen ? 'open' : ''}" id="sidebar">
        <div class="sidebar-head"><div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div><button class="ghost sidebar-close" id="sidebar-close" type="button" aria-label="Close navigation">×</button></div>
        <div class="org-switcher">
          <select id="org-select" aria-label="Organization">
            ${memberships.map((m) => `<option value="${escapeHtml(m.organizationId)}" ${m.organizationId === state.activeOrgId ? 'selected' : ''}>${escapeHtml(m.organizationName)}</option>`).join('')}
          </select>
        </div>
        <nav class="nav">
          ${navMarkup()}
        </nav>
        <div class="sidebar-user">
          <strong>${escapeHtml(state.me.user.name)}</strong>
          <span>${escapeHtml(roleLabel(membership.role))}</span>
          <span>${escapeHtml(state.me.user.email)}</span>
        </div>
      </aside>
      <main class="main" ${state.viewAs ? 'data-viewing-as' : ''}>
        ${state.viewAs ? viewAsBannerMarkup() : ''}
        <header class="topbar">
          <div style="display:flex;align-items:center;gap:10px">
            <button class="secondary mobile-menu" id="mobile-menu" aria-label="${state.mobileOpen || !state.sidebarCollapsed ? 'Hide navigation' : 'Show navigation'}">☰</button>
            <h1 class="sr-only">${escapeHtml(pageTitle())}</h1>
          </div>
          <div class="topbar-actions">
            ${can('reports.create') ? '<button class="primary topbar-report" type="button" data-quick-action="report">Report concern</button>' : ''}
            ${quickActionsMarkup()}
            <span class="role-chip">${escapeHtml(roleLabel(membership.role))}</span>
          </div>
        </header>
        <div class="content">${state.demoMode ? '<div class="demo-banner"><div><strong>Public demo · sample manufacturing data</strong><span>This workspace is read-only so anyone can explore it safely without creating an account.</span></div><a class="secondary" href="/">Sign in</a></div>' : ''}${navigator.onLine === false ? '<div class="alert info"><strong>Offline mode:</strong> cached field records remain available. Supported field changes and evidence uploads will queue automatically and synchronize after reconnecting.</div>' : ''}${alertHtml()}${state.taking ? '' : parentPageMarkup()}${content}</div>
      </main>
    </div>
    ${can('assistant.use') && !state.taking && !state.viewAs ? assistantWidgetMarkup() : ''}
    ${state.modal ? modalHtml() : ''}`);

  bindShell();
}


async function startNextInspection() {
  if (!state.data.inspections) state.data.inspections = await api('/api/inspections');
  const runs = state.data.inspections?.runs || [];
  const openRuns = runs.filter((run) => !['VERIFIED','CANCELLED'].includes(run.status))
    .sort((a,b) => Number(Boolean(b.overdue)) - Number(Boolean(a.overdue)) || String(a.dueDate || '9999-12-31').localeCompare(String(b.dueDate || '9999-12-31')));
  if (openRuns[0]?.id) return openInspectionRunModal(openRuns[0].id);
  if (can('inspections.manage')) {
    if ((state.data.inspections?.templates || []).length) return openInspectionScheduleCreateModal();
    return openInspectionTemplateCreateModal();
  }
  setFlash('success', 'No inspection is assigned to you right now.');
}

async function runQuickAction(action) {
  if (action === 'report') return loadPage('reports').then(() => document.querySelector('#new-report')?.click());
  if (action === 'inspection') {
    await loadPage('safety-work');
    return startNextInspection();
  }
  if (action === 'incident') {
    await loadPage('safety-work');
    return openIncidentCreateModal();
  }
  if (action === 'corrective') {
    await loadPage('safety-work');
    return openCorrectiveCreateModal();
  }
  if (action === 'permit') {
    await loadPage('safety-work');
    return openPermitCreateModal();
  }
  if (action === 'drill') {
    await loadPage('safety-work');
    state.modal = { type:'emergency-drill-create' };
    render();
    bindEmergencyCreateModalActions();
    return;
  }
  if (action === 'task') return loadPage('tasks').then(() => document.querySelector('#new-task')?.click());
  if (action === 'training') return loadPage('training').then(() => document.querySelector('#training-manual-assignment')?.click());
  if (action === 'invite') return loadPage('people').then(() => document.querySelector('#invite-person')?.click());
  if (action === 'facility') return loadPage('facilities').then(() => document.querySelector('#add-facility')?.click());
  if (action === 'assistant') return openAssistantWidget();
}

const EMPTY_STATE_RULES = [
  [/No tasks match this view/i, 'Nothing is waiting in this view.', 'Create task', '#new-task'],
  [/No safety reports are visible|No reports/i, 'No safety reports are waiting here. New reports will appear as soon as they are submitted.', 'Report a concern', '#new-report'],
  [/No corrective actions match/i, 'No corrective actions match this view. Create one when a hazard needs an owned, verified fix.', 'Create corrective action', '#new-corrective'],
  [/No templates yet/i, 'Start with a reusable checklist, then schedule it for a facility.', 'Create template', '#inspection-new-template'],
  [/No recurring inspection schedules/i, 'Once a template exists, schedule a one-time or recurring inspection.', 'Schedule inspection', '#inspection-new-schedule'],
  [/No inspection runs are visible/i, 'No inspections are waiting to be performed right now.', 'Schedule inspection', '#inspection-new-schedule'],
  [/No training courses exist/i, 'Add a course before creating training requirements or assignments.', 'Add course', '#training-new-course'],
  [/No training assignments match/i, 'No training assignments are waiting in this view.', 'Assign training', '#training-manual-assignment'],
  [/No controlled documents are available|No controlled documents are visible/i, 'Create the first controlled policy or SOP when your team is ready to manage approvals and acknowledgments.', 'Create document', '#document-new'],
  [/No incidents have been created/i, 'No incidents have been recorded. Use this only for an injury, illness, near miss, or event that needs investigation.', 'Create incident', '#incident-create'],
  [/No facilities yet/i, 'Add your first location so reports, inspections, people, and programs can be scoped correctly.', 'Add facility', '#add-facility'],
  [/No safety assets match/i, 'Add safety-critical equipment when you need inspections, maintenance, authorization, or QR access.', 'Add equipment', '#new-asset'],
  [/No chemicals match/i, 'Add chemicals that need inventory, SDS, storage, hazard review, or training controls.', 'Add chemical', '#new-chemical'],
  [/No environmental\/DOT programs yet/i, 'Only add programs that may apply to your operation; applicability still requires a human review.', 'Add program', '#new-environmental-program'],
  [/No contractor companies have been added/i, 'Add a contractor company before verifying workers, orientations, or temporary access.', 'Add contractor', '#new-contractor-company'],
  [/No Emergency Action Plans/i, 'Start with the facility emergency plan, then add contacts, muster points, and drills.', 'Add emergency plan', '#new-emergency-plan'],
  [/No assistant conversations yet/i, 'Start a conversation when you want help finding or understanding records already in this workspace.', 'Ask a question', '#assistant-new']
];

// --- Viewing the app as someone else ---
function viewAsBannerMarkup() {
  const v = state.viewAs;
  return `<div class="view-as-banner" role="status"><div><strong>Viewing as ${escapeHtml(v.name)}</strong><span>${escapeHtml(v.hasLogin ? roleLabel(v.role) : 'No login, so this is what they would see')}. Nothing can be changed or recorded.</span></div>${can('training.view') && state.page !== 'training' && !state.taking ? '<button type="button" class="secondary" data-view-as-training>Their training</button>' : ''}<button type="button" class="primary" data-view-as-stop>Stop viewing</button></div>`;
}

async function startViewAs(userId) {
  const seen = await api(`/api/view-as/${encodeURIComponent(userId)}`, { method: 'POST', body: '{}' });
  const page = state.page;
  state.modal = null;
  state.viewAs = { userId, name: seen.user.name, role: seen.membership.role, hasLogin: seen.hasLogin, me: state.me, page };
  state.me = { ...state.me, user: seen.user, memberships: [seen.membership] };
  state.data = {};
  await loadPage('dashboard');
}

async function stopViewAs() {
  const { me, page } = state.viewAs;
  state.viewAs = null;
  state.me = me;
  state.data = {};
  await loadPage(page);
}

function enhanceEmptyStates() {
  document.querySelectorAll('.empty').forEach((node) => {
    if (node.querySelector('button') || node.dataset.enhanced === '1') return;
    const text = (node.textContent || '').trim();
    const rule = EMPTY_STATE_RULES.find(([pattern]) => pattern.test(text));
    if (!rule) return;
    const [, message, label, selector] = rule;
    node.dataset.enhanced = '1';
    node.classList.add('empty-action');
    node.innerHTML = `<strong>${escapeHtml(message)}</strong>`;
    if (selector && canUsePageAction(selector)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = label;
      button.addEventListener('click', () => document.querySelector(selector)?.click());
      node.appendChild(button);
    }
  });
}

const PROGRAM_CONFIGURATION_PAGES = new Set(['compliance','inspections','incidents','work-planning','emergency','assets','chemicals','contractors','environmental','facilities']);

function enhanceProgramConfigurationForms() {
  if (!PROGRAM_CONFIGURATION_PAGES.has(state.page)) return;
  const labelByPage = {
    compliance: ['Change compliance setup', 'Applicability, requirements, recurrence, and ownership.'],
    inspections: ['Change inspection setup', 'Templates and schedules. Daily inspection work stays in Safety Work.'],
    incidents: ['Change recordkeeping setup', 'OSHA recordkeeping settings and administrative details.'],
    'work-planning': ['Change high-risk work setup', 'JSA templates and permit configuration.'],
    emergency: ['Change emergency setup', 'Plans, contacts, muster points, and drill scheduling.'],
    assets: ['Add or update equipment', 'Equipment master data and program settings.'],
    chemicals: ['Add or update chemical records', 'Inventory, SDS, storage, and HazCom setup.'],
    contractors: ['Add or update contractor setup', 'Company, worker, orientation, and access setup.'],
    environmental: ['Change environmental / DOT setup', 'Programs, applicability, recurrence, and evidence rules.'],
    facilities: ['Add or update a facility', 'Locations used to scope people and safety work.']
  };
  const label = labelByPage[state.page] || ['Change setup', 'Open only when configuration needs to change.'];
  const forms = [...document.querySelectorAll('.content > .panel > form, .content > section.panel > form')];
  forms.forEach((form) => {
    if (form.closest('details') || form.dataset.workflowWrapped === '1') return;
    form.dataset.workflowWrapped = '1';
    const details = document.createElement('details');
    details.className = 'workflow-config-drawer inline-config-drawer';
    const summary = document.createElement('summary');
    summary.innerHTML = `<span><strong>${escapeHtml(label[0])}</strong><small>${escapeHtml(label[1])}</small></span><b>Open</b>`;
    const body = document.createElement('div');
    body.className = 'workflow-config-body';
    const parent = form.parentNode;
    parent.insertBefore(details, form);
    details.appendChild(summary);
    details.appendChild(body);
    body.appendChild(form);
  });
}


const RECORD_ACTION_DRAWERS = {
  'asset-edit-form': ['Equipment details', 'Identity, lifecycle status, inspection cadence, and safety notes.'],
  'asset-inspection-form': ['Record an equipment inspection', 'Use this when the equipment was physically inspected. Findings automatically create corrective work.'],
  'asset-maintenance-form': ['Record maintenance performed', 'Document the work completed and the next service date.'],
  'chemical-edit-form': ['Chemical details', 'Product identity, approved safety guidance, training linkage, and lifecycle status.'],
  'chemical-review-form': ['Complete HazCom review', 'Review the current SDS and document the safety decision.'],
  'chemical-sds-form': ['Upload a new SDS revision', 'Preserve the old revision and reopen the HazCom review when the supplier SDS changes.']
};

function enhanceRecordActionForms() {
  if (!state.modal) return;
  for (const [formId, copy] of Object.entries(RECORD_ACTION_DRAWERS)) {
    const form = document.getElementById(formId);
    if (!form || form.dataset.actionDrawer === '1') continue;
    const section = form.closest('section.task-section');
    if (!section || section.dataset.actionDrawer === '1') continue;
    form.dataset.actionDrawer = '1';
    section.dataset.actionDrawer = '1';
    const details = document.createElement('details');
    details.className = 'record-action-drawer';
    const summary = document.createElement('summary');
    summary.innerHTML = `<span><strong>${escapeHtml(copy[0])}</strong><small>${escapeHtml(copy[1])}</small></span><b>Open</b>`;
    const body = document.createElement('div');
    body.className = 'record-action-drawer-body';
    const heading = [...section.children].find((node) => /^H[1-6]$/.test(node.tagName || ''));
    if (heading) heading.remove();
    while (section.firstChild) body.appendChild(section.firstChild);
    details.appendChild(summary);
    details.appendChild(body);
    section.replaceWith(details);
  }
}

function bindShell() {
  document.querySelectorAll('[data-page]').forEach((button) => {
    button.addEventListener('click', () => loadPage(button.dataset.page));
  });
  document.querySelector('[data-parent-page]')?.addEventListener('click', (event) => loadPage(event.currentTarget.dataset.parentPage));
  document.querySelector('[data-view-as-stop]')?.addEventListener('click', stopViewAs);
  document.querySelector('[data-view-as-training]')?.addEventListener('click', () => loadPage('training'));
  document.querySelectorAll('[data-quick-action]').forEach((button) => button.addEventListener('click', () => runQuickAction(button.dataset.quickAction)));
  document.querySelector('#org-select')?.addEventListener('change', async (event) => {
    state.activeOrgId = event.target.value;
    localStorage.setItem('safety.activeOrgId', state.activeOrgId);
    offlineClient.setOrganization(state.activeOrgId);
    state.data = {};
    state.page = 'dashboard';
    await loadPage('dashboard');
  });
  document.querySelector('#mobile-menu')?.addEventListener('click', () => {
    if (window.innerWidth <= 980) {
      state.mobileOpen = !state.mobileOpen;
    } else {
      state.sidebarCollapsed = !state.sidebarCollapsed;
      localStorage.setItem('safety.sidebarCollapsed', state.sidebarCollapsed ? '1' : '0');
    }
    render();
  });
  document.querySelector('#sidebar-close')?.addEventListener('click', () => {
    if (window.innerWidth <= 980) {
      state.mobileOpen = false;
    } else {
      state.sidebarCollapsed = true;
      localStorage.setItem('safety.sidebarCollapsed', '1');
    }
    render();
  });
  document.querySelector('#sidebar-overlay')?.addEventListener('click', () => {
    state.mobileOpen = false;
    render();
  });
  document.querySelectorAll('[data-close-modal]').forEach((button) => button.addEventListener('click', closeModal));
  const backdrop = document.querySelector('.modal-backdrop');
  let pressedOutside = false; // Dragging a text selection out of the popup is not a click outside it.
  backdrop?.addEventListener('pointerdown', (event) => { pressedOutside = event.target === backdrop; });
  backdrop?.addEventListener('click', (event) => { if (event.target === backdrop && pressedOutside) closeModal(); });
  watchPopupForms();
  bindTrainingModals();
  stopOldFileViews();
  enhanceEmptyStates();
  enhanceProgramConfigurationForms();
  enhanceRecordActionForms();
  bindAssistantWidget();
}

async function loadPage(page, { historyMode = 'auto' } = {}) {
  const implementationPages = new Set(['pilot','pilot-operations','acceptance','pilot-deployment','customer-onboarding']);
  const internalAdminPages = new Set(['organization','notifications','integrations','security','audit']);
  if (implementationPages.has(page)) page = 'dashboard';
  if (internalAdminPages.has(page)) page = 'settings';
  if (page === 'people-training' && !navItems().some((item) => item.id === page)) page = 'training';
  if (!navItems().some((item) => item.id === page) && !['programs','settings'].includes(page)) page = 'dashboard';
  if (page === 'assistant') {
    state.assistantOpen = true;
    await ensureAssistantWidgetData();
    render();
    return;
  }
  if (state.taking) {
    const { player } = state.taking;
    state.taking = null;
    await player.leave();
  }
  if (state.viewAs && page === 'account') { setFlash('error', `Account settings are private to ${state.viewAs.name}.`); return; }
  syncPageHistory(page, historyMode);
  state.page = page;
  state.mobileOpen = false;
  state.flash = null;
  state.modal = null;
  try {
    if (page === 'dashboard') state.data.dashboard = await api('/api/dashboard');
    if (page === 'safety-work') {
      const requests = [
        can('tasks.view') ? api('/api/tasks') : Promise.resolve({ tasks: [] }),
        can('reports.view') ? api('/api/reports') : Promise.resolve({ reports: [] }),
        can('corrective.view') ? api('/api/corrective-actions') : Promise.resolve({ correctiveActions: [] }),
        can('incidents.view') ? api('/api/incidents') : Promise.resolve({ incidents: [] }),
        can('inspections.view') ? api('/api/inspections') : Promise.resolve({ templates: [], schedules: [], runs: [], facilities: [], assignees: [], summary: {} }),
        can('jsa.view') ? api('/api/jsas') : Promise.resolve({ templates: [], runs: [] }),
        can('permits.view') ? api('/api/permits') : Promise.resolve({ permits: [] }),
        can('emergency.view') ? api('/api/emergency') : Promise.resolve({ plans: [], contacts: [], musterPoints: [], schedules: [], drills: [] }),
        can('compliance.view') ? api('/api/compliance') : Promise.resolve({ instances: [], requirements: [], profiles: [], summary: {} }),
        api('/api/facilities'),
        (can('tasks.create') || can('corrective.create') || can('corrective.manage') || can('incidents.create') || can('incidents.investigate') || can('jsa.manage') || can('permits.request') || can('permits.manage') || can('emergency.manage') || can('emergency.perform')) ? api('/api/task-assignees') : Promise.resolve({ assignees: [] })
      ];
      const [tasksResult,reportsResult,correctiveResult,incidentsResult,inspectionsResult,jsaResult,permitsResult,emergencyResult,complianceResult,facilitiesResult,peopleResult] = await Promise.all(requests);
      state.data.safetyWork = {
        tasks: tasksResult.tasks || [],
        reports: reportsResult.reports || [],
        correctiveActions: correctiveResult.correctiveActions || [],
        incidents: incidentsResult.incidents || [],
        inspections: inspectionsResult,
        jsas: jsaResult,
        permits: permitsResult.permits || [],
        emergency: emergencyResult,
        compliance: complianceResult
      };
      state.data.inspections = inspectionsResult;
      state.data.jsas = jsaResult;
      state.data.permits = permitsResult.permits || [];
      state.data.emergency = emergencyResult;
      state.data.compliance = complianceResult;
      state.data.facilities = facilitiesResult.facilities || inspectionsResult.facilities || [];
      state.data.taskAssignees = peopleResult.assignees || [];
      state.data.correctiveAssignees = peopleResult.assignees || [];
      state.data.incidentAssignees = peopleResult.assignees || [];
      state.data.workPeople = peopleResult.assignees || [];
      state.data.emergencyPeople = peopleResult.assignees || [];
    }
    if (page === 'people-training') {
      const [, facilities] = await Promise.all([refreshPeople(), api('/api/facilities')]);
      state.data.facilities = facilities.facilities;
    }
    if (page === 'reports') {
      if (!can('reports.view')) return loadPage('dashboard');
      const requests = [api('/api/reports'), api('/api/facilities'), api('/api/organization')];
      if (can('reports.manage')) requests.push(api('/api/task-assignees'));
      const results = await Promise.all(requests);
      state.data.reports = results[0].reports;
      state.data.facilities = results[1].facilities;
      state.data.organization = results[2].organization;
      state.data.reportAssignees = can('reports.manage') ? results[3].assignees : [];
    }
    if (page === 'corrective') {
      if (!can('corrective.view')) return loadPage('dashboard');
      const requests = [api('/api/corrective-actions'), api('/api/facilities')];
      if (can('corrective.create') || can('corrective.manage')) requests.push(api('/api/task-assignees'));
      const results = await Promise.all(requests);
      state.data.correctiveActions = results[0].correctiveActions;
      state.data.facilities = results[1].facilities;
      state.data.correctiveAssignees = (can('corrective.create') || can('corrective.manage')) ? results[2].assignees : [];
    }
    if (page === 'compliance') {
      if (!can('compliance.view')) return loadPage('dashboard');
      state.data.compliance = await api('/api/compliance');
    }
    if (page === 'training-settings') await loadTrainingLists();
    if (page === 'training') {
      if (!can('training.view')) return loadPage('dashboard');
      const requests = [api('/api/training'), api('/api/facilities')];
      const results = await Promise.all(requests);
      state.data.training = results[0];
      state.data.facilities = results[1].facilities;
    }
    if (page === 'documents') {
      if (!can('documents.view')) return loadPage('dashboard');
      const requests = [api('/api/documents'), api('/api/facilities')];
      if (can('documents.manage')) { requests.push(api('/api/task-assignees')); requests.push(api('/api/training')); }
      const results = await Promise.all(requests);
      state.data.documents = results[0];
      state.data.facilities = results[1].facilities;
      state.data.documentAssignees = can('documents.manage') ? results[2].assignees : [];
      state.data.documentTraining = can('documents.manage') ? results[3] : null;
    }
    if (page === 'inspections') {
      if (!can('inspections.view')) return loadPage('dashboard');
      state.data.inspections = await api('/api/inspections');
    }
    if (page === 'incidents') {
      if (!can('incidents.view')) return loadPage('dashboard');
      const requests = [api('/api/incidents'), api('/api/facilities')];
      if (can('incidents.create') || can('incidents.investigate')) requests.push(api('/api/task-assignees'));
      const results = await Promise.all(requests);
      state.data.incidents = results[0].incidents;
      state.data.facilities = results[1].facilities;
      state.data.incidentAssignees = (can('incidents.create') || can('incidents.investigate')) ? results[2].assignees : [];
    }
    if (page === 'assets') {
      if (!can('assets.view')) return loadPage('dashboard');
      const requests = [api('/api/assets'), api('/api/facilities')];
      if (can('assets.manage') || can('assets.authorize') || can('assets.inspect') || can('assets.maintain')) requests.push(api('/api/task-assignees'));
      const results = await Promise.all(requests);
      state.data.assets = results[0].assets;
      state.data.facilities = results[1].facilities;
      state.data.assetPeople = (can('assets.manage') || can('assets.authorize') || can('assets.inspect') || can('assets.maintain')) ? results[2].assignees : [];
    }
    if (page === 'chemicals') {
      if (!can('chemicals.view')) return loadPage('dashboard');
      const requests = [api('/api/chemicals'), api('/api/facilities')];
      if (can('chemicals.manage') || can('chemicals.review')) { requests.push(api('/api/task-assignees')); requests.push(api('/api/training')); }
      const results = await Promise.all(requests);
      state.data.chemicals = results[0].chemicals;
      state.data.facilities = results[1].facilities;
      state.data.chemicalPeople = (can('chemicals.manage') || can('chemicals.review')) ? results[2].assignees : [];
      state.data.chemicalTraining = (can('chemicals.manage') || can('chemicals.review')) ? results[3] : null;
    }
    if (page === 'work-planning') {
      if (!can('jsa.view') && !can('permits.view')) return loadPage('dashboard');
      const requests = [api('/api/facilities')];
      if (can('jsa.view')) requests.push(api('/api/jsas')); else requests.push(Promise.resolve({ templates: [], runs: [] }));
      if (can('permits.view')) requests.push(api('/api/permits')); else requests.push(Promise.resolve({ permits: [] }));
      if (can('jsa.manage') || can('permits.request') || can('permits.manage')) requests.push(api('/api/task-assignees')); else requests.push(Promise.resolve({ assignees: [] }));
      const results = await Promise.all(requests);
      state.data.facilities = results[0].facilities;
      state.data.jsas = results[1];
      state.data.permits = results[2].permits || [];
      state.data.workPeople = results[3].assignees || [];
    }
    if (page === 'emergency') {
      if (!can('emergency.view')) return loadPage('dashboard');
      const requests = [api('/api/emergency'), api('/api/facilities')];
      if (can('emergency.manage') || can('emergency.perform')) requests.push(api('/api/task-assignees')); else requests.push(Promise.resolve({ assignees: [] }));
      const results = await Promise.all(requests);
      state.data.emergency = results[0];
      state.data.facilities = results[1].facilities;
      state.data.emergencyPeople = results[2].assignees || [];
    }
    if (page === 'contractors') {
      if (!can('contractors.view') && !can('visitors.view')) return loadPage('dashboard');
      const requests = [api('/api/contractors')];
      if (can('contractors.manage') || can('contractors.access') || can('visitors.manage')) requests.push(api('/api/task-assignees')); else requests.push(Promise.resolve({ assignees: [] }));
      const results = await Promise.all(requests);
      state.data.contractors = results[0];
      state.data.facilities = results[0].facilities || [];
      state.data.contractorPeople = results[1].assignees || [];
    }
    if (page === 'environmental') {
      if (!can('environmental.view')) return loadPage('dashboard');
      const requests = [api('/api/environmental')];
      if (can('environmental.manage') || can('environmental.work')) requests.push(api('/api/task-assignees')); else requests.push(Promise.resolve({ assignees: [] }));
      const results = await Promise.all(requests);
      state.data.environmental = results[0];
      state.data.facilities = results[0].facilities || [];
      state.data.environmentalPeople = results[1].assignees || [];
    }
    if (page === 'assistant') {
      if (!can('assistant.use')) return loadPage('dashboard');
      const [assistant, facilities] = await Promise.all([api('/api/assistant/conversations'), api('/api/facilities')]);
      state.data.assistant = assistant;
      state.data.assistantFacilities = facilities.facilities || [];
      if (state.data.assistantConversationId) {
        try { state.data.assistantConversation = await api(`/api/assistant/conversations/${encodeURIComponent(state.data.assistantConversationId)}`); }
        catch { state.data.assistantConversationId = null; state.data.assistantConversation = null; }
      }
    }
    if (page === 'analytics') {
      if (!can('analytics.view')) return loadPage('dashboard');
      const filters = state.data.analyticsFilters || { days: 365, facilityId: '' };
      const query = new URLSearchParams({ days: String(filters.days || 365) });
      if (filters.facilityId) query.set('facilityId', filters.facilityId);
      const [analytics, facilities] = await Promise.all([api(`/api/analytics?${query}`), api('/api/facilities')]);
      state.data.analytics = analytics.analytics;
      state.data.analyticsFacilities = facilities.facilities || [];
    }
    if (page === 'integrations') {
      if (!can('integrations.view')) return loadPage('dashboard');
      const [integrations, facilities] = await Promise.all([api('/api/integrations'), api('/api/facilities')]);
      state.data.integrations = integrations;
      state.data.facilities = facilities.facilities || [];
    }
    if (page === 'security') {
      if (!can('security.view')) return loadPage('dashboard');
      const [security, operations] = await Promise.all([api('/api/security'), api('/api/security/operations')]);
      state.data.security = security;
      state.data.operations = operations;
    }
    if (page === 'notifications') {
      if (!can('notifications.view')) return loadPage('dashboard');
      state.data.notifications = await api('/api/notifications');
    }
    if (page === 'pilot') {
      if (!can('pilot.view')) return loadPage('dashboard');
      state.data.pilot = await api('/api/pilot');
    }
    if (page === 'pilot-operations') {
      if (!can('pilot.ops.view')) return loadPage('dashboard');
      state.data.pilotOperations = await api('/api/pilot/operations');
    }
    if (page === 'acceptance') {
      if (!can('pilot.ops.view')) return loadPage('dashboard');
      state.data.acceptance = await api('/api/pilot/acceptance');
    }
    if (page === 'pilot-deployment') {
      if (!can('pilot.ops.view')) return loadPage('dashboard');
      state.data.pilotDeployment = await api('/api/pilot/deployment');
    }
    if (page === 'customer-onboarding') {
      if (!can('pilot.ops.view')) return loadPage('dashboard');
      state.data.customerOnboarding = await api('/api/pilot/onboarding');
    }
    if (page === 'account') state.data.mySecurity = await api('/api/security/me');
    if (page === 'tasks') {
      if (!can('tasks.view')) return loadPage('dashboard');
      const requests = [api('/api/tasks'), api('/api/facilities')];
      if (can('tasks.create')) requests.push(api('/api/task-assignees'));
      const results = await Promise.all(requests);
      state.data.tasks = results[0].tasks;
      state.data.facilities = results[1].facilities;
      state.data.taskAssignees = can('tasks.create') ? results[2].assignees : [];
    }
    if (page === 'facilities') state.data.facilities = (await api('/api/facilities')).facilities;
    if (page === 'employee-sync') await loadEmployeeSync();
    if (page === 'employee-review') await loadEmployeeReviews();
    if (page === 'role-rules') await loadRoleRules();
    if (page === 'import-history') await loadImportHistory({ fresh: true });
    if (page === 'people') {
      if (!can('members.view') && !can('training.manage')) return loadPage('dashboard');
      await refreshPeople();
    }
    if (page === 'organization') {
      if (!can('organization.manage')) return loadPage('dashboard');
      state.data.organization = (await api('/api/organization')).organization;
    }
    if (page === 'audit') {
      if (!can('audit.view')) return loadPage('dashboard');
      state.data.audit = (await api('/api/audit')).events;
    }
    render();
  } catch (err) {
    if (err.status === 401) {
      renderAuth('login', 'Your session expired. Please sign in again.');
      return;
    }
    state.flash = { type: 'error', message: err.message };
    render();
  }
}

function render() {
  if (!state.me?.authenticated) return renderAuth('login');
  if (state.taking) return renderTaking();
  if (state.page === 'dashboard') return renderDashboard();
  if (state.page === 'safety-work') return renderSafetyWork();
  if (state.page === 'people-training') return renderPeopleTraining();
  if (state.page === 'programs') return renderPrograms();
  if (state.page === 'settings') return renderSettings();
  if (state.page === 'reports') return renderReports();
  if (state.page === 'corrective') return renderCorrectiveActions();
  if (state.page === 'compliance') return renderCompliance();
  if (state.page === 'training') return renderTraining();
  if (state.page === 'training-settings') return renderTrainingSettings();
  if (state.page === 'documents') return renderDocuments();
  if (state.page === 'inspections') return renderInspections();
  if (state.page === 'incidents') return renderIncidents();
  if (state.page === 'assets') return renderAssets();
  if (state.page === 'chemicals') return renderChemicals();
  if (state.page === 'work-planning') return renderWorkPlanning();
  if (state.page === 'emergency') return renderEmergency();
  if (state.page === 'contractors') return renderContractors();
  if (state.page === 'environmental') return renderEnvironmental();
  if (state.page === 'assistant') return renderAssistant();
  if (state.page === 'analytics') return renderAnalytics();
  if (state.page === 'integrations') return renderIntegrations();
  if (state.page === 'security') return renderSecurity();
  if (state.page === 'notifications') return renderNotificationsAutomation();
  if (state.page === 'pilot') return renderPilotReadiness();
  if (state.page === 'pilot-operations') return renderPilotOperations();
  if (state.page === 'acceptance') return renderManufacturerAcceptance();
  if (state.page === 'pilot-deployment') return renderPilotDeployment();
  if (state.page === 'customer-onboarding') return renderCustomerOnboarding();
  if (state.page === 'tasks') return renderTasks();
  if (state.page === 'facilities') return renderFacilities();
  if (state.page === 'people') return renderPeople();
  if (state.page === 'employee-sync') return renderEmployeeSync();
  if (state.page === 'employee-review') return renderEmployeeReviews();
  if (state.page === 'import-history') return renderImportHistory();
  if (state.page === 'role-rules') return renderRoleRules();
  if (state.page === 'organization') return renderOrganization();
  if (state.page === 'audit') return renderAudit();
  if (state.page === 'account') return renderAccount();
  return renderDashboard();
}

function taskPriorityBadge(priority) {
  const cls = priority === 'CRITICAL' ? 'red' : priority === 'HIGH' ? 'amber' : priority === 'LOW' ? 'green' : '';
  return `<span class="badge ${cls}">${escapeHtml(TASK_PRIORITY_LABELS[priority] || priority)}</span>`;
}

function taskStatusBadge(status, overdue = false) {
  if (overdue) return '<span class="badge red">Overdue</span>';
  const cls = status === 'VERIFIED' ? 'green' : status === 'COMPLETED' ? 'amber' : status === 'CANCELLED' ? 'red' : '';
  return `<span class="badge ${cls}">${escapeHtml(TASK_STATUS_LABELS[status] || status)}</span>`;
}

function safetyWorkNextStep(type, status, record = {}) {
  if (type === 'REPORT') {
    if (status === 'RECEIVED') return 'Review the concern and rate the risk';
    if (status === 'UNDER_REVIEW') return 'Assign the needed follow-up';
    if (status === 'ACTION_ASSIGNED') return 'Track the fix to completion';
    return 'Review status';
  }
  if (type === 'CORRECTIVE') {
    if (status === 'OPEN') return 'Make safe now and assign the permanent fix';
    if (status === 'IN_PROGRESS') return 'Finish the permanent fix and add evidence';
    if (status === 'READY_FOR_VERIFICATION') return 'Verify the fix before closure';
    return 'Review corrective action';
  }
  if (type === 'INSPECTION') {
    if (status === 'SCHEDULED') return 'Complete the checklist';
    if (status === 'IN_PROGRESS') return 'Finish unanswered checklist items';
    if (status === 'SUBMITTED') return 'Verify the inspection and findings';
    return 'Review inspection';
  }
  if (type === 'INCIDENT') {
    if (status === 'DRAFT' || status === 'UNDER_INVESTIGATION') return 'Document causes and follow-up';
    if (status === 'RECORDABILITY_REVIEW') return 'Complete recordability review';
    return 'Review incident';
  }
  if (type === 'COMPLIANCE') {
    if (status === 'PENDING') return 'Complete the required work or start it';
    if (status === 'IN_PROGRESS') return 'Finish the work and attach evidence';
    if (status === 'COMPLETED') return 'Verify the evidence before closure';
    return 'Review compliance work';
  }
  if (type === 'PERMIT') {
    if (status === 'REQUESTED' || status === 'UNDER_REVIEW') return 'Review controls before authorization';
    if (status === 'APPROVED') return 'Confirm readiness and activate the permit';
    if (status === 'ACTIVE') return 'Close the permit when work is finished';
    return 'Review permit';
  }
  if (type === 'JSA') {
    if (status === 'DRAFT') return 'Finish hazards and controls';
    if (status === 'READY') return record.unacknowledgedCount ? 'Collect worker acknowledgments' : 'Start the planned work';
    if (status === 'ACTIVE') return 'Complete and close the work record';
    return 'Review JSA/JHA';
  }
  if (type === 'DRILL') {
    if (status === 'SCHEDULED') return 'Run the drill and account for participants';
    if (status === 'IN_PROGRESS') return record.missingCount ? 'Resolve missing participants' : 'Finish the drill';
    if (status === 'COMPLETED') return 'Verify the drill record and findings';
    return 'Review drill';
  }
  return 'Complete the assigned follow-up';
}

function safetyWorkItemHtml(item) {
  const danger = item.overdue || item.critical;
  return `<button type="button" class="work-queue-item ${danger ? 'work-queue-danger' : ''}" ${item.attr}>
    <span class="work-kind">${escapeHtml(item.kind)}</span>
    <span class="work-main"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.meta)}</small></span>
    <span class="work-next"><small>Next</small><strong>${escapeHtml(item.next)}</strong></span>
    <span class="work-state">${item.badge}</span>
  </button>`;
}

function renderSafetyWork() {
  const data = state.data.safetyWork;
  if (!data) return shell('<div class="loading"><div class="spinner"></div></div>');

  const tasks = data.tasks || [];
  const reports = data.reports || [];
  const corrective = data.correctiveActions || [];
  const incidents = data.incidents || [];
  const inspectionRuns = data.inspections?.runs || [];
  const permits = data.permits || [];
  const jsaRuns = data.jsas?.runs || [];
  const drills = data.emergency?.drills || [];
  const complianceInstances = data.compliance?.instances || [];
  const items = [];

  if (can('reports.view')) reports.filter((r) => !['VERIFIED','CLOSED','CORRECTED'].includes(r.status)).forEach((r) => items.push({
    kind:'Concern', title:(r.description || REPORT_TYPE_LABELS[r.reportType] || 'Safety concern').slice(0,110),
    meta:[r.publicId, REPORT_TYPE_LABELS[r.reportType] || r.reportType, r.facilityName || r.locationText || 'Location not specified', r.riskLevel && r.riskLevel !== 'UNASSESSED' ? `${REPORT_RISK_LABELS[r.riskLevel] || r.riskLevel} risk` : 'Risk not rated'].filter(Boolean).join(' · '),
    next:safetyWorkNextStep('REPORT',r.status,r), badge:reportStatusBadge(r.status), overdue:false, critical:['HIGH','CRITICAL'].includes(r.riskLevel), score:r.status==='RECEIVED'?0:['CRITICAL','HIGH'].includes(r.riskLevel)?1:5,
    attr:`data-work-report="${escapeHtml(r.id)}"`
  }));

  if (can('inspections.view')) inspectionRuns.filter((r)=>!['VERIFIED','CANCELLED'].includes(r.status)).forEach((r)=>items.push({
    kind:'Inspection', title:r.templateName || 'Inspection', meta:[r.facilityName || 'Facility', r.dueDate ? `Due ${formatDate(r.dueDate)}` : 'No due date', r.findingCount ? `${r.findingCount} finding${r.findingCount===1?'':'s'}` : 'No findings recorded'].join(' · '),
    next:safetyWorkNextStep('INSPECTION',r.status,r), badge:inspectionStatusBadge(r.status,r.overdue), overdue:Boolean(r.overdue), critical:false, score:r.overdue?0:r.status==='SUBMITTED'?1:3,
    attr:`data-work-inspection="${escapeHtml(r.id)}"`
  }));

  if (can('incidents.view')) incidents.filter((r)=>r.status!=='CLOSED').forEach((r)=>items.push({
    kind:'Incident', title:`${r.publicId} · ${r.title}`, meta:[r.facilityName || 'Facility', INCIDENT_TYPE_LABELS[r.incidentType] || r.incidentType, r.occurredAt ? `Occurred ${formatDate(r.occurredAt,true)}` : ''].filter(Boolean).join(' · '),
    next:safetyWorkNextStep('INCIDENT',r.status,r), badge:incidentStatusBadge(r.status), overdue:false, critical:r.severeReportingStatus==='PENDING_REVIEW', score:r.severeReportingStatus==='PENDING_REVIEW'?0:r.status==='RECORDABILITY_REVIEW'?1:4,
    attr:`data-work-incident="${escapeHtml(r.id)}"`
  }));

  if (can('corrective.view')) corrective.filter((a)=>!['VERIFIED','CLOSED','CANCELLED'].includes(a.status)).forEach((a)=>items.push({
    kind:'Corrective action', title:`${a.publicId} · ${a.title}`, meta:[a.facilityName || 'Organization-wide', a.assignedToName || 'Unassigned', a.targetDate ? `Target ${formatDate(a.targetDate)}` : 'No target date'].join(' · '),
    next:safetyWorkNextStep('CORRECTIVE',a.status,a), badge:correctiveStatusBadge(a.status,a.overdue), overdue:Boolean(a.overdue), critical:a.priority==='CRITICAL', score:a.overdue?0:a.status==='READY_FOR_VERIFICATION'?1:4,
    attr:`data-work-corrective="${escapeHtml(a.id)}"`
  }));

  if (can('compliance.view')) complianceInstances.filter((i)=>!['VERIFIED','SKIPPED'].includes(i.status)).forEach((i)=>items.push({
    kind:'Compliance', title:`${i.citation || 'Requirement'} · ${i.title}`, meta:[i.facilityName || 'Facility', i.assignedToName || 'Unassigned', i.dueDate ? `Due ${formatDate(i.dueDate)}` : 'No due date'].join(' · '),
    next:safetyWorkNextStep('COMPLIANCE',i.status,i), badge:complianceStatusBadge(i.status,i.overdue), overdue:Boolean(i.overdue), critical:false, score:i.overdue?0:i.status==='COMPLETED'?1:5,
    attr:`data-work-compliance="${escapeHtml(i.id)}"`
  }));

  if (can('permits.view')) permits.filter((p)=>!['CLOSED','CANCELLED'].includes(p.status)).forEach((p)=>items.push({
    kind:'Work permit', title:`${p.publicId} · ${p.title}`, meta:[p.facilityName || 'Facility', PERMIT_TYPE_LABELS[p.permitType] || p.permitType, p.responsibleName || 'Unassigned'].join(' · '),
    next:safetyWorkNextStep('PERMIT',p.status,p), badge:`<span class="badge ${p.expired?'red':p.status==='ACTIVE'?'green':p.status==='UNDER_REVIEW'?'amber':''}">${escapeHtml(p.expired?'Expired':PERMIT_STATUS_LABELS[p.status] || p.status)}</span>`, overdue:Boolean(p.expired), critical:Boolean(p.blockedChecklistCount), score:p.expired||p.blockedChecklistCount?0:p.status==='UNDER_REVIEW'?1:5,
    attr:`data-work-permit="${escapeHtml(p.id)}"`
  }));

  if (can('jsa.view')) jsaRuns.filter((r)=>!['COMPLETED','CANCELLED'].includes(r.status)).forEach((r)=>items.push({
    kind:'JSA / JHA', title:`${r.publicId} · ${r.title}`, meta:[r.facilityName || 'Facility', r.supervisorName || 'No supervisor', r.unacknowledgedCount ? `${r.unacknowledgedCount} acknowledgment${r.unacknowledgedCount===1?'':'s'} waiting` : 'Acknowledgments current'].join(' · '),
    next:safetyWorkNextStep('JSA',r.status,r), badge:`<span class="badge ${r.status==='ACTIVE'?'green':r.unacknowledgedCount?'amber':''}">${escapeHtml(JSA_RUN_STATUS_LABELS[r.status] || r.status)}</span>`, overdue:false, critical:false, score:r.unacknowledgedCount?2:6,
    attr:`data-work-jsa="${escapeHtml(r.id)}"`
  }));

  if (can('emergency.view')) drills.filter((d)=>!['VERIFIED','CANCELLED'].includes(d.status)).forEach((d)=>items.push({
    kind:'Emergency drill', title:`${d.publicId} · ${d.title}`, meta:[d.facilityName || 'Facility', d.scheduledDate ? `Scheduled ${formatDate(d.scheduledDate)}` : '', d.missingCount ? `${d.missingCount} missing` : `${d.accountedCount || 0}/${d.participantCount || 0} accounted`].filter(Boolean).join(' · '),
    next:safetyWorkNextStep('DRILL',d.status,d), badge:emergencyStatusBadge(d.status,d.overdue), overdue:Boolean(d.overdue), critical:Boolean(d.missingCount), score:d.missingCount||d.overdue?0:d.status==='COMPLETED'?1:6,
    attr:`data-work-drill="${escapeHtml(d.id)}"`
  }));

  if (can('tasks.view')) tasks.filter((t)=>!t.sourceType && !['VERIFIED','CANCELLED'].includes(t.status)).forEach((t)=>items.push({
    kind:'Other follow-up', title:t.title, meta:[t.facilityName || 'Organization-wide', t.assignedToName || 'Unassigned', t.dueDate ? `Due ${formatDate(t.dueDate)}` : 'No due date'].join(' · '),
    next:safetyWorkNextStep('TASK',t.status,t), badge:taskStatusBadge(t.status,t.overdue), overdue:Boolean(t.overdue), critical:t.priority==='CRITICAL', score:t.overdue?0:7,
    attr:`data-work-task="${escapeHtml(t.id)}"`
  }));

  items.sort((a,b)=>a.score-b.score || Number(Boolean(b.critical))-Number(Boolean(a.critical)) || Number(Boolean(b.overdue))-Number(Boolean(a.overdue)) || a.title.localeCompare(b.title));

  shell(`
    <div class="simple-page-head">
      <div><span class="workflow-eyebrow">Review → Act → Verify → Close</span><h2>Safety Work</h2><p>One queue for concerns, inspections, incidents, corrective actions, compliance work, permits, JSA/JHA, drills, and other follow-up.</p></div>
      <div class="page-actions"><button class="secondary" type="button" data-work-programs>Program setup</button></div>
    </div>

    <section class="panel work-queue-panel">
      <div class="panel-head"><div><h3>What needs action</h3><p class="muted">Highest-risk, overdue, review, and verification work is first. Every row tells you the next step.</p></div><span class="badge">${items.length} open</span></div>
      ${items.length ? `<div class="work-queue">${items.slice(0,50).map(safetyWorkItemHtml).join('')}</div>` : `<div class="empty compact"><strong>No safety work is waiting right now.</strong><span>New reports, scheduled work, findings, and required follow-up will appear here automatically.</span></div>`}
    </section>
  `);

  document.querySelectorAll('[data-work-action]').forEach((button)=>button.addEventListener('click',()=>runQuickAction(button.dataset.workAction)));
  document.querySelector('[data-work-programs]')?.addEventListener('click',()=>loadPage('programs'));
  document.querySelectorAll('[data-work-report]').forEach((button)=>button.addEventListener('click',()=>openReportDetailModal(button.dataset.workReport)));
  document.querySelectorAll('[data-work-corrective]').forEach((button)=>button.addEventListener('click',()=>openCorrectiveDetailModal(button.dataset.workCorrective)));
  document.querySelectorAll('[data-work-inspection]').forEach((button)=>button.addEventListener('click',()=>openInspectionRunModal(button.dataset.workInspection)));
  document.querySelectorAll('[data-work-incident]').forEach((button)=>button.addEventListener('click',()=>openIncidentDetailModal(button.dataset.workIncident)));
  document.querySelectorAll('[data-work-compliance]').forEach((button)=>button.addEventListener('click',()=>openComplianceInstanceModal(button.dataset.workCompliance)));
  document.querySelectorAll('[data-work-permit]').forEach((button)=>button.addEventListener('click',()=>openPermitDetailModal(button.dataset.workPermit)));
  document.querySelectorAll('[data-work-jsa]').forEach((button)=>button.addEventListener('click',()=>openJsaRunDetailModal(button.dataset.workJsa)));
  document.querySelectorAll('[data-work-drill]').forEach((button)=>button.addEventListener('click',()=>openEmergencyDrillDetailModal(button.dataset.workDrill)));
  document.querySelectorAll('[data-work-task]').forEach((button)=>button.addEventListener('click',()=>openTaskDetailModal(button.dataset.workTask)));
}

function renderPeopleTraining() {
  const t = state.data.training;
  if (!t) return shell('<div class="loading"><div class="spinner"></div></div>');
  const summary = t.summary || {}, manage = can('training.manage');
  const people = (state.data.people || []).filter((p) => p.status !== 'REMOVED');
  // What someone has to act on: overdue first, then completions to approve, then the rest by due date.
  const urgency = (a) => (a.overdue ? 0 : a.status === 'COMPLETED' ? 1 : 2);
  const attention = (t.assignments || []).filter((a) => !['VERIFIED', 'WAIVED', 'EXPIRED'].includes(a.status)).sort((a, b) => urgency(a) - urgency(b) || String(a.dueDate || '9').localeCompare(String(b.dueDate || '9'))).slice(0, 7);
  const metric = (page, label, value, danger = false) => `<button type="button" data-page="${page}"><span>${label}</span><strong class="${danger && value ? 'danger-text' : ''}">${value}</strong></button>`;
  shell(`
    <div class="simple-page-head"><div><h2>People & Training</h2></div><div class="page-actions">${manage ? '<button class="secondary" type="button" data-people-action="training">Assign training</button><button class="primary" type="button" data-people-action="invite">Add employee</button>' : ''}</div></div>
    ${reviewBannerMarkup()}
    <div class="hub-metrics">${metric('people', 'People', people.length)}${can('training.view') ? `${metric('training', 'Open training', Number(summary.open || 0))}${metric('training', 'Overdue', Number(summary.overdue || 0), true)}${metric('training', 'Expiring in 30 days', Number(summary.expiringNext30Days || 0) + Number(summary.certificationsExpiringNext30Days || 0))}` : ''}</div>
    ${manage ? `<section class="panel" id="training-programs"><div class="panel-head"><h3>Training programs</h3><button class="primary" type="button" id="training-new-course">Create training</button></div>${trainingCourseTable(t.courses || [])}</section>` : ''}
    ${can('training.view') ? `<section class="panel"><div class="panel-head"><h3>Needs attention</h3><button class="ghost" type="button" data-page="training">All training records</button></div>${trainingAssignmentTable(attention)}</section>` : ''}`);

  document.querySelectorAll('[data-people-action]').forEach((button) => button.addEventListener('click', () => runQuickAction(button.dataset.peopleAction)));
  document.querySelector('#training-new-course')?.addEventListener('click', () => openTrainingCourseModal());
  document.querySelectorAll('[data-edit-training-course]').forEach((row) => row.addEventListener('click', () => openTrainingCourseModal(row.dataset.editTrainingCourse)));
  document.querySelectorAll('[data-course-code]').forEach((button) => button.addEventListener('click', () => openTrainingLinkModal((t.courses || []).find((c) => c.id === button.dataset.courseCode)).catch((err) => setFlash('error', err.message))));
  bindTrainingAssignmentRows();
}

function renderPrograms() {
  const groups = [];
  const addGroup = (title, description, entries) => {
    const visible = entries.filter((entry) => entry.show);
    if (visible.length) groups.push({ title, description, entries: visible });
  };

  addGroup('Prevent injuries', 'Set up the programs that prevent work from becoming an incident.', [
    { page:'inspections', title:'Inspections', description:'Checklists, schedules, and completed inspection history.', show:can('inspections.manage') },
    { page:'documents', title:'Policies & SOPs', description:'Controlled procedures, acknowledgments, reviews, and revisions.', show:can('documents.view') },
    { page:'work-planning', title:'High-risk work', description:'JSA/JHA templates and permit rules for higher-risk jobs.', show:can('jsa.view') || can('permits.view') },
    { page:'emergency', title:'Emergency readiness', description:'Plans, contacts, muster points, drill schedules, and drill history.', show:can('emergency.view') }
  ]);

  addGroup('Control plant hazards', 'Keep the equipment and materials people work around understandable and current.', [
    { page:'assets', title:'Equipment', description:'Safety-critical equipment, inspections, maintenance, authorization, and QR lookup.', show:can('assets.view') },
    { page:'chemicals', title:'Chemicals & SDS', description:'Chemical inventory, SDS access, storage information, and required training links.', show:can('chemicals.view') }
  ]);

  addGroup('Records & compliance', 'Reference records and program history; active work still appears in Safety Work.', [
    { page:'compliance', title:'Compliance', description:'Recurring requirements, applicability, evidence rules, and regulatory references.', show:can('compliance.view') },
    { page:'incidents', title:'Incident & OSHA records', description:'Investigation history and OSHA recordkeeping after the active work is handled.', show:can('incidents.view') },
    { page:'corrective', title:'Corrective action history', description:'Search fixes by source, evidence, verification, and closure.', show:can('corrective.view') },
    { page:'environmental', title:'Environmental & DOT', description:'Applicable environmental and transportation obligations and supporting evidence.', show:can('environmental.view') }
  ]);

  addGroup('People outside the team', 'Manage safety readiness for temporary or outside workers.', [
    { page:'contractors', title:'Contractors & visitors', description:'Company approval, worker readiness, orientation, badges, and temporary access.', show:can('contractors.view') || can('visitors.view') }
  ]);

  addGroup('Management view', 'Use trends when you need to decide where additional attention is warranted.', [
    { page:'analytics', title:'Safety trends', description:'A short management view of activity, closure, and required work.', show:can('analytics.view') }
  ]);

  shell(`
    <div class="simple-page-head"><div><span class="workflow-eyebrow">Reference & setup</span><h2>Programs</h2><p>Daily work happens in Safety Work. Use this page only when you need to configure a program or find its records.</p></div></div>
    <div class="program-groups">
      ${groups.map((group, index)=>`<details class="panel program-group" ${index===0?'open':''}>
        <summary><span><strong>${escapeHtml(group.title)}</strong><small>${escapeHtml(group.description)}</small></span><b>${group.entries.length}</b></summary>
        <div class="program-index">${group.entries.map((entry)=>`<button type="button" data-program-page="${entry.page}"><span><strong>${escapeHtml(entry.title)}</strong><small>${escapeHtml(entry.description)}</small></span><b>Open</b></button>`).join('')}</div>
      </details>`).join('')}
    </div>
  `);
  document.querySelectorAll('[data-program-page]').forEach((button)=>button.addEventListener('click',()=>loadPage(button.dataset.programPage)));
}

function renderSettings() {
  const options = [];
  if (can('facilities.manage')) options.push({ page:'facilities', title:'Facilities', description:'Add or update plants and work locations.' });
  if (can('members.view') || can('invitations.manage')) options.push({ page:'people', title:'People & access', description:'Add people, choose who they report to, and what they can do.' });
  if (can('training.settings')) options.push({ page:'training-settings', title:'Lists', description:'Job types, departments, equipment, and training categories.' });
  options.push({ page:'account', title:'My account', description:'Password, MFA, and signed-in sessions.' });

  shell(`
    <div class="simple-page-head"><div><span class="workflow-eyebrow">Workspace</span><h2>Settings</h2><p>Only the settings a customer actually needs during normal use.</p></div></div>
    <section class="panel settings-index"><div class="program-index">${options.map((o)=>`<button type="button" data-settings-page="${o.page}"><span><strong>${escapeHtml(o.title)}</strong><small>${escapeHtml(o.description)}</small></span><b>Open</b></button>`).join('')}</div></section>
  `);
  document.querySelectorAll('[data-settings-page]').forEach((button)=>button.addEventListener('click',()=>loadPage(button.dataset.settingsPage)));
}

function dashboardQueueLabel(task) {
  const source = String(task.sourceType || '');
  if (source === 'INSPECTION_RUN') return 'Inspection';
  if (source === 'INCIDENT_CASE') return 'Incident follow-up';
  if (source === 'WORK_PERMIT') return 'Work permit';
  if (source === 'JSA_RUN') return 'JSA / JHA';
  if (source === 'EMERGENCY_DRILL') return 'Emergency drill';
  if (source.includes('TRAINING') || task.category === 'TRAINING') return 'Training';
  if (source.includes('COMPLIANCE') || task.category === 'COMPLIANCE') return 'Compliance';
  if (task.category === 'CORRECTIVE_ACTION') return 'Corrective action';
  return 'Follow-up';
}

function renderDashboard() {
  const d = state.data.dashboard;
  if (!d) return shell('<div class="loading"><div class="spinner"></div></div>');

  const tc = d.counts.tasks || {};
  const rc = d.counts.reports || {};
  const cc = d.counts.correctiveActions || {};
  const trc = d.counts.training || {};
  const insp = d.counts.inspections || {};
  const comp = d.counts.compliance || {};
  const canSetupWorkspace = can('facilities.manage') || can('invitations.manage');
  const needsSetup = canSetupWorkspace && (Number(d.counts.facilities || 0) === 0 || Number(d.counts.members || 0) <= 1);
  const queue = (d.taskQueue || []).slice(0, 5);

  const attention = [
    can('reports.view') && Number(rc.new || 0) > 0 ? { label: `${Number(rc.new)} new concern${Number(rc.new) === 1 ? '' : 's'} need review`, detail: 'Review the report, rate the risk, and decide who owns the next action.', page: 'safety-work' } : null,
    can('tasks.view') && Number(tc.overdue || 0) > 0 ? { label: `${Number(tc.overdue)} safety item${Number(tc.overdue) === 1 ? '' : 's'} overdue`, detail: 'Open the work queue and address past-due items first.', page: 'safety-work' } : null,
    can('corrective.view') && Number(cc.awaitingVerification || 0) > 0 ? { label: `${Number(cc.awaitingVerification)} fix${Number(cc.awaitingVerification) === 1 ? '' : 'es'} ready to verify`, detail: 'Confirm the evidence and close only when the control is effective.', page: 'safety-work' } : null,
    can('inspections.view') && Number(insp.overdue || 0) > 0 ? { label: `${Number(insp.overdue)} inspection${Number(insp.overdue) === 1 ? '' : 's'} overdue`, detail: 'Complete the checklist or reassign it from Safety Work.', page: 'safety-work' } : null,
    can('training.view') && Number(trc.overdue || 0) > 0 ? { label: `${Number(trc.overdue)} training item${Number(trc.overdue) === 1 ? '' : 's'} overdue`, detail: 'See who is blocked by missing or expired training.', page: 'people-training' } : null,
    can('compliance.view') && Number(comp.overdue || 0) > 0 ? { label: `${Number(comp.overdue)} compliance item${Number(comp.overdue) === 1 ? '' : 's'} overdue`, detail: 'Complete the required work and attach evidence.', page: 'safety-work' } : null
  ].filter(Boolean).slice(0, 4);

  shell(`
    <div class="simple-page-head">
      <div><span class="workflow-eyebrow">Today</span><h2>${escapeHtml(d.organization.name)}</h2><p>${state.demoMode ? 'Explore a realistic manufacturing safety workspace without creating an account.' : 'Start with what needs action. Everything else is available when you need it.'}</p></div>
    </div>

    ${needsSetup ? `<section class="compact-callout"><div><strong>Finish the basics</strong><span>Add the location and team so work can be assigned correctly.</span></div><button class="secondary" type="button" data-home-go="settings">Finish setup</button></section>` : ''}

    <section class="panel workflow-guide-panel">
      <div class="panel-head"><div><h3>How to use Divine SafetyOps</h3><p class="muted">Most teams use only these three steps day to day.</p></div></div>
      <div class="focus-list">
        ${can('reports.create') ? `<button type="button" class="focus-row" data-home-action="report"><span><strong>1. Report a concern</strong><small>Use this for a hazard, near miss, injury, environmental issue, or anything unsafe.</small></span><b>Start</b></button>` : ''}
        <button type="button" class="focus-row" data-home-go="safety-work"><span><strong>2. Open Safety Work</strong><small>Review new reports, investigations, inspections, fixes, permits, drills, and other follow-up in one place.</small></span><b>Open</b></button>
        <button type="button" class="focus-row" data-home-go="people-training"><span><strong>3. Keep people qualified</strong><small>Assign training, attach the actual course material, complete it, and verify it before closing.</small></span><b>Open</b></button>
        <button type="button" class="focus-row" data-home-go="programs"><span><strong>Programs is for setup only</strong><small>Documents, chemicals, equipment, emergency plans, and similar records live there when you need to configure them.</small></span><b>View</b></button>
      </div>
    </section>

    <section class="panel focus-panel">
      <div class="panel-head"><div><h3>Needs attention</h3><p class="muted">Only items that require a decision or action now.</p></div><button class="ghost" type="button" data-home-go="safety-work">Open all work</button></div>
      ${attention.length ? `<div class="focus-list">${attention.map((item) => `<button type="button" class="focus-row" data-home-go="${item.page}"><span><strong>${escapeHtml(item.label)}</strong><small>${escapeHtml(item.detail)}</small></span><b>Open</b></button>`).join('')}</div>` : '<div class="empty compact"><strong>Nothing urgent is waiting right now.</strong><span>New concerns, overdue work, and verification requests will appear here.</span></div>'}
    </section>

    <section class="panel focus-panel">
      <div class="panel-head"><div><h3>Your next work</h3><p class="muted">The next assigned items from the connected safety workflow.</p></div></div>
      ${queue.length ? `<div class="focus-list">${queue.map((t) => `<button type="button" class="focus-row" data-home-task="${escapeHtml(t.id)}"><span><strong>${escapeHtml(t.title)}</strong><small>${escapeHtml(dashboardQueueLabel(t))} · ${escapeHtml(t.facilityName || 'Organization-wide')} · ${t.dueDate ? `Due ${escapeHtml(formatDate(t.dueDate))}` : 'No due date'}</small></span>${taskStatusBadge(t.status,t.overdue)}</button>`).join('')}</div>` : '<div class="empty compact"><strong>No assigned work is waiting.</strong><span>Use Safety Work to review team-wide items or report a new concern.</span></div>'}
    </section>
  `);

  document.querySelectorAll('[data-home-go]').forEach((button)=>button.addEventListener('click',()=>loadPage(button.dataset.homeGo)));
  document.querySelectorAll('[data-home-action]').forEach((button)=>button.addEventListener('click',()=>runQuickAction(button.dataset.homeAction)));
  document.querySelectorAll('[data-home-task]').forEach((button)=>button.addEventListener('click',async()=>{const training=queue.find((t)=>t.id===button.dataset.homeTask&&t.sourceType==='TRAINING_ASSIGNMENT');if(training) return openTrainingAssignment(training.sourceId);await loadPage('safety-work');const task=(state.data.safetyWork?.tasks||[]).find((t)=>t.id===button.dataset.homeTask);if(task?.sourceType==='INSPECTION_RUN') return openInspectionRunModal(task.sourceId);if(task?.sourceType==='INCIDENT_CASE') return openIncidentDetailModal(task.sourceId);if(task?.sourceType==='WORK_PERMIT') return openPermitDetailModal(task.sourceId);if(task?.sourceType==='JSA_RUN') return openJsaRunDetailModal(task.sourceId);if(task?.sourceType==='EMERGENCY_DRILL') return openEmergencyDrillDetailModal(task.sourceId);if(task?.sourceType==='COMPLIANCE_INSTANCE') return openComplianceInstanceModal(task.sourceId);if(task?.category==='CORRECTIVE_ACTION'){const action=(state.data.safetyWork?.correctiveActions||[]).find((a)=>a.taskId===task.id);if(action)return openCorrectiveDetailModal(action.id);}return openTaskDetailModal(task.id);}));
}

function reportRiskBadge(level) {
  const cls = level === 'CRITICAL' ? 'red' : level === 'HIGH' ? 'amber' : level === 'LOW' ? 'green' : '';
  return `<span class="badge ${cls}">${escapeHtml(REPORT_RISK_LABELS[level] || level)}</span>`;
}

function reportStatusBadge(status) {
  const cls = status === 'VERIFIED' || status === 'CLOSED' ? 'green' : status === 'CORRECTED' ? 'amber' : '';
  return `<span class="badge ${cls}">${escapeHtml(REPORT_STATUS_LABELS[status] || status)}</span>`;
}

function reportTypeOptions(selected = 'UNSAFE_CONDITION') {
  return Object.entries(REPORT_TYPE_LABELS).map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function reportStatusOptions(selected = 'RECEIVED') {
  const triageStatuses = new Set(['RECEIVED','UNDER_REVIEW','ACTION_ASSIGNED']);
  return Object.entries(REPORT_STATUS_LABELS)
    .filter(([value]) => triageStatuses.has(value))
    .map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function reportFacilityOptions(selected = '', includeBlank = activeMembership()?.facilityScope === 'ALL') {
  const facilities = state.data.facilities || [];
  return `${includeBlank ? '<option value="">Organization-wide / not sure</option>' : ''}${facilities.map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === selected ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}`;
}

function reportAssigneeOptions(selected = '') {
  const assignees = state.data.reportAssignees || state.data.taskAssignees || [];
  return `<option value="">Unassigned</option>${assignees.map((p) => `<option value="${escapeHtml(p.userId)}" ${p.userId === selected ? 'selected' : ''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}`;
}

function reportTableHtml(reports) {
  if (!reports.length) return '<div class="empty">No safety reports match this view.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Report</th><th>Facility</th><th>Risk</th><th>Status</th><th>Submitted</th></tr></thead><tbody>
    ${reports.map((r) => `<tr class="clickable-row" data-open-report="${escapeHtml(r.id)}">
      <td><strong>${escapeHtml(r.publicId)}</strong><div class="muted">${escapeHtml(REPORT_TYPE_LABELS[r.reportType] || r.reportType)}</div></td>
      <td>${escapeHtml(r.facilityName || 'Not specified')}</td>
      <td>${reportRiskBadge(r.riskLevel)}</td>
      <td>${reportStatusBadge(r.status)}</td>
      <td>${escapeHtml(formatDate(r.submittedAt, true))}</td>
    </tr>`).join('')}
  </tbody></table></div>`;
}

function renderReports() {
  const reports = state.data.reports || [];
  const org = state.data.organization || {};
  const publicUrl = `${location.origin}/report/${encodeURIComponent(org.slug || '')}`;
  shell(`
    <div class="page-head">
      <div><h2>Safety reports</h2><p>Employees can report hazards, near misses, injuries, equipment problems, and other safety concerns. Original submissions are preserved and management triage is tracked separately.</p></div>
      ${can('reports.create') ? '<div class="page-actions"><button class="primary" id="new-report">Report a safety concern</button></div>' : ''}
    </div>
    ${can('reports.manage') ? `
      <section class="panel anonymous-reporting-panel">
        <div class="panel-head"><div><h3>Anonymous employee reporting</h3><p class="muted">Post this link or QR code where employees can reach it without signing in.</p></div><span class="badge green">No login required</span></div>
        <div class="anonymous-reporting-grid">
          <div>
            <div class="invite-box"><strong>Public reporting link</strong><code id="public-report-url">${escapeHtml(publicUrl)}</code><div class="button-row"><button type="button" class="secondary" id="copy-public-report-link">Copy link</button><button type="button" class="secondary" id="open-public-report-link">Open form</button><button type="button" class="secondary" id="print-report-qr">Print QR sign</button></div></div>
            <p class="muted small-text">The public form does not ask for a name or account. Employees should avoid entering identifying details if they want to remain anonymous.</p>
          </div>
          <div class="qr-wrap"><div id="report-qr" aria-label="QR code for anonymous reporting"></div></div>
        </div>
      </section>` : ''}
    <section class="panel">
      <div class="report-filters">
        <div class="field"><label>Status</label><select id="report-filter-status"><option value="">All statuses</option>${Object.entries(REPORT_STATUS_LABELS).map(([v,l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
        <div class="field"><label>Type</label><select id="report-filter-type"><option value="">All report types</option>${Object.entries(REPORT_TYPE_LABELS).map(([v,l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
        <div class="field"><label>Risk</label><select id="report-filter-risk"><option value="">All risk levels</option>${Object.entries(REPORT_RISK_LABELS).map(([v,l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
      </div>
      <div id="report-results">${reportTableHtml(reports)}</div>
    </section>`);

  const applyFilters = () => {
    const status = document.querySelector('#report-filter-status')?.value || '';
    const type = document.querySelector('#report-filter-type')?.value || '';
    const risk = document.querySelector('#report-filter-risk')?.value || '';
    const filtered = reports.filter((r) => (!status || r.status === status) && (!type || r.reportType === type) && (!risk || r.riskLevel === risk));
    document.querySelector('#report-results').innerHTML = reportTableHtml(filtered);
    bindReportOpenButtons();
  };
  ['#report-filter-status','#report-filter-type','#report-filter-risk'].forEach((selector) => document.querySelector(selector)?.addEventListener('change', applyFilters));
  document.querySelector('#new-report')?.addEventListener('click', openReportCreateModal);
  document.querySelector('#copy-public-report-link')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(publicUrl); setFlash('success', 'Anonymous reporting link copied.'); }
    catch { window.prompt('Copy this reporting link:', publicUrl); }
  });
  document.querySelector('#open-public-report-link')?.addEventListener('click', () => window.open(publicUrl, '_blank', 'noopener'));
  document.querySelector('#print-report-qr')?.addEventListener('click', () => printAnonymousReportingSign(publicUrl, org.name || 'Organization'));
  const qrTarget = document.querySelector('#report-qr');
  if (qrTarget && window.QRCode) {
    qrTarget.innerHTML = '';
    new window.QRCode(qrTarget, { text: publicUrl, width: 180, height: 180, correctLevel: window.QRCode.CorrectLevel.M });
  } else if (qrTarget) {
    qrTarget.innerHTML = '<div class="alert error">QR generator could not load. The reporting link above still works.</div>';
  }
  bindReportOpenButtons();
}

function printAnonymousReportingSign(publicUrl, organizationName) {
  let qrData = '';
  const canvas = document.querySelector('#report-qr canvas');
  const image = document.querySelector('#report-qr img');
  if (canvas) qrData = canvas.toDataURL('image/png');
  else if (image) qrData = image.src;
  const popup = window.open('', '_blank', 'noopener,noreferrer');
  if (!popup) { setFlash('error', 'Your browser blocked the print window. Allow pop-ups and try again.'); return; }
  popup.document.write(`<!doctype html><html><head><title>Safety Reporting QR</title><style>body{font-family:Arial,sans-serif;display:grid;place-items:center;min-height:95vh;margin:0}.sign{text-align:center;border:6px solid #111;padding:42px;width:620px;max-width:86vw}.sign h1{font-size:42px;margin:0 0 8px}.sign h2{font-size:25px;margin:0 0 25px;font-weight:500}.sign img{width:300px;height:300px}.sign p{font-size:20px;line-height:1.45}.url{font-size:13px;overflow-wrap:anywhere}</style></head><body><div class="sign"><h1>SEE A SAFETY ISSUE?</h1><h2>${escapeHtml(organizationName)}</h2>${qrData ? `<img src="${qrData}" alt="QR code">` : ''}<p>Scan to report a hazard, near miss, or safety concern anonymously.</p><div class="url">${escapeHtml(publicUrl)}</div></div><script>window.onload=()=>{window.print()}<\/script></body></html>`);
  popup.document.close();
}

function bindReportOpenButtons() {
  document.querySelectorAll('[data-open-report]').forEach((row) => row.addEventListener('click', () => openReportDetailModal(row.dataset.openReport)));
}

async function openReportCreateModal() {
  if (!state.data.facilities) state.data.facilities = (await api('/api/facilities')).facilities;
  state.modal = { type: 'report-create' };
  render();
  const form = document.querySelector('#report-create-form');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const payload = {
      reportType: data.get('reportType'),
      facilityId: data.get('facilityId') || null,
      description: data.get('description'),
      locationText: data.get('locationText'),
      equipmentText: data.get('equipmentText'),
      occurredAt: data.get('occurredAt') || null,
      immediateDanger: data.get('immediateDanger') === 'on',
      injuryOccurred: data.get('injuryOccurred') === 'on',
      suggestedFix: data.get('suggestedFix')
    };
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await api('/api/reports', { method: 'POST', body: JSON.stringify(payload) });
      let attachmentWarning = '';
      const file = data.get('file');
      if (file && file.size) {
        const upload = new FormData(); upload.set('file', file);
        try { await api(`/api/reports/${encodeURIComponent(result.report.id)}/attachments`, { method: 'POST', body: upload }); }
        catch (err) { attachmentWarning = ` The report was saved, but the attachment could not be uploaded: ${err.message}`; }
      }
      state.modal = null;
      await loadPage('reports');
      setFlash(attachmentWarning ? 'info' : 'success', `Safety report ${result.report.publicId} submitted.${attachmentWarning}`);
    } catch (err) {
      document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
      button.disabled = false;
    }
  });
}

async function openReportDetailModal(reportId) {
  try {
    if (can('reports.manage') && !state.data.reportAssignees) state.data.reportAssignees = (await api('/api/task-assignees')).assignees;
    const detail = await api(`/api/reports/${encodeURIComponent(reportId)}`);
    state.modal = { type: 'report-detail', detail };
    render();
    bindReportDetailActions(reportId);
  } catch (err) { setFlash('error', err.message); }
}

function bindReportDetailActions(reportId) {
  document.querySelector('#report-triage-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const payload = { status: data.get('status'), assignedToUserId: data.get('assignedToUserId') || null };
    const riskValues = ['severity','likelihood','exposure'].map((name) => data.get(name));
    if (riskValues.some(Boolean) && !riskValues.every(Boolean)) {
      document.querySelector('#modal-error').innerHTML = '<div class="alert error">Complete all three risk values or leave all three unassessed.</div>';
      return;
    }
    if (riskValues.every(Boolean)) {
      payload.severity = Number(riskValues[0]); payload.likelihood = Number(riskValues[1]); payload.exposure = Number(riskValues[2]);
    }
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api(`/api/reports/${encodeURIComponent(reportId)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      const detail = await api(`/api/reports/${encodeURIComponent(reportId)}`);
      state.modal = { type: 'report-detail', detail };
      render(); bindReportDetailActions(reportId);
    } catch (err) {
      document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
      button.disabled = false;
    }
  });
  document.querySelector('#report-attachment-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get('file');
    if (!file?.size) return;
    const upload = new FormData(); upload.set('file', file);
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api(`/api/reports/${encodeURIComponent(reportId)}/attachments`, { method: 'POST', body: upload });
      const detail = await api(`/api/reports/${encodeURIComponent(reportId)}`);
      state.modal = { type: 'report-detail', detail };
      render(); bindReportDetailActions(reportId);
    } catch (err) {
      document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
      button.disabled = false;
    }
  });
  document.querySelector('[data-open-followup-task]')?.addEventListener('click', async (event) => {
    const taskId = event.currentTarget.dataset.openFollowupTask;
    state.modal = null;
    await loadPage('tasks');
    await openTaskDetailModal(taskId);
  });
  document.querySelector('[data-open-report-corrective]')?.addEventListener('click', async (event) => {
    const correctiveActionId = event.currentTarget.dataset.openReportCorrective;
    state.modal = null;
    await loadPage('corrective');
    await openCorrectiveDetailModal(correctiveActionId);
  });
}

function reportEventLabel(eventType) {
  return {
    'report.submitted': 'Original report submitted',
    'report.status_update': 'Status updated',
    'report.triaged': 'Management triage updated',
    'report.attachment_added': 'Attachment added'
  }[eventType] || eventType;
}

async function renderPublicPilotFeedback(token) {
  app.innerHTML = '<div class="loading"><div><div class="spinner"></div><p>Loading implementation feedback…</p></div></div>';
  try {
    const d = await api(`/api/public/pilot-feedback/${encodeURIComponent(token)}`);
    const categoryLabels = { BUG:'Bug / error', FEATURE:'Feature request', USABILITY:'Usability', WORKFLOW:'Workflow', COMPLIANCE_CONTENT:'Compliance content', INTEGRATION:'Integration', TRAINING:'Training', GENERAL:'General feedback', OTHER:'Other' };
    app.innerHTML = writable(`
      <div class="public-report-shell">
        <header class="public-report-header"><div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div><a href="/">Organization sign in</a></header>
        <main class="public-report-main">
          <section class="public-report-hero"><span class="badge green">Implementation feedback</span><h1>${escapeHtml(d.label || 'Implementation feedback')}</h1><p>${escapeHtml(d.organizationName)} · ${escapeHtml(d.pilotName)}</p></section>
          <section class="public-card">
            <h2>Tell us what is working and what needs to change</h2>
            <p class="muted">This form is for implementation and product feedback. Do not use it to report an urgent workplace hazard or emergency; use your organization's safety-reporting process for those issues.</p>
            <form id="pilot-feedback-public-form" class="form-grid">
              <label>Category<select name="category" required>${(d.categories||[]).map(c=>`<option value="${escapeHtml(c)}">${escapeHtml(categoryLabels[c]||c)}</option>`).join('')}</select></label>
              <label>Overall experience (optional)<select name="rating"><option value="">No rating</option><option value="5">5 — Excellent</option><option value="4">4 — Good</option><option value="3">3 — Okay</option><option value="2">2 — Frustrating</option><option value="1">1 — Poor</option></select></label>
              <label class="full">Subject<input name="subject" maxlength="180" required placeholder="What should we know?"></label>
              <label class="full">Details<textarea name="message" rows="6" maxlength="12000" required placeholder="Describe what happened, what you expected, and what would make the workflow better."></textarea></label>
              <label>Name (optional)<input name="submitterName" autocapitalize="words" maxlength="180"></label>
              <label>Role (optional)<input name="submitterRole" maxlength="180" placeholder="Plant manager, EHS, supervisor…"></label>
              <label>Email (optional)<input name="submitterEmail" type="email" maxlength="320"></label>
              <label class="checkbox-line"><input name="followUpOk" type="checkbox"> You may contact me about this feedback</label>
              <div class="full"><button class="primary" type="submit">Submit feedback</button></div>
            </form>
            <div id="pilot-feedback-public-result"></div>
          </section>
        </main>
      </div>`);
    document.querySelector('#pilot-feedback-public-form')?.addEventListener('submit', async (e) => {
      e.preventDefault(); const fd = new FormData(e.currentTarget), btn=e.currentTarget.querySelector('button[type="submit"]'); btn.disabled=true;
      try {
        const payload={category:fd.get('category'),rating:fd.get('rating')||null,subject:fd.get('subject'),message:fd.get('message'),submitterName:fd.get('submitterName'),submitterRole:fd.get('submitterRole'),submitterEmail:fd.get('submitterEmail'),followUpOk:fd.get('followUpOk')==='on'};
        const r=await api(`/api/public/pilot-feedback/${encodeURIComponent(token)}`,{method:'POST',body:JSON.stringify(payload)});
        e.currentTarget.hidden=true;
        document.querySelector('#pilot-feedback-public-result').innerHTML=`<div class="alert success"><strong>Feedback received.</strong><br>Reference: ${escapeHtml(r.publicId)}</div>`;
      } catch(err) {
        document.querySelector('#pilot-feedback-public-result').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`; btn.disabled=false;
      }
    });
  } catch(err) {
    app.innerHTML=`<div class="auth-card-wrap" style="min-height:100vh"><div class="auth-card"><h2>Feedback link unavailable</h2><div class="alert error">${escapeHtml(err.message)}</div><a class="button primary full" href="/">Organization sign in</a></div></div>`;
  }
}

async function renderPublicChemical(token) {
  app.innerHTML = '<div class="loading"><div><div class="spinner"></div><p>Loading chemical safety information…</p></div></div>';
  try {
    const data = await api(`/api/public/chemicals/${encodeURIComponent(token)}`);
    const c = data.chemical;
    const signalClass = c.signalWord === 'DANGER' ? 'red' : c.signalWord === 'WARNING' ? 'amber' : '';
    app.innerHTML = `
      <div class="public-report-shell">
        <header class="public-report-header"><div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div><a href="/">Organization sign in</a></header>
        <main class="public-report-main">
          <section class="public-report-hero"><span class="badge ${signalClass}">${escapeHtml(CHEMICAL_SIGNAL_LABELS[c.signalWord] || c.signalWord)}</span><h1>${escapeHtml(c.productName)}</h1><p>${escapeHtml(c.organizationName)} · ${escapeHtml(c.facilityName)}</p></section>
          <section class="public-card">
            <div class="task-summary-grid">
              <div><span>Manufacturer</span><strong>${escapeHtml(c.manufacturer || 'Not recorded')}</strong></div>
              <div><span>Product code</span><strong>${escapeHtml(c.productCode || 'Not recorded')}</strong></div>
              <div><span>CAS / mixture ID</span><strong>${escapeHtml(c.casNumber || 'Not recorded')}</strong></div>
              <div><span>Physical form</span><strong>${escapeHtml(c.physicalForm || 'Not recorded')}</strong></div>
            </div>
            ${data.sdsUrl ? `<div class="button-row"><a class="primary" href="${escapeHtml(data.sdsUrl)}" target="_blank" rel="noopener">Open current SDS${c.currentSdsRevisionLabel?` · ${escapeHtml(c.currentSdsRevisionLabel)}`:''}</a></div>` : '<div class="alert error"><strong>Current SDS is not available in this system.</strong> Contact your supervisor or EHS representative.</div>'}
            ${c.locations?.length ? `<div class="task-section"><h3>Known storage / use locations</h3><ul>${c.locations.map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ul></div>` : ''}
            ${c.hazardSummary ? `<div class="task-section"><h3>Hazard summary</h3><div class="task-description">${escapeHtml(c.hazardSummary)}</div></div>` : ''}
            ${c.hazards?.length ? `<div class="task-section"><h3>Hazard classifications</h3><div class="table-wrap"><table><thead><tr><th>Category</th><th>Code</th><th>Statement</th></tr></thead><tbody>${c.hazards.map(h=>`<tr><td>${escapeHtml(CHEMICAL_HAZARD_CATEGORY_LABELS[h.category]||h.category)}</td><td>${escapeHtml(h.hazard_code||'—')}</td><td>${escapeHtml(h.hazard_text)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
            ${c.ppeGuidance ? `<div class="task-section"><h3>PPE guidance</h3><div class="task-description">${escapeHtml(c.ppeGuidance)}</div></div>` : ''}
            ${c.storageGuidance ? `<div class="task-section"><h3>Storage guidance</h3><div class="task-description">${escapeHtml(c.storageGuidance)}</div></div>` : ''}
            ${c.firstAidGuidance ? `<div class="task-section"><h3>First-aid guidance</h3><div class="task-description">${escapeHtml(c.firstAidGuidance)}</div></div>` : ''}
            ${c.spillGuidance ? `<div class="task-section"><h3>Spill / release guidance</h3><div class="task-description">${escapeHtml(c.spillGuidance)}</div></div>` : ''}
            <div class="alert info">Use the current SDS and your organization's approved procedures. For an emergency or immediate exposure, follow site emergency procedures and obtain appropriate medical/emergency assistance.</div>
          </section>
        </main>
      </div>`;
  } catch (err) {
    app.innerHTML = `<div class="auth-card-wrap" style="min-height:100vh"><div class="auth-card"><h2>Chemical information unavailable</h2><div class="alert error">${escapeHtml(err.message)}</div><a class="primary full" href="/">Go to sign in</a></div></div>`;
  }
}

async function renderPublicAsset(token) {
  app.innerHTML = '<div class="loading"><div><div class="spinner"></div><p>Loading equipment record…</p></div></div>';
  try {
    const data = await api(`/api/public/assets/${encodeURIComponent(token)}`);
    const a = data.asset;
    const statusClass = a.status === 'ACTIVE' ? 'green' : a.status === 'OUT_OF_SERVICE' ? 'red' : '';
    app.innerHTML = `
      <div class="public-report-shell">
        <header class="public-report-header"><div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div><a href="/">Organization sign in</a></header>
        <main class="public-report-main">
          <section class="public-report-hero"><span class="badge ${statusClass}">${escapeHtml(ASSET_STATUS_LABELS[a.status] || a.status)}</span><h1>${escapeHtml(a.assetTag)} · ${escapeHtml(a.name)}</h1><p>${escapeHtml(a.organizationName)} · ${escapeHtml(a.facilityName)}</p></section>
          <section class="public-card">
            <div class="task-summary-grid">
              <div><span>Asset type</span><strong>${escapeHtml(ASSET_TYPE_LABELS[a.assetType] || a.assetType)}</strong></div>
              <div><span>Location</span><strong>${escapeHtml(a.locationText || 'Not specified')}</strong></div>
              <div><span>Asset ID</span><strong>${escapeHtml(a.publicId)}</strong></div>
              <div><span>Current status</span><strong>${escapeHtml(ASSET_STATUS_LABELS[a.status] || a.status)}</strong></div>
            </div>
            ${a.status === 'OUT_OF_SERVICE' ? '<div class="alert error"><strong>Out of service.</strong> Do not use this equipment unless your organization has formally returned it to service.</div>' : ''}
            ${a.safetyNotes ? `<div class="task-section"><h3>Safety notes</h3><div class="task-description">${escapeHtml(a.safetyNotes)}</div></div>` : ''}
            <div class="button-row"><a class="primary" href="${escapeHtml(data.reportUrl)}">Report a safety issue with this asset</a></div>
          </section>
        </main>
      </div>`;
  } catch (err) {
    app.innerHTML = `<div class="auth-card-wrap" style="min-height:100vh"><div class="auth-card"><h2>Asset unavailable</h2><div class="alert error">${escapeHtml(err.message)}</div><a class="primary full" href="/">Go to sign in</a></div></div>`;
  }
}

async function renderPublicReporting(slug) {
  app.innerHTML = '<div class="loading"><div><div class="spinner"></div><p>Loading safety reporting…</p></div></div>';
  try {
    const data = await api(`/api/public/reporting/${encodeURIComponent(slug)}`);
    const org = data.organization;
    const facilities = data.facilities || [];
    const equipmentPrefill = new URL(location.href).searchParams.get('equipment') || '';
    app.innerHTML = writable(`
      <div class="public-report-shell">
        <header class="public-report-header"><div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div><a href="/">Organization sign in</a></header>
        <main class="public-report-main">
          <section class="public-report-hero"><span class="badge green">Anonymous reporting available</span><h1>Report a safety concern</h1><p>${escapeHtml(org.name)}</p></section>
          <div class="public-tabs"><button class="active" data-public-tab="report">Submit a report</button><button data-public-tab="track">Track a report</button></div>
          <section id="public-report-panel" class="public-card">
            <div class="alert info"><strong>No account or name is required.</strong> If you want to remain anonymous, do not include your name or other identifying details in the description or attachments.</div>
            <form id="public-report-form">
              <div id="public-report-error"></div>
              <div class="form-grid">
                <div class="field"><label>Type of concern</label><select name="reportType">${reportTypeOptions()}</select></div>
                <div class="field"><label>Facility</label><select name="facilityId"><option value="">Not sure / organization-wide</option>${facilities.map((f) => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)}</option>`).join('')}</select></div>
                <div class="field span-2"><label>What happened or what did you notice?</label><textarea name="description" rows="6" minlength="10" maxlength="5000" required placeholder="Describe the condition, near miss, equipment problem, or other safety concern."></textarea></div>
                <div class="field"><label>Area / location</label><input name="locationText" maxlength="240" placeholder="Example: Line 4, north loading dock" /></div>
                <div class="field"><label>Machine / equipment</label><input name="equipmentText" maxlength="240" placeholder="Optional" value="${escapeHtml(equipmentPrefill)}" /></div>
                <div class="field"><label>When did it happen?</label><input type="datetime-local" name="occurredAt" /></div>
                <div class="field"><label>Photo or PDF evidence</label><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" /><small>Optional · up to 10 MB</small></div>
                <div class="field span-2 checkbox-stack"><label><input type="checkbox" name="immediateDanger" /> There may be an immediate danger requiring urgent attention</label><label><input type="checkbox" name="injuryOccurred" /> An injury or illness occurred</label></div>
                <div class="field span-2"><label>Suggested fix</label><textarea name="suggestedFix" rows="3" maxlength="2000" placeholder="Optional: what do you think would make this safer?"></textarea></div>
              </div>
              <div class="alert info">For an emergency or immediate threat to life, use your site's emergency procedure or call emergency services. This form does not replace emergency response.</div>
              <button class="primary full" type="submit">Submit safety report</button>
            </form>
            <div id="public-submit-result"></div>
          </section>
          <section id="public-track-panel" class="public-card" hidden>
            <h2>Track an anonymous report</h2><p class="muted">Enter the Report ID and tracking code you received when the report was submitted.</p>
            <form id="public-track-form" class="form-grid">
              <div class="field"><label>Report ID</label><input name="reportId" spellcheck="false" placeholder="HZ-2026-ABC123" required /></div>
              <div class="field"><label>Tracking code</label><input name="code" spellcheck="false" placeholder="ABCD-1234" required /></div>
              <div class="span-2"><button class="secondary" type="submit">Check status</button></div>
            </form>
            <div id="public-track-result"></div>
          </section>
        </main>
      </div>`);

    document.querySelectorAll('[data-public-tab]').forEach((button) => button.addEventListener('click', () => {
      const tab = button.dataset.publicTab;
      document.querySelectorAll('[data-public-tab]').forEach((b) => b.classList.toggle('active', b === button));
      document.querySelector('#public-report-panel').hidden = tab !== 'report';
      document.querySelector('#public-track-panel').hidden = tab !== 'track';
    }));

    document.querySelector('#public-report-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const dataForm = new FormData(form);
      const payload = {
        organizationSlug: org.slug,
        reportType: dataForm.get('reportType'), facilityId: dataForm.get('facilityId') || null,
        description: dataForm.get('description'), locationText: dataForm.get('locationText'), equipmentText: dataForm.get('equipmentText'),
        occurredAt: dataForm.get('occurredAt') || null, immediateDanger: dataForm.get('immediateDanger') === 'on',
        injuryOccurred: dataForm.get('injuryOccurred') === 'on', suggestedFix: dataForm.get('suggestedFix')
      };
      const button = form.querySelector('button[type="submit"]'); button.disabled = true;
      document.querySelector('#public-report-error').innerHTML = '';
      try {
        const created = await api('/api/public/reports', { method: 'POST', body: JSON.stringify(payload) });
        let attachmentMessage = '';
        const file = dataForm.get('file');
        if (file && file.size) {
          const upload = new FormData(); upload.set('trackingCode', created.trackingCode); upload.set('file', file);
          try { await api(`/api/public/reports/${encodeURIComponent(created.publicId)}/attachments`, { method: 'POST', body: upload }); attachmentMessage = '<p>Attachment uploaded.</p>'; }
          catch (err) { attachmentMessage = `<div class="alert error">The report was saved, but the attachment upload failed: ${escapeHtml(err.message)}</div>`; }
        }
        form.hidden = true;
        const result = document.querySelector('#public-submit-result');
        result.innerHTML = `<div class="public-success"><div class="success-icon">✓</div><h2>Report received</h2><p>Save both values below. The tracking code is not shown again.</p><div class="tracking-credentials"><div><span>Report ID</span><strong>${escapeHtml(created.publicId)}</strong></div><div><span>Tracking code</span><strong>${escapeHtml(created.trackingCode)}</strong></div></div>${attachmentMessage}<button class="secondary" id="copy-tracking">Copy tracking information</button><button class="primary" id="track-now">Track this report</button></div>`;
        document.querySelector('#copy-tracking').addEventListener('click', async () => {
          const text = `Report ID: ${created.publicId}\nTracking code: ${created.trackingCode}`;
          try { await navigator.clipboard.writeText(text); document.querySelector('#copy-tracking').textContent = 'Copied'; }
          catch { window.prompt('Copy your tracking information:', text); }
        });
        document.querySelector('#track-now').addEventListener('click', () => {
          document.querySelector('[data-public-tab="track"]').click();
          document.querySelector('#public-track-form [name="reportId"]').value = created.publicId;
          document.querySelector('#public-track-form [name="code"]').value = created.trackingCode;
          document.querySelector('#public-track-form').requestSubmit();
        });
      } catch (err) {
        document.querySelector('#public-report-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
        button.disabled = false;
      }
    });

    document.querySelector('#public-track-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const target = document.querySelector('#public-track-result');
      target.innerHTML = '<div class="loading-inline"><div class="spinner"></div></div>';
      try {
        const tracked = await api(`/api/public/reports/track?reportId=${encodeURIComponent(values.reportId)}&code=${encodeURIComponent(values.code)}`);
        const r = tracked.report;
        target.innerHTML = `<div class="track-card"><div class="panel-head"><div><h3>${escapeHtml(r.publicId)}</h3><p class="muted">${escapeHtml(REPORT_TYPE_LABELS[r.reportType] || r.reportType)}</p></div>${reportStatusBadge(r.status)}</div><div class="task-summary-grid"><div><span>Facility</span><strong>${escapeHtml(r.facilityName || 'Not specified')}</strong></div><div><span>Risk review</span><strong>${escapeHtml(REPORT_RISK_LABELS[r.riskLevel] || r.riskLevel)}</strong></div><div><span>Submitted</span><strong>${escapeHtml(formatDate(r.submittedAt, true))}</strong></div><div><span>Last updated</span><strong>${escapeHtml(formatDate(r.updatedAt, true))}</strong></div></div><div class="timeline">${(tracked.events || []).map((e) => `<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.details?.status ? REPORT_STATUS_LABELS[e.details.status] || e.details.status : reportEventLabel(e.eventType))}</strong><p>${escapeHtml(formatDate(e.createdAt, true))}${e.details?.riskLevel && e.details.riskLevel !== 'UNASSESSED' ? ` · Risk: ${escapeHtml(REPORT_RISK_LABELS[e.details.riskLevel] || e.details.riskLevel)}` : ''}</p></div></div>`).join('')}</div></div>`;
      } catch (err) { target.innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; }
    });
  } catch (err) {
    app.innerHTML = `<div class="public-report-shell"><main class="public-report-main"><section class="public-card"><h2>Reporting page unavailable</h2><div class="alert error">${escapeHtml(err.message)}</div><a href="/">Go to sign in</a></section></main></div>`;
  }
}


async function ensureTaskReferenceData() {
  const requests = [];
  if (!state.data.facilities) requests.push(api('/api/facilities').then((r) => { state.data.facilities = r.facilities; }));
  if (can('tasks.create') && !state.data.taskAssignees) requests.push(api('/api/task-assignees').then((r) => { state.data.taskAssignees = r.assignees; }));
  if (requests.length) await Promise.all(requests);
}

function taskCategoryOptions(selected = 'GENERAL') {
  return Object.entries(TASK_CATEGORY_LABELS).map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function taskPriorityOptions(selected = 'MEDIUM') {
  return Object.entries(TASK_PRIORITY_LABELS).map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function taskStatusOptions(selected = 'OPEN') {
  return Object.entries(TASK_STATUS_LABELS)
    .filter(([value]) => can('tasks.manage') || !['VERIFIED','CANCELLED'].includes(value))
    .filter(([value]) => value !== 'VERIFIED' || can('tasks.verify'))
    .map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function taskFacilityOptions(selected = '') {
  const facilities = state.data.facilities || [];
  return `<option value="">Organization-wide</option>${facilities.map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === selected ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}`;
}

function taskAssigneeOptions(selected = '') {
  const assignees = state.data.taskAssignees || [];
  return `<option value="">Unassigned</option>${assignees.map((p) => `<option value="${escapeHtml(p.userId)}" ${p.userId === selected ? 'selected' : ''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}`;
}


function analyticsPercent(value) { return value == null ? '—' : `${Number(value).toFixed(1).replace('.0','')}%`; }
function analyticsNumber(value, digits=1) { if(value==null) return '—'; const n=Number(value); return Number.isFinite(n)?n.toLocaleString(undefined,{maximumFractionDigits:digits}):'—'; }
function analyticsInsightHtml(insight){const cls=insight.level==='attention'?'red':insight.level==='watch'?'amber':'green';return `<div class="analytics-insight"><span class="badge ${cls}">${escapeHtml(insight.level==='attention'?'Attention':insight.level==='watch'?'Watch':'Info')}</span><div><strong>${escapeHtml(insight.title)}</strong><p>${escapeHtml(insight.detail)}</p></div></div>`;}

function renderAnalytics(){
  const a=state.data.analytics;
  if(!a)return shell('<div class="loading"><div class="spinner"></div></div>');
  const s=a.summary||{}, filters=state.data.analyticsFilters||{days:a.range?.days||90,facilityId:a.range?.facilityId||''}, facilities=state.data.analyticsFacilities||[];
  const insights=(a.insights||[]).slice(0,4);
  const priorReports=a.comparison?.reports||{current:0,delta:0};
  const reportDirection=Number(priorReports.delta||0)>0?`${Math.abs(Number(priorReports.delta))} more reports than the prior period`:Number(priorReports.delta||0)<0?`${Math.abs(Number(priorReports.delta))} fewer reports than the prior period`:'Report volume is about the same as the prior period';

  shell(`
    <div class="simple-page-head"><div><span class="workflow-eyebrow">Management view</span><h2>Safety trends</h2><p>Use this to answer three questions, then go back to the underlying work.</p></div>${can('analytics.export')?'<button class="secondary" id="analytics-export">Export CSV</button>':''}</div>
    <section class="panel compact-filter"><div class="analytics-filters"><div class="field"><label>Period</label><select id="analytics-days"><option value="30" ${Number(filters.days)===30?'selected':''}>30 days</option><option value="90" ${Number(filters.days)===90?'selected':''}>90 days</option><option value="365" ${Number(filters.days)===365?'selected':''}>12 months</option></select></div><div class="field"><label>Facility</label><select id="analytics-facility"><option value="">All visible facilities</option>${facilities.filter(f=>f.active).map(f=>`<option value="${escapeHtml(f.id)}" ${filters.facilityId===f.id?'selected':''}>${escapeHtml(f.name)}</option>`).join('')}</select></div></div></section>
    <section class="panel decision-panel">
      <div class="decision-row"><span><b>1</b><strong>Is safety activity changing?</strong><small>${escapeHtml(reportDirection)} · ${analyticsNumber(s.incidents?.total,0)} incident${Number(s.incidents?.total||0)===1?'':'s'} in this period.</small></span><em>${analyticsNumber(s.reports?.total,0)} reports</em></div>
      <div class="decision-row"><span><b>2</b><strong>Are fixes closing?</strong><small>${analyticsNumber(s.corrective?.overdue,0)} overdue · average closure ${analyticsNumber(s.corrective?.avgClosureDays,1)} days.</small></span><em>${analyticsNumber(s.corrective?.open,0)} open</em></div>
      <div class="decision-row"><span><b>3</b><strong>Are required activities getting done?</strong><small>${analyticsPercent(s.training?.completionPct)} training · ${analyticsPercent(s.compliance?.completionPct)} compliance verified.</small></span><em>${analyticsPercent(s.inspections?.completionPct)} inspections</em></div>
    </section>
    <section class="panel"><div class="panel-head"><div><h3>What deserves attention</h3><p class="muted">Rule-based signals from the records—not a compliance determination.</p></div><button class="primary" type="button" data-analytics-work>Open Safety Work</button></div>${insights.length?`<div class="analytics-insights">${insights.map(analyticsInsightHtml).join('')}</div>`:'<div class="empty compact"><strong>No unusual attention signals in this period.</strong></div>'}</section>
  `);

  const reload=async()=>{state.data.analyticsFilters={days:Number(document.querySelector('#analytics-days').value),facilityId:document.querySelector('#analytics-facility').value};await loadPage('analytics');};
  document.querySelector('#analytics-days')?.addEventListener('change',reload);
  document.querySelector('#analytics-facility')?.addEventListener('change',reload);
  document.querySelector('[data-analytics-work]')?.addEventListener('click',()=>loadPage('safety-work'));
  document.querySelector('#analytics-export')?.addEventListener('click',async()=>{const q=new URLSearchParams({days:String(filters.days||90)});if(filters.facilityId)q.set('facilityId',filters.facilityId);const btn=document.querySelector('#analytics-export');btn.disabled=true;try{await downloadApiFile(`/api/analytics/export.csv?${q}`,`safety-trends-${a.range.endDate}.csv`);setFlash('success','Safety trends CSV exported.');}catch(err){setFlash('error',err.message);}finally{btn.disabled=false;}});
}

function assistantWidgetMarkup() {
  const payload=state.data.assistant||{conversations:[],suggestedQuestions:[]};
  const conversation=state.data.assistantConversation||null;
  const messages=conversation?.messages||[];
  const facilities=state.data.assistantFacilities||[];
  const selectedFacility=state.data.assistantFacilityId??conversation?.conversation?.facilityId??'';
  return `
    <button class="assistant-fab ${state.assistantOpen?'open':''}" id="assistant-fab" type="button" aria-label="${state.assistantOpen?'Close Safety Assistant':'Open Safety Assistant'}">${state.assistantOpen?'×':assistantRobotIconMarkup()}</button>
    ${state.assistantOpen?`<aside class="assistant-widget" aria-label="Safety Assistant">
      <div class="assistant-widget-head"><div><strong>Safety Assistant</strong><span>Ask about records in this workspace</span></div><button type="button" class="ghost compact" id="assistant-widget-new">New</button></div>
      ${state.assistantLoading?'<div class="assistant-widget-loading"><div class="spinner"></div><span>Loading…</span></div>':`
        <div class="assistant-widget-context"><select id="assistant-widget-facility" aria-label="Facility context"><option value="">All visible facilities</option>${facilities.filter((f)=>f.active!==false).map((f)=>`<option value="${escapeHtml(f.id)}" ${selectedFacility===f.id?'selected':''}>${escapeHtml(f.name)}</option>`).join('')}</select></div>
        <div class="assistant-widget-messages" id="assistant-widget-messages">${messages.length?messages.slice(-8).map(assistantMessageHtml).join(''):`<div class="assistant-widget-welcome">${assistantRobotIconMarkup()}<strong>How can I help?</strong><span>Ask about overdue fixes, documented training, open hazards, inspections, incidents, equipment, or compliance work.</span></div>`}</div>
        ${!messages.length && (payload.suggestedQuestions||[]).length?`<div class="assistant-widget-suggestions">${payload.suggestedQuestions.slice(0,3).map((q)=>`<button type="button" data-assistant-widget-question="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('')}</div>`:''}
        <form id="assistant-widget-form" class="assistant-widget-form"><textarea name="question" rows="2" maxlength="2000" placeholder="Ask Safety Assistant…" required></textarea><button class="primary" type="submit">Ask</button></form>
      `}
    </aside>`:''}`;
}

async function ensureAssistantWidgetData() {
  if (!can('assistant.use')) return;
  if (state.data.assistantWidgetLoaded) return;
  state.assistantLoading=true;
  if (state.me?.authenticated) render();
  try {
    const [assistant,facilities]=await Promise.all([api('/api/assistant/conversations'),api('/api/facilities')]);
    state.data.assistant=assistant;
    state.data.assistantFacilities=facilities.facilities||[];
    state.data.assistantWidgetLoaded=true;
  } finally {
    state.assistantLoading=false;
  }
}

async function openAssistantWidget() {
  state.assistantOpen=true;
  render();
  try {
    await ensureAssistantWidgetData();
    render();
    window.setTimeout(()=>{const box=document.querySelector('#assistant-widget-messages');if(box)box.scrollTop=box.scrollHeight;},0);
  } catch(err) {
    state.flash={type:'error',message:err.message};
    render();
  }
}

function bindAssistantWidget() {
  document.querySelector('#assistant-fab')?.addEventListener('click',async()=>{
    if(state.assistantOpen){state.assistantOpen=false;render();return;}
    await openAssistantWidget();
  });
  document.querySelector('#assistant-widget-new')?.addEventListener('click',()=>{
    state.data.assistantConversationId=null;
    state.data.assistantConversation=null;
    state.data.assistantFacilityId='';
    render();
  });
  document.querySelector('#assistant-widget-facility')?.addEventListener('change',(event)=>{state.data.assistantFacilityId=event.target.value;});
  document.querySelectorAll('[data-assistant-widget-question]').forEach((button)=>button.addEventListener('click',()=>{
    const textarea=document.querySelector('#assistant-widget-form textarea[name="question"]');
    if(textarea){textarea.value=button.dataset.assistantWidgetQuestion||'';textarea.focus();}
  }));
  document.querySelectorAll('.assistant-widget [data-assistant-page]').forEach((button)=>button.addEventListener('click',()=>{
    state.assistantOpen=false;
    loadPage(button.dataset.assistantPage);
  }));
  document.querySelector('#assistant-widget-form')?.addEventListener('submit',async(event)=>{
    event.preventDefault();
    const form=event.currentTarget;
    const question=String(new FormData(form).get('question')||'').trim();
    if(!question)return;
    const button=form.querySelector('button[type="submit"]');
    button.disabled=true;
    try{
      const result=await api('/api/assistant/ask',{method:'POST',body:JSON.stringify({question,conversationId:state.data.assistantConversationId||null,facilityId:state.data.assistantFacilityId||null})});
      state.data.assistantConversationId=result.conversationId;
      const [list,detail]=await Promise.all([api('/api/assistant/conversations'),api(`/api/assistant/conversations/${encodeURIComponent(result.conversationId)}`)]);
      state.data.assistant=list;
      state.data.assistantConversation=detail;
      state.data.assistantWidgetLoaded=true;
      render();
      window.setTimeout(()=>{const box=document.querySelector('#assistant-widget-messages');if(box)box.scrollTop=box.scrollHeight;},0);
    }catch(err){state.flash={type:'error',message:err.message};render();}
  });
}

function assistantTextHtml(value) {
  return escapeHtml(value || '').replaceAll('\n', '<br>');
}

function assistantCitationHtml(citation) {
  const meta = [citation.sourceType?.replaceAll('_',' '), citation.facilityName, citation.detail].filter(Boolean).join(' · ');
  const action = citation.externalUrl
    ? `<a class="assistant-citation-link" href="${escapeHtml(citation.externalUrl)}" target="_blank" rel="noopener">Official source</a>`
    : citation.page ? `<button class="assistant-citation-link" type="button" data-assistant-page="${escapeHtml(citation.page)}">Open record area</button>` : '';
  return `<div class="assistant-citation"><div><strong>${escapeHtml(citation.label)}</strong><span>${escapeHtml(meta)}</span></div>${action}</div>`;
}

function assistantMessageHtml(message) {
  const isUser = message.role === 'USER';
  return `<div class="assistant-message ${isUser ? 'user' : 'assistant'}">
    <div class="assistant-message-label">${isUser ? 'You' : 'Safety Assistant'}${message.intent ? ` · ${escapeHtml(message.intent.replaceAll('_',' ').toLowerCase())}` : ''}</div>
    <div class="assistant-message-body">${assistantTextHtml(message.content)}</div>
    ${!isUser && (message.citations || []).length ? `<div class="assistant-citations"><div class="assistant-citations-title">Sources used</div>${message.citations.map(assistantCitationHtml).join('')}</div>` : ''}
    ${!isUser && message.boundary ? `<div class="assistant-boundary">${escapeHtml(message.boundary)}</div>` : ''}
  </div>`;
}

async function openAssistantConversation(conversationId) {
  state.data.assistantConversationId = conversationId;
  state.data.assistantConversation = await api(`/api/assistant/conversations/${encodeURIComponent(conversationId)}`);
  render();
}

function renderAssistant() {
  const payload = state.data.assistant || { conversations: [], suggestedQuestions: [] };
  const conversation = state.data.assistantConversation || null;
  const facilities = state.data.assistantFacilities || [];
  const selectedFacility = state.data.assistantFacilityId ?? conversation?.conversation?.facilityId ?? '';
  const messages = conversation?.messages || [];
  shell(`
    <div class="page-head">
      <div><h2>Safety Assistant</h2><p>Ask natural-language questions about the safety records and controlled references your account is allowed to see.</p></div>
      <div class="page-actions"><button class="secondary" id="assistant-new">New conversation</button></div>
    </div>
    <div class="alert info">Safety Assistant is evidence-grounded and permission-aware. It does not make legal applicability, OSHA recordability, medical, or compliance determinations.</div>
    <div class="assistant-layout">
      <aside class="panel assistant-history-panel">
        <div class="panel-head"><h3>Recent conversations</h3><span class="badge">Private to you</span></div>
        <div class="assistant-history">
          ${(payload.conversations || []).length ? payload.conversations.map((c) => `<button type="button" class="assistant-history-item ${conversation?.conversation?.id === c.id ? 'active' : ''}" data-assistant-conversation="${escapeHtml(c.id)}"><strong>${escapeHtml(c.title)}</strong><span>${escapeHtml(c.facilityName || 'All visible facilities')} · ${Number(c.messageCount || 0)} messages · ${escapeHtml(formatDate(c.updatedAt, true))}</span></button>`).join('') : '<div class="empty compact">No assistant conversations yet.</div>'}
        </div>
      </aside>
      <section class="panel assistant-chat-panel">
        <div class="assistant-chat-head">
          <div><h3>${conversation ? escapeHtml(conversation.conversation.title) : 'Ask about your safety program'}</h3><p class="muted">Answers use live records in this organization and preserve citations with the conversation.</p></div>
          <div class="field assistant-facility-field"><label>Facility context</label><select id="assistant-facility"><option value="">All visible facilities</option>${facilities.filter((f)=>f.active !== false).map((f)=>`<option value="${escapeHtml(f.id)}" ${selectedFacility === f.id ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}</select></div>
        </div>
        <div class="assistant-messages" id="assistant-messages">
          ${messages.length ? messages.map(assistantMessageHtml).join('') : `<div class="assistant-welcome">${assistantRobotIconMarkup()}<h3>What do you need to know?</h3><p>Ask plain-language questions about overdue fixes, open hazards, documented training, inspections, incidents, equipment, or compliance work.</p></div>`}
        </div>
        <div class="assistant-suggestions">${(payload.suggestedQuestions || []).map((q)=>`<button type="button" class="ghost assistant-suggestion" data-assistant-question="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('')}</div>
        <form id="assistant-form" class="assistant-composer">
          <textarea name="question" maxlength="2000" rows="3" placeholder="Ask a safety question…" required></textarea>
          <button class="primary" type="submit">Ask</button>
        </form>
      </section>
    </div>`);

  document.querySelectorAll('[data-assistant-conversation]').forEach((button) => button.addEventListener('click', async () => {
    try { await openAssistantConversation(button.dataset.assistantConversation); } catch (err) { setFlash('error', err.message); }
  }));
  document.querySelector('#assistant-new')?.addEventListener('click', () => {
    state.data.assistantConversationId = null;
    state.data.assistantConversation = null;
    state.data.assistantFacilityId = '';
    render();
  });
  document.querySelector('#assistant-facility')?.addEventListener('change', (event) => { state.data.assistantFacilityId = event.target.value; });
  document.querySelectorAll('[data-assistant-question]').forEach((button) => button.addEventListener('click', () => {
    const textarea = document.querySelector('#assistant-form textarea[name="question"]');
    if (textarea) { textarea.value = button.dataset.assistantQuestion || ''; textarea.focus(); }
  }));
  document.querySelectorAll('[data-assistant-page]').forEach((button) => button.addEventListener('click', () => loadPage(button.dataset.assistantPage)));
  document.querySelector('#assistant-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const question = String(new FormData(form).get('question') || '').trim();
    if (!question) return;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await api('/api/assistant/ask', { method:'POST', body:JSON.stringify({ question, conversationId: state.data.assistantConversationId || null, facilityId: state.data.assistantFacilityId || null }) });
      state.data.assistantConversationId = result.conversationId;
      const [list, detail] = await Promise.all([api('/api/assistant/conversations'), api(`/api/assistant/conversations/${encodeURIComponent(result.conversationId)}`)]);
      state.data.assistant = list;
      state.data.assistantConversation = detail;
      form.reset();
      render();
      window.setTimeout(() => { const box = document.querySelector('#assistant-messages'); if (box) box.scrollTop = box.scrollHeight; }, 0);
    } catch (err) { setFlash('error', err.message); }
    finally { button.disabled = false; }
  });
}


function renderTasks() {
  const tasks = (state.data.tasks || []).filter((task) => !task.sourceType);
  shell(`
    <div class="page-head">
      <div><h2>Other follow-up</h2><p>Use this only for standalone work that does not belong to a report, inspection, incident, corrective action, training item, compliance item, permit, JSA/JHA, or emergency drill.</p></div>
      ${can('tasks.create') ? '<div class="page-actions"><button class="primary" id="new-task">Add other follow-up</button></div>' : ''}
    </div>
    <div class="alert info"><strong>Most safety work should not start here.</strong> Open <button type="button" class="ghost" data-go-safety-work>Safety Work</button> so the source record, evidence, due date, and closure history stay connected automatically.</div>
    <section class="panel">
      <div class="task-filters">
        <div class="field"><label>Status</label><select id="task-filter-status"><option value="">All statuses</option>${Object.entries(TASK_STATUS_LABELS).map(([v,l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
        <div class="field"><label>Priority</label><select id="task-filter-priority"><option value="">All priorities</option>${Object.entries(TASK_PRIORITY_LABELS).map(([v,l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
        <div class="field"><label>Assignment</label><select id="task-filter-mine"><option value="">All standalone follow-up</option><option value="mine">Assigned to me</option></select></div>
      </div>
      <div id="task-results">${tasks.length ? taskTableHtml(tasks) : `<div class="empty-action"><strong>No standalone follow-up. That is normal—work created from reports, inspections, incidents, corrective actions, training, compliance, permits, JSA/JHA, and drills stays with its source record in Safety Work.</strong>${can('tasks.create')?'<button class="secondary" id="new-task-empty">Add other follow-up</button>':''}</div>`}</div>
    </section>`);

  const applyFilters = () => {
    const status = document.querySelector('#task-filter-status')?.value || '';
    const priority = document.querySelector('#task-filter-priority')?.value || '';
    const mine = document.querySelector('#task-filter-mine')?.value || '';
    const userId = state.me.user.id;
    const filtered = tasks.filter((t) => (!status || t.status === status) && (!priority || t.priority === priority) && (!mine || t.assignedToUserId === userId));
    document.querySelector('#task-results').innerHTML = filtered.length ? taskTableHtml(filtered) : '<div class="empty">No standalone follow-up matches these filters.</div>';
    bindTaskOpenButtons();
  };
  ['#task-filter-status','#task-filter-priority','#task-filter-mine'].forEach((selector) => document.querySelector(selector)?.addEventListener('change', applyFilters));
  document.querySelector('#new-task')?.addEventListener('click', openTaskCreateModal);
  document.querySelector('#new-task-empty')?.addEventListener('click', openTaskCreateModal);
  document.querySelector('[data-go-safety-work]')?.addEventListener('click', () => loadPage('safety-work'));
  bindTaskOpenButtons();
}

function taskTableHtml(tasks) {
  if (!tasks.length) return '<div class="empty">No tasks match this view.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Work</th><th>Facility</th><th>Assigned</th><th>Priority</th><th>Status</th><th>Due</th></tr></thead><tbody>
    ${tasks.map((t) => `<tr class="clickable-row" data-open-task="${escapeHtml(t.id)}">
      <td><strong>${escapeHtml(t.title)}</strong><div class="muted">${escapeHtml(TASK_CATEGORY_LABELS[t.category] || t.category)}</div></td>
      <td>${escapeHtml(t.facilityName || 'Organization-wide')}</td>
      <td>${escapeHtml(t.assignedToName || 'Unassigned')}</td>
      <td>${taskPriorityBadge(t.priority)}</td>
      <td>${taskStatusBadge(t.status, t.overdue)}</td>
      <td>${t.dueDate ? escapeHtml(formatDate(t.dueDate)) : '—'}</td>
    </tr>`).join('')}
  </tbody></table></div>`;
}

function bindTaskOpenButtons() {
  document.querySelectorAll('[data-open-task]').forEach((el) => {
    el.addEventListener('click', () => openTaskDetailModal(el.dataset.openTask));
  });
}

async function openTaskCreateModal() {
  try {
    await ensureTaskReferenceData();
    state.modal = { type: 'task-create' };
    render();
    document.querySelector('#task-create-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = Object.fromEntries(new FormData(form));
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        const result = await api('/api/tasks', { method: 'POST', body: JSON.stringify(data) });
        state.modal = null;
        await loadPage('tasks');
        setFlash('success', `Task created: ${result.task.title}`);
      } catch (err) {
        document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
        button.disabled = false;
      }
    });
  } catch (err) {
    setFlash('error', err.message);
  }
}

async function openTaskDetailModal(taskId) {
  try {
    await ensureTaskReferenceData();
    const detail = await api(`/api/tasks/${encodeURIComponent(taskId)}`);
    // A training task is the training itself, so there is nothing to stop at in between.
    if (detail.linkedTrainingAssignment) return await openTrainingAssignment(detail.linkedTrainingAssignment.id);
    state.modal = { type: 'task-detail', detail };
    render();
    bindTaskDetailActions(taskId);
  } catch (err) {
    setFlash('error', err.message);
  }
}

function bindTaskDetailActions(taskId) {
  document.querySelector('#task-edit-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api(`/api/tasks/${encodeURIComponent(taskId)}`, { method: 'PATCH', body: JSON.stringify(data) });
      await refreshTaskAfterChange(taskId, 'Task updated.');
    } catch (err) {
      document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
      button.disabled = false;
    }
  });
  document.querySelector('#task-status-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = new FormData(event.currentTarget).get('status');
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api(`/api/tasks/${encodeURIComponent(taskId)}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await refreshTaskAfterChange(taskId, 'Task status updated.');
    } catch (err) {
      document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
      button.disabled = false;
    }
  });
  document.querySelector('#task-comment-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = new FormData(event.currentTarget).get('body');
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api(`/api/tasks/${encodeURIComponent(taskId)}/comments`, { method: 'POST', body: JSON.stringify({ body }) });
      await refreshTaskAfterChange(taskId, 'Comment added.');
    } catch (err) {
      document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
      button.disabled = false;
    }
  });
  document.querySelector('[data-open-task-corrective]')?.addEventListener('click', async (event) => {
    const correctiveActionId = event.currentTarget.dataset.openTaskCorrective;
    state.modal = null;
    await loadPage('corrective');
    await openCorrectiveDetailModal(correctiveActionId);
  });
  document.querySelector('[data-open-task-compliance]')?.addEventListener('click', async (event) => {
    const instanceId = event.currentTarget.dataset.openTaskCompliance;
    state.modal = null;
    await loadPage('compliance');
    await openComplianceInstanceModal(instanceId);
  });
  document.querySelector('[data-open-task-certification]')?.addEventListener('click', async (event) => {
    const certificationId = event.currentTarget.dataset.openTaskCertification;
    state.modal = null;
    await loadPage('training');
    await openCertificationModal(certificationId);
  });
  document.querySelector('[data-open-task-document]')?.addEventListener('click', async (event) => {
    const documentId = event.currentTarget.dataset.openTaskDocument;
    state.modal = null;
    await loadPage('documents');
    await openDocumentDetailModal(documentId);
  });
  document.querySelector('[data-open-task-inspection]')?.addEventListener('click', async (event) => {
    const runId = event.currentTarget.dataset.openTaskInspection;
    state.modal = null;
    await loadPage('inspections');
    await openInspectionRunModal(runId);
  });
  document.querySelector('[data-open-task-incident]')?.addEventListener('click', async (event) => {
    const incidentId = event.currentTarget.dataset.openTaskIncident;
    state.modal = null;
    await loadPage('incidents');
    await openIncidentDetailModal(incidentId);
  });
}

async function refreshTaskAfterChange(taskId, message) {
  const detail = await api(`/api/tasks/${encodeURIComponent(taskId)}`);
  state.modal = { type: 'task-detail', detail };
  if (state.page === 'tasks') state.data.tasks = (await api('/api/tasks')).tasks;
  if (state.page === 'dashboard') state.data.dashboard = await api('/api/dashboard');
  state.flash = { type: 'success', message };
  render();
  bindTaskDetailActions(taskId);
}



function complianceStatusBadge(status, overdue = false) {
  if (overdue) return '<span class="badge red">Overdue</span>';
  const cls = status === 'VERIFIED' ? 'green' : status === 'COMPLETED' ? 'amber' : status === 'SKIPPED' ? 'red' : '';
  return `<span class="badge ${cls}">${escapeHtml(COMPLIANCE_STATUS_LABELS[status] || status)}</span>`;
}

function applicabilityBadge(status, suggestion = 'REVIEW') {
  const cls = status === 'APPLICABLE' ? 'green' : status === 'NOT_APPLICABLE' ? '' : 'amber';
  const hint = status === 'PENDING_REVIEW' && suggestion === 'LIKELY_APPLICABLE' ? ' · profile suggests review' : '';
  return `<span class="badge ${cls}">${escapeHtml(APPLICABILITY_LABELS[status] || status)}${escapeHtml(hint)}</span>`;
}

function complianceAssigneeOptions(selected = '') {
  const assignees = state.data.compliance?.assignees || [];
  return `<option value="">Unassigned</option>${assignees.map((p) => `<option value="${escapeHtml(p.userId)}" ${p.userId === selected ? 'selected' : ''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}`;
}

function complianceInstanceTable(instances) {
  if (!instances.length) return '<div class="empty">No generated compliance calendar items match this view.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Requirement</th><th>Facility</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead><tbody>
    ${instances.map((i) => `<tr class="clickable-row" data-open-compliance-instance="${escapeHtml(i.id)}">
      <td><strong>${escapeHtml(i.citation)}</strong><div class="muted">${escapeHtml(i.title)}</div></td>
      <td>${escapeHtml(i.facilityName || '—')}</td>
      <td>${escapeHtml(i.assignedToName || 'Unassigned')}</td>
      <td>${escapeHtml(formatDate(i.dueDate))}</td>
      <td>${complianceStatusBadge(i.status, i.overdue)}</td>
    </tr>`).join('')}
  </tbody></table></div>`;
}

function requirementTable(requirements) {
  if (!requirements.length) return '<div class="empty">No regulatory requirements have been added yet.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Agency / citation</th><th>Requirement</th><th>Frequency</th><th>Source review</th><th>Status</th></tr></thead><tbody>
    ${requirements.map((r) => `<tr class="${can('compliance.manage') ? 'clickable-row' : ''}" ${can('compliance.manage') ? `data-edit-requirement="${escapeHtml(r.id)}"` : ''}>
      <td><strong>${escapeHtml(r.agency)}</strong><div class="muted">${escapeHtml(r.citation)}</div><div class="muted">${escapeHtml(r.topic || 'General')}</div></td>
      <td><strong>${escapeHtml(r.title)}</strong><div class="muted">${escapeHtml(r.jurisdiction)}${r.libraryManaged ? ` · Managed ${escapeHtml(r.libraryRelease || '')}` : r.starter ? ' · Starter reference' : ' · Custom'}</div>${r.lastChangeSummary ? `<div class="muted">${escapeHtml(r.lastChangeSummary)}</div>` : ''}</td>
      <td>${escapeHtml(r.recurrenceLabel || RECURRENCE_LABELS[r.recurrenceType] || r.recurrenceType)}</td>
      <td>${r.libraryManaged ? `${r.reviewStatus === 'REVIEWED' ? '<span class="badge green">Reviewed</span>' : '<span class="badge amber">Review needed</span>'}<div class="muted">Source checked ${escapeHtml(r.sourceCheckedAt ? formatDate(r.sourceCheckedAt) : '—')}</div>` : '<span class="badge">Organization-managed</span>'}</td>
      <td>${r.active ? '<span class="badge green">Active</span>' : '<span class="badge">Inactive</span>'}</td>
    </tr>`).join('')}
  </tbody></table></div>`;
}

function regulatoryLibraryPanel(c) {
  const lib = c.regulatoryLibrary || {};
  const release = lib.currentRelease || {};
  const openAlerts = (lib.alerts || []).filter((a) => a.status === 'OPEN');
  const overlays = lib.overlays || [];
  return `<section class="panel">
    <div class="panel-head"><div><h3>Managed regulatory library</h3><p class="muted">Versioned official-source references with human applicability/review controls. The library supports EHS review; it does not make legal compliance determinations.</p></div>${can('compliance.manage') ? '<button class="secondary" id="regulatory-library-sync">Check packaged library</button>' : ''}</div>
    <div class="cards task-stats">
      <div class="stat-card"><div class="label">Library release</div><div class="value small-value">${escapeHtml(release.label || '—')}</div><div class="sub">Verified ${escapeHtml(release.verifiedOn ? formatDate(release.verifiedOn) : '—')}</div></div>
      <div class="stat-card"><div class="label">Managed references</div><div class="value">${(c.requirements || []).filter((r)=>r.libraryManaged).length}</div><div class="sub">OSHA · EPA · DOT/PHMSA</div></div>
      <div class="stat-card"><div class="label">Needs source review</div><div class="value ${lib.reviewNeeded ? 'danger-text' : ''}">${lib.reviewNeeded || 0}</div><div class="sub">Human review still required</div></div>
      <div class="stat-card"><div class="label">Open change alerts</div><div class="value ${lib.openAlerts ? 'danger-text' : ''}">${lib.openAlerts || 0}</div><div class="sub">Staged; never auto-applied</div></div>
    </div>
    <div class="task-section"><h4>Jurisdiction overlays</h4>${overlays.length ? `<div class="table-wrap"><table><thead><tr><th>Facility</th><th>OSHA jurisdiction</th><th>Review</th><th>Notes</th></tr></thead><tbody>${overlays.map((o)=>`<tr><td>${escapeHtml(o.facilityName)}</td><td><strong>${escapeHtml(o.jurisdictionCode)}</strong><div class="muted">${escapeHtml(o.coverageType.replaceAll('_',' '))}</div></td><td>${o.reviewRequired?'<span class="badge amber">State overlay review</span>':'<span class="badge green">Federal baseline</span>'}</td><td>${escapeHtml(o.notes)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty compact">No facility jurisdiction overlays are available yet.</div>'}</div>
    ${can('compliance.manage') ? `<div class="task-section"><h4>Regulatory change review</h4>${openAlerts.length ? `<div class="task-list">${openAlerts.map((a)=>`<div class="task-row"><div class="task-row-main"><strong>${escapeHtml(a.canonicalKey)}</strong><span>${escapeHtml(a.summary)}</span><span>${escapeHtml(a.currentVersionLabel || 'Current')} → ${escapeHtml(a.proposedVersionLabel)}</span></div><div class="button-row"><button class="secondary" data-reg-alert-dismiss="${escapeHtml(a.id)}">Keep current</button><button class="primary" data-reg-alert-accept="${escapeHtml(a.id)}">Accept update</button></div></div>`).join('')}</div>` : '<div class="empty compact">No staged regulatory changes are waiting for review.</div>'}</div>` : ''}
  </section>`;
}


function applicabilityTable(rows, requirements) {
  const reqById = new Map(requirements.map((r) => [r.id, r]));
  if (!rows.length) return '<div class="empty">No facility applicability records are available.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Facility</th><th>Requirement</th><th>Profile signal</th><th>Decision</th><th>Owner</th></tr></thead><tbody>
    ${rows.map((a) => {
      const r = reqById.get(a.requirementId) || {};
      const suggestion = a.suggestion === 'LIKELY_APPLICABLE' ? 'Likely review needed' : a.suggestion === 'LIKELY_NOT_APPLICABLE' ? 'Likely not applicable' : 'Needs EHS review';
      return `<tr class="${can('compliance.manage') ? 'clickable-row' : ''}" ${can('compliance.manage') ? `data-edit-applicability="${escapeHtml(a.id)}"` : ''}>
        <td>${escapeHtml(a.facilityName)}</td>
        <td><strong>${escapeHtml(r.citation || '')}</strong><div class="muted">${escapeHtml(r.title || '')}</div></td>
        <td><span class="badge">${escapeHtml(suggestion)}</span></td>
        <td>${applicabilityBadge(a.status, a.suggestion)}${a.startDate ? `<div class="muted">Starts ${escapeHtml(formatDate(a.startDate))}</div>` : ''}</td>
        <td>${escapeHtml(a.assignedToName || 'Unassigned')}</td>
      </tr>`;
    }).join('')}
  </tbody></table></div>`;
}

function profileCards(profiles) {
  if (!profiles.length) return '<div class="empty">Add a facility before building a compliance profile.</div>';
  const overlays = state.data.compliance?.regulatoryLibrary?.overlays || [];
  return `<div class="cards profile-cards">${profiles.map((p) => {
    const enabled = Object.entries(p.attributes || {}).filter(([, value]) => value === true).map(([key]) => PROFILE_ATTRIBUTE_LABELS[key] || key);
    const overlay = overlays.find((o)=>o.facilityId===p.facilityId);
    return `<div class="panel compact-panel"><div class="panel-head"><div><h3>${escapeHtml(p.facilityName)}</h3><p class="muted">${p.naicsCode ? `NAICS ${escapeHtml(p.naicsCode)}` : 'NAICS not set'}${p.employeeCount != null ? ` · ${p.employeeCount} employees` : ''}${p.state ? ` · ${escapeHtml(p.state)}` : ''}</p></div>${can('compliance.manage') ? `<button class="secondary" data-edit-profile="${escapeHtml(p.facilityId)}">Edit profile</button>` : ''}</div>${overlay ? `<p class="muted"><strong>OSHA:</strong> ${escapeHtml(overlay.coverageType.replaceAll('_',' '))}${overlay.reviewRequired?' · State overlay review required':''}</p>` : ''}<p class="muted">${enabled.length ? escapeHtml(enabled.join(' · ')) : 'No applicability questionnaire signals selected yet.'}</p></div>`;
  }).join('')}</div>`;
}


function renderCompliance() {
  const c = state.data.compliance;
  if (!c) return shell('<div class="loading"><div class="spinner"></div></div>');
  const s = c.summary || {};
  const openCount = Number(s.open || 0);
  const overdueCount = Number(s.overdue || 0);
  const pendingCount = Number(s.pendingReview || 0);

  shell(`
    <div class="simple-page-head">
      <div><span class="workflow-eyebrow">Programs</span><h2>Compliance program</h2><p>Maintain what applies and how often it is required. Actual due work is completed from Safety Work.</p></div>
      ${can('compliance.manage') ? '<button class="primary" id="compliance-new-requirement">Add requirement</button>' : ''}
    </div>

    ${(openCount || overdueCount || pendingCount) ? `<section class="compact-callout"><div><strong>${overdueCount ? `${overdueCount} overdue · ` : ''}${openCount} open compliance item${openCount===1?'':'s'}</strong><span>${pendingCount ? `${pendingCount} applicability decision${pendingCount===1?'':'s'} still need review. ` : ''}Open Safety Work to complete assigned obligations.</span></div><button class="secondary" type="button" data-compliance-work>Open Safety Work</button></section>` : ''}

    <section class="panel">
      <div class="panel-head"><div><h3>Requirements</h3><p class="muted">The recurring requirements your organization has chosen to manage in SafetyOps.</p></div>${can('compliance.manage')?'<button class="secondary" id="compliance-generate">Refresh due work</button>':''}</div>
      ${requirementTable(c.requirements || [])}
    </section>

    <details class="secondary-records"><summary>Applicability & facility profiles</summary><div class="secondary-records-body">
      <section class="task-section"><h4>Facility applicability</h4>${applicabilityTable(c.applicability || [], c.requirements || [])}</section>
      <section class="task-section"><h4>Facility profiles</h4>${profileCards(c.profiles || [])}</section>
    </div></details>

    <details class="secondary-records"><summary>Regulatory reference library</summary><div class="secondary-records-body">${regulatoryLibraryPanel(c)}</div></details>

    <details class="secondary-records"><summary>Compliance work history</summary><div class="secondary-records-body">${complianceInstanceTable(c.instances || [])}</div></details>
  `);

  document.querySelector('[data-compliance-work]')?.addEventListener('click',()=>loadPage('safety-work'));
  document.querySelector('#compliance-generate')?.addEventListener('click', async () => {
    try {
      const result = await api('/api/compliance/generate', { method: 'POST', body: '{}' });
      await loadPage('compliance');
      setFlash('success', result.created ? `${result.created} compliance calendar item${result.created === 1 ? '' : 's'} generated.` : 'Compliance calendar is already current.');
    } catch (err) { setFlash('error', err.message); }
  });
  document.querySelector('#regulatory-library-sync')?.addEventListener('click', async () => {
    try { const result = await api('/api/compliance/library/sync', { method: 'POST', body: '{}' }); await refreshCompliance(`Regulatory library ${result.release} checked: ${result.created} added, ${result.upgraded} upgraded, ${result.alertsCreated} change alert${result.alertsCreated === 1 ? '' : 's'}.`); } catch (err) { setFlash('error', err.message); }
  });
  document.querySelectorAll('[data-reg-alert-accept]').forEach((button)=>button.addEventListener('click',async(event)=>{ try { await api(`/api/compliance/library/alerts/${encodeURIComponent(event.currentTarget.dataset.regAlertAccept)}/review`,{method:'POST',body:JSON.stringify({action:'ACCEPT'})}); await refreshCompliance('Regulatory library update accepted and marked for human source review.'); } catch(err){setFlash('error',err.message);} }));
  document.querySelectorAll('[data-reg-alert-dismiss]').forEach((button)=>button.addEventListener('click',async(event)=>{ try { await api(`/api/compliance/library/alerts/${encodeURIComponent(event.currentTarget.dataset.regAlertDismiss)}/review`,{method:'POST',body:JSON.stringify({action:'DISMISS'})}); await refreshCompliance('Regulatory change kept at the current local version.'); } catch(err){setFlash('error',err.message);} }));
  document.querySelector('#compliance-new-requirement')?.addEventListener('click', () => openRequirementModal());
  document.querySelectorAll('[data-edit-requirement]').forEach((row) => row.addEventListener('click', () => openRequirementModal(row.dataset.editRequirement)));
  document.querySelectorAll('[data-edit-applicability]').forEach((row) => row.addEventListener('click', () => openApplicabilityModal(row.dataset.editApplicability)));
  document.querySelectorAll('[data-edit-profile]').forEach((button) => button.addEventListener('click', () => openComplianceProfileModal(button.dataset.editProfile)));
  bindComplianceInstanceRows();
}

function bindComplianceInstanceRows() {
  document.querySelectorAll('[data-open-compliance-instance]').forEach((row) => row.addEventListener('click', () => openComplianceInstanceModal(row.dataset.openComplianceInstance)));
}

async function refreshCompliance(message = null) {
  state.data.compliance = await api('/api/compliance');
  state.modal = null;
  state.flash = message ? { type: 'success', message } : state.flash;
  render();
}

function openRequirementModal(requirementId = null) {
  const requirement = requirementId ? (state.data.compliance?.requirements || []).find((r) => r.id === requirementId) : null;
  state.modal = { type: 'compliance-requirement', requirement };
  render();
  document.querySelector('#regulatory-mark-reviewed')?.addEventListener('click', async () => {
    try { await api(`/api/compliance/requirements/${encodeURIComponent(requirement.id)}/review`, { method:'POST', body: JSON.stringify({ outcome:'CONFIRMED', notes:'Reviewed against the linked official source.' }) }); await refreshCompliance('Regulatory source review recorded.'); } catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; }
  });
  document.querySelector('#compliance-requirement-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const payload = {
      agency: data.agency, jurisdiction: data.jurisdiction, citation: data.citation, title: data.title,
      description: data.description, sourceUrl: data.sourceUrl, effectiveDate: data.effectiveDate || null,
      versionLabel: data.versionLabel, recurrenceType: data.recurrenceType,
      recurrenceInterval: Number(data.recurrenceInterval || 1), evidenceRequired: new FormData(form).get('evidenceRequired') === 'on',
      evidenceDescription: data.evidenceDescription, applicabilityQuestion: data.applicabilityQuestion,
      defaultPriority: data.defaultPriority, active: new FormData(form).get('active') === 'on'
    };
    const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try {
      await api(requirement ? `/api/compliance/requirements/${encodeURIComponent(requirement.id)}` : '/api/compliance/requirements', { method: requirement ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
      await refreshCompliance(requirement ? 'Requirement updated.' : 'Requirement added for facility applicability review.');
    } catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
}

function openApplicabilityModal(applicabilityId) {
  const a = (state.data.compliance?.applicability || []).find((row) => row.id === applicabilityId);
  const r = (state.data.compliance?.requirements || []).find((row) => row.id === a?.requirementId);
  if (!a || !r) return;
  state.modal = { type: 'compliance-applicability', applicability: a, requirement: r };
  render();
  document.querySelector('#compliance-applicability-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try {
      await api(`/api/compliance/applicability/${encodeURIComponent(a.id)}`, { method: 'PATCH', body: JSON.stringify({ status: data.status, rationale: data.rationale, startDate: data.startDate || null, assignedToUserId: data.assignedToUserId || null }) });
      await refreshCompliance('Applicability decision saved and compliance calendar synchronized.');
    } catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
}

function openComplianceProfileModal(facilityId) {
  const profile = (state.data.compliance?.profiles || []).find((p) => p.facilityId === facilityId);
  if (!profile) return;
  state.modal = { type: 'compliance-profile', profile };
  render();
  document.querySelector('#compliance-profile-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    const attrs = {};
    Object.keys(PROFILE_ATTRIBUTE_LABELS).forEach((key) => { attrs[key] = fd.get(key) === 'on'; });
    const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try {
      await api(`/api/compliance/profiles/${encodeURIComponent(facilityId)}`, { method: 'PATCH', body: JSON.stringify({ naicsCode: fd.get('naicsCode'), employeeCount: fd.get('employeeCount'), notes: fd.get('notes'), attributes: attrs }) });
      await refreshCompliance('Facility compliance profile updated.');
    } catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
}

async function openComplianceInstanceModal(instanceId) {
  try {
    const detail = await api(`/api/compliance/instances/${encodeURIComponent(instanceId)}`);
    state.modal = { type: 'compliance-instance', detail };
    render();
    bindComplianceInstanceModal(instanceId);
  } catch (err) { setFlash('error', err.message); }
}

function bindComplianceInstanceModal(instanceId) {
  document.querySelector('#compliance-instance-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    const payload = { status: fd.get('status'), evidenceNotes: fd.get('evidenceNotes') };
    if (can('compliance.manage')) { payload.assignedToUserId = fd.get('assignedToUserId') || null; payload.dueDate = fd.get('dueDate'); }
    const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try {
      await api(`/api/compliance/instances/${encodeURIComponent(instanceId)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      state.data.compliance = await api('/api/compliance');
      const detail = await api(`/api/compliance/instances/${encodeURIComponent(instanceId)}`);
      state.modal = { type: 'compliance-instance', detail };
      state.flash = { type: 'success', message: 'Compliance item updated.' };
      render(); bindComplianceInstanceModal(instanceId);
    } catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
  document.querySelector('#compliance-evidence-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try {
      await api(`/api/compliance/instances/${encodeURIComponent(instanceId)}/attachments`, { method: 'POST', body: new FormData(form) });
      const detail = await api(`/api/compliance/instances/${encodeURIComponent(instanceId)}`);
      state.modal = { type: 'compliance-instance', detail };
      state.flash = { type: 'success', message: 'Evidence uploaded.' };
      render(); bindComplianceInstanceModal(instanceId);
    } catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
}


// ---- Training: quizzes, progress and certificates -------------------------------------------------
// These modals keep everything the user has typed in state.modal and are bound from bindShell(), so an
// unrelated re-render (a message timing out, for example) cannot lose answers or disconnect buttons.

const QUIZ_TYPE_LABELS = { SINGLE: 'Multiple choice — one answer', MULTIPLE: 'Select all that apply', TRUE_FALSE: 'True / false' };
const TRAINING_EVENT_LABELS = {
  'training.assignment_created': 'Training assigned', 'training.assignment_updated': 'Training record updated', 'training.evidence_added': 'Completion evidence added',
  'training.material_reviewed': 'Material reviewed', 'training.quiz_started': 'Quiz started', 'training.quiz_passed': 'Quiz passed', 'training.quiz_failed': 'Quiz not passed',
  'training.quiz_attempt_granted': 'Extra quiz attempt allowed', 'training.quiz_pass_mark_raised': 'Passing score raised, quiz has to be taken again', 'training.assignment_withdrawn': 'No longer required', 'training.certificate_issued': 'Certificate issued', 'training.certificate_revoked': 'Certificate revoked',
  'training.expiration_shortened': 'Expiration moved up for retraining', 'training.link_sign_in': 'Signed in with the sign-in code', 'training.link_not_me': 'Taken back: it was somebody else with the same name'
};

function trainingEventDetail(event) {
  const d = event.details || {};
  if (event.eventType === 'training.material_reviewed') return `${d.title || 'Material'}, revision ${d.revisionNumber}`;
  if (['training.quiz_passed', 'training.quiz_failed'].includes(event.eventType)) return `${d.title ? `${d.title}: ` : ''}${d.score}% on version ${d.quizVersion} (pass mark ${d.passingScore}%)`;
  if (event.eventType === 'training.certificate_issued') return d.certificateNumber || '';
  if (event.eventType === 'training.quiz_pass_mark_raised') return `${d.title}: from ${d.from}% to ${d.to}%. Best score so far ${d.score}%`;
  if (event.eventType === 'training.assignment_withdrawn') return d.reason || '';
  if (['training.quiz_started', 'training.quiz_attempt_granted'].includes(event.eventType)) return d.title || '';
  if (event.eventType === 'training.assignment_created') return d.reason || '';
  if (event.eventType === 'training.expiration_shortened') return `Now ${formatDate(d.expiresAt)}. ${d.reason || ''}`;
  if (event.eventType === 'training.link_sign_in') return d.name || '';
  if (event.eventType === 'training.certificate_revoked') return d.reason || '';
  if (event.eventType === 'training.assignment_updated' && d.status) return TRAINING_STATUS_LABELS[d.status] || d.status;
  return '';
}

function formatTimestamp(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' }).format(date);
}

function progressMarkup(percent, label) {
  return `<span class="training-progress"><progress max="100" value="${Number(percent) || 0}" aria-label="${escapeHtml(label)}"></progress><b>${Number(percent) || 0}%</b></span>`;
}

function revisionLabel(material) {
  return `Revision ${Number(material.revisionNumber || 1)}${material.versionLabel ? ` (${material.versionLabel})` : ''}`;
}

function showModalError(message) {
  const box = document.querySelector('#modal-error');
  if (!box) return;
  box.innerHTML = `<div class="alert error" role="alert">${escapeHtml(message)}</div>`;
  box.scrollIntoView({ block: 'nearest' });
}

watchWriting();

function bindTrainingModals() {
  const modal = state.modal;
  if (!modal?.type?.startsWith('training-')) return;
  const box = document.querySelector('.modal-backdrop > .modal');
  const bind = {
    'training-course': bindTrainingCourseModal, 'training-requirement': bindTrainingRequirementModal, 'training-profile': bindTrainingProfileModal, 'training-assignment-create': bindTrainingAssignmentCreateModal,
    'training-assignment': bindTrainingAssignmentModal, 'training-list-item': bindTrainingListItem, 'training-person-match': bindPersonMatch, 'training-sync': bindSyncSource, 'training-sync-preview': bindSyncPreview, 'training-rollback': bindRollback, 'training-role-rule': bindRoleRule, 'training-rules-apply': bindRulesApply, 'training-import': bindImport, 'training-invited': bindInvited, 'training-quiz-edit': bindQuizEditor, 'training-link': bindTrainingLinkModal,
    'training-certificate': bindCertificateModal, 'training-quiz-result': bindQuizResult, 'training-certification': bindCertificationForms
  }[modal.type];
  modal.typed ||= {};
  for (const form of box.querySelectorAll('form[data-guard]')) {
    if (modal.typed[form.id]) restoreGuardedFields(form, modal.typed[form.id]);
    const remember = (event) => { if (event.target.name) modal.typed[form.id] = readGuardedFields(form); };
    form.addEventListener('input', remember);
    form.addEventListener('change', remember);
  }
  bind?.();
  // Sections someone expanded stay expanded when the same record refreshes.
  const record = `${modal.type}:${modal.detail?.course?.id || ''}:${modal.detail?.assignment?.id || ''}`;
  if (state.openSections?.record !== record) state.openSections = { record, keys: new Set() };
  const { keys } = state.openSections;
  box.querySelectorAll('details').forEach((section) => {
    const key = `${section.closest('[data-content-id]')?.dataset.contentId || ''}|${section.querySelector('summary').textContent}`;
    if (keys.has(key)) section.open = true;
    section.addEventListener('toggle', () => { keys[section.open ? 'add' : 'delete'](key); });
  });
  if (modal.scrollTop) box.scrollTop = modal.scrollTop;
  box.addEventListener('scroll', () => { modal.scrollTop = box.scrollTop; }, { passive: true });
}

// --- Progress by program ---
function trainingProgramProgressMarkup(t) {
  const rows = (t.courseProgress || []).filter((row) => row.assigned > 0)
    .map((row) => ({ ...row, course: (t.courses || []).find((c) => c.id === row.courseId) || {} }))
    .sort((a, b) => b.overdue - a.overdue || String(a.course.title).localeCompare(String(b.course.title)));
  if (!rows.length) return '';
  return `<section class="panel training-work-panel"><div class="panel-head"><div><h3>Progress by program</h3><p class="muted">How far everyone assigned to each program has got, and how they are scoring.</p></div></div>
    <div class="table-wrap"><table class="training-progress-table"><thead><tr><th>Program</th><th>Verified</th><th>Not started</th><th>In progress</th><th>Awaiting verifier</th><th>Overdue</th><th>Quiz average</th><th>Quiz pass rate</th></tr></thead><tbody>
      ${rows.map((row) => `<tr><td><strong>${escapeHtml(row.course.title || 'Training')}</strong></td>
        <td>${progressMarkup(Math.round((row.verified / row.assigned) * 100), `${row.course.title}: verified`)}<div class="muted">${row.verified} of ${row.assigned}</div></td>
        <td>${row.notStarted}</td><td>${row.inProgress}</td><td>${row.awaitingVerification}</td><td>${row.overdue ? `<span class="badge red">${row.overdue}</span>` : '0'}</td>
        <td>${row.averageQuizScore == null ? '—' : `${row.averageQuizScore}%`}</td><td>${row.quizAttempts ? `${Math.round((row.quizPasses / row.quizAttempts) * 100)}% of ${row.quizAttempts} attempt${row.quizAttempts === 1 ? '' : 's'}` : '—'}</td></tr>`).join('')}
    </tbody></table></div></section>`;
}

// --- Unsaved work: every training screen asks before closing ---
// Forms marked data-guard remember what was typed in state.modal.typed, so a re-render cannot wipe it and
// closing can offer to save it. A form's saver is registered by bindGuardedForm.

function readGuardedFields(form) {
  const fields = new Map();
  for (const el of form.elements) {
    if (!el.name || el.type === 'hidden') continue;
    const choice = el.type === 'checkbox' || el.type === 'radio';
    fields.set(choice ? `${el.name}|${el.value}` : el.name, choice ? el.checked : el.type === 'file' ? el.files : el.value);
  }
  return fields;
}

function restoreGuardedFields(form, fields) {
  for (const el of form.elements) {
    const choice = el.type === 'checkbox' || el.type === 'radio';
    const key = choice ? `${el.name}|${el.value}` : el.name;
    if (!fields.has(key)) continue;
    if (choice) el.checked = fields.get(key);
    else if (el.type === 'file') el.files = fields.get(key);
    else el.value = fields.get(key);
  }
}

function bindGuardedForm(id, save) {
  const form = document.getElementById(id);
  if (!form) return;
  const modal = state.modal;
  let saving = null; // Pressing Save twice, or closing while it saves, waits for the save already on its way.
  const run = () => (saving ||= saveOnce().finally(() => { saving = null; }));
  const saveOnce = async () => {
    if (!form.reportValidity()) return false;
    const buttons = [...document.querySelectorAll(`.modal button[type="submit"][form="${id}"]`), ...form.querySelectorAll('button[type="submit"]')];
    buttons.forEach((b) => { b.disabled = true; });
    try { await save(new FormData(form), form); return true; }
    catch (err) { showModalError(err.message); buttons.forEach((b) => { b.disabled = false; }); return false; }
  };
  (modal.savers ||= {})[id] = run;
  form.addEventListener('submit', (event) => { event.preventDefault(); run(); });
}

const touchedForms = (modal) => [...(modal?.touched || [])].filter((form) => form.isConnected);

function hasUnsavedWork(modal) {
  return Boolean(modal && (Object.keys(modal.typed || {}).length || modal.staged?.length || modal.dirty || modal.decisions?.size || touchedForms(modal).length));
}

// Popups outside training save through their own submit button. The forms someone typed in are remembered,
// and forgotten again once what they send has been saved.
function watchPopupForms() {
  const modal = state.modal;
  if (!modal || modal.type?.startsWith('training-')) return;
  const box = document.querySelector('.modal-backdrop > .modal');
  modal.touched ||= new Set();
  const remember = (event) => { const form = event.target.closest('form'); if (form) modal.touched.add(form); };
  box?.addEventListener('input', remember);
  box?.addEventListener('change', remember);
  box?.addEventListener('submit', (event) => { modal.submitted = event.target; }, true);
}

// Presses the form's own submit button once and waits for everything that follows to finish: the save itself and
// any reloading after it. True when it was saved.
async function submitPopupForm(modal, form) {
  if (!form.reportValidity()) return false;
  document.querySelectorAll('.modal .alert.error').forEach((el) => el.remove());
  const before = { ...requests };
  // Closing while the button's own save is still on its way waits for that one instead of sending it twice.
  if (modal.submitted === form && requests.changing) before.changes -= 1;
  else form.requestSubmit();
  for (let quiet = 0, waited = 0; waited < 120000; waited += 50) {
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    quiet = requests.active ? 0 : quiet + 50;
    if (requests.failedChanges > before.failedChanges) return false;
    if (quiet < 300) continue;
    if (requests.changes > before.changes) return true;
    if (document.querySelector('.modal .alert.error')) return false;
    if (quiet >= 1000) return true; // Nothing to send, for example when nothing was really changed.
  }
  return false;
}

async function saveUnsavedWork(modal) {
  const forms = touchedForms(modal);
  if (forms.length) {
    for (const form of forms) if (form.isConnected && !(await submitPopupForm(modal, form))) return false;
    return true;
  }
  if (modal.saveAll) return modal.saveAll();
  for (const id of Object.keys(modal.typed || {})) if (!(await modal.savers[id]())) return false;
  return true;
}

// Resolves to 'save', 'discard' or 'stay'.
function askAboutUnsavedWork(saveLabel = 'Save and close', draft = null) {
  const who = draft && (document.querySelector('#training-course-form [name="assignMode"]:checked')?.value || draft.course.assignMode), people = who === 'EVERYONE' ? draft.everyoneCount : who === 'AUTO' ? draft.requiredCount : 0;
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'unsaved-dialog';
    dialog.innerHTML = `<h3>${draft ? 'Turn this training on?' : 'Save your work before closing?'}</h3><p>${draft ? `It is still a draft. ${people ? `Turning it on assigns it to ${people} ${people === 1 ? 'person' : 'people'}.` : 'Nobody is assigned automatically yet.'}` : 'You have changes that have not been saved.'}</p>
      <div class="unsaved-actions"><button type="button" class="primary" value="save">${escapeHtml(saveLabel)}</button><button type="button" class="secondary" value="discard">${draft ? 'Keep as a draft' : 'Close without saving'}</button><button type="button" class="ghost" value="stay">Keep editing</button></div>`;
    let answer = 'stay';
    dialog.addEventListener('click', (event) => { if (event.target.value) { answer = event.target.value; dialog.close(); } });
    dialog.addEventListener('close', () => { dialog.remove(); resolve(answer); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

let lastInput = 0;
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { lastInput = Date.now(); }, true);

async function closeModal() {
  const modal = state.modal;
  if (!modal || modal.busy || modal.savingToClose || document.querySelector('dialog[open]')) return;
  const readyDraft = isReadyDraft(modal);
  if (readyDraft || hasUnsavedWork(modal)) {
    const answer = await askAboutUnsavedWork(modal.type === 'training-quiz-edit' ? 'Save draft and close' : readyDraft ? 'Turn on and close' : modal.saveLabel, readyDraft ? modal.detail : null);
    if (answer === 'stay' || state.modal !== modal) return; // Or a save that was already on its way has moved on.
    if (answer === 'save') {
      const answeredAt = Date.now();
      modal.savingToClose = true;
      let saved = false;
      try { saved = await saveUnsavedWork(modal); } finally { modal.savingToClose = false; }
      // Some popups close themselves and then show what was saved. A popup someone opened since then is left alone.
      if (!saved || !state.modal || (state.modal !== modal && lastInput > answeredAt)) return;
    }
  }
  await leaveModal(modal);
  await modal.afterClose?.();
}

// Screens opened from another screen (a quiz from its program, for example) go back to it.
async function leaveModal(modal) {
  const parent = modal.parent;
  if (parent?.type === 'training-course') return openTrainingCourseModal(parent.detail.course.id, { typed: parent.typed, staged: parent.staged, scrollTop: parent.scrollTop });
  if (parent?.type === 'training-assignment') return openTrainingRecord(parent.detail.assignment.id, { typed: parent.typed, scrollTop: parent.scrollTop, views: parent.views });
  state.modal = null;
  render();
}

window.addEventListener('beforeunload', (event) => { if (hasUnsavedWork(state.modal)) event.preventDefault(); });

function modalNotice(modal) {
  return `<div id="modal-error">${modal.notice ? `<div class="alert success" role="status">${escapeHtml(modal.notice)}</div>` : ''}</div>`;
}

// Files are opened by plain links and <video>, which cannot send the organization header.
function trainingFileUrl(url) {
  return `${url}${state.activeOrgId ? `?org=${encodeURIComponent(state.activeOrgId)}` : ''}`;
}

function trainingList(type) { return (state.data.training?.lists || []).filter((item) => item.type === type); }

const trainingListName = (id) => (state.data.training?.lists || []).find((item) => item.id === id)?.name || 'Removed';

function formatFileSize(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(bytes >= 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// --- Training program builder ---
const TRAINING_FILE_TYPES = {
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm'
};
const TRAINING_DIRECT_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_TRAINING_FILE_BYTES = 250 * 1024 * 1024;

async function openTrainingCourseModal(courseId = null, { typed = null, staged = [], scrollTop = 0, notice = '', views = null } = {}) {
  try {
    const detail = courseId ? await api(`/api/training/courses/${encodeURIComponent(courseId)}`) : null;
    state.modal = { type: 'training-course', detail, typed: typed || {}, staged, scrollTop, notice, views };
    render();
  } catch (err) { setFlash('error', err.message); }
}

// Files and stand-alone quizzes, which have their own place in the order. Quizzes that belong to a file hang off it.
function trainingContentItems(course) {
  const quizzes = (course.quizzes || []).map((q) => ({ kind: 'QUIZ', title: (q.published || q.draft)?.title || 'Quiz', ...q }));
  const materials = (course.materials || []).map((m) => ({ kind: 'MATERIAL', ...m, quizzes: quizzes.filter((q) => q.materialId === m.id) }));
  return [...materials, ...quizzes.filter((q) => !materials.some((m) => m.id === q.materialId))].sort((a, b) => a.sortOrder - b.sortOrder);
}

function trainingQuizRowMarkup(item, lead) {
  const q = item.published || item.draft;
  const versions = item.versions || [];
  return `<div class="training-content-main">${lead}<div class="training-content-text"><strong>${escapeHtml(item.title)}</strong> ${item.published ? (item.draft ? '<span class="badge amber">Unpublished changes</span>' : '') : '<span class="badge amber">Draft, not shown to employees</span>'}<small>Quiz · ${q.questionCount} question${q.questionCount === 1 ? '' : 's'} · pass at ${q.passingScore}% · ${q.maxAttempts ? `${q.maxAttempts} attempt${q.maxAttempts === 1 ? '' : 's'}` : 'unlimited attempts'}${item.published ? ` · version ${item.published.version}` : ''}</small></div><div class="training-content-actions"><button type="button" class="secondary" data-quiz-edit="${escapeHtml(item.id)}">Edit quiz</button></div></div>
    <details class="record-controls"><summary>Versions and removal</summary>${versions.length ? `<ol class="training-revision-list">${versions.map((v) => `<li><div><strong>Version ${v.version}</strong>${v.status === 'PUBLISHED' ? ' <span class="badge green">Live</span>' : ''}${v.changeSummary ? `<p>${escapeHtml(v.changeSummary)}</p>` : ''}<small>Published ${escapeHtml(formatDate(v.publishedAt, true))}${v.publishedByName ? ` by ${escapeHtml(v.publishedByName)}` : ''}${v.archivedAt ? ` · replaced ${escapeHtml(formatDate(v.archivedAt, true))}` : ''}</small></div></li>`).join('')}</ol>` : '<p class="training-section-summary">Not published yet.</p>'}<div class="training-row-footer"><button type="button" class="ghost" data-content-remove="QUIZ:${escapeHtml(item.id)}">Remove quiz</button></div></details>`;
}

function trainingContentRowMarkup(item, i, total) {
  const lead = `<div class="training-move"><button type="button" class="ghost" data-content-move="up" ${i === 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(item.title)} up">↑</button><button type="button" class="ghost" data-content-move="down" ${i === total - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(item.title)} down">↓</button></div><span class="training-content-number">${i + 1}</span>`;
  const open = `<li class="training-content-row" data-content-id="${escapeHtml(item.id)}" data-content-kind="${item.kind}">`;
  if (item.kind === 'QUIZ') return `${open}${trainingQuizRowMarkup(item, lead)}</li>`;
  const revisions = item.revisions || [];
  const types = item.isVideo ? ['TRAINING_VIDEO'] : Object.keys(TRAINING_MATERIAL_LABELS).filter((type) => type !== 'TRAINING_VIDEO');
  return `${open}<div class="training-content-main">${lead}<div class="training-content-text"><strong>${escapeHtml(item.title)}</strong> ${item.trainerOnly ? '<span class="badge amber">Only trainers see this</span>' : item.required ? '' : '<span class="badge">Optional</span>'}<small>${escapeHtml([TRAINING_MATERIAL_LABELS[item.materialType], item.revisionNumber > 1 ? revisionLabel(item) : ''].filter(Boolean).join(' · '))}</small></div><div class="training-content-actions">${item.trainerOnly ? '<button type="button" class="secondary" data-show-employees>Show to employees</button>' : ''}${fileViewButton(item.revisionId, item.title)}<button type="button" class="secondary" data-content-revise>New revision</button><button type="button" class="secondary" data-quiz-add="${escapeHtml(item.id)}">Add quiz</button></div></div>${fileViewSlot(item.revisionId)}
    ${item.quizzes.map((quiz) => `<div class="training-attached-quiz">${trainingQuizRowMarkup(quiz, '<span class="training-attached-mark">Next page</span>')}</div>`).join('')}
    <details class="record-controls"><summary>Revisions and options</summary>
      <ol class="training-revision-list">${revisions.map((r) => `<li><div><strong>${escapeHtml(revisionLabel(r))}</strong>${r.supersededAt ? '' : ' <span class="badge green">Current</span>'}${r.retrainingRequired ? ' <span class="badge amber">Required retraining</span>' : ''}${r.changeSummary ? `<p>${escapeHtml(r.changeSummary)}</p>` : ''}<small>${escapeHtml(r.uploadedByName || 'Unknown')} · ${escapeHtml(formatDate(r.createdAt, true))}${r.supersededAt ? ` · replaced ${escapeHtml(formatDate(r.supersededAt, true))}` : ''}</small></div>${r.supersededAt ? fileViewButton(r.id, revisionLabel(r)) : ''}${r.supersededAt ? fileViewSlot(r.id) : ''}</li>`).join('')}</ol>
      <div class="training-row-footer"><label class="training-inline-field">Title<input type="text" maxlength="180" value="${escapeHtml(item.title)}" data-content-title /></label>
        <label class="training-inline-field">File type<select data-content-type ${types.length === 1 ? 'disabled' : ''}>${types.map((type) => `<option value="${type}" ${type === item.materialType ? 'selected' : ''}>${escapeHtml(TRAINING_MATERIAL_LABELS[type])}</option>`).join('')}</select></label>
        <label class="check-row"><input type="checkbox" data-content-required ${item.required ? 'checked' : ''} /><span>Employees must finish this before moving on</span></label>
        <button type="button" class="ghost" data-content-remove="MATERIAL:${escapeHtml(item.id)}">Remove file</button></div></details></li>`;
}

function stagedTrainingFileMarkup(item, i, detail) {
  const materials = detail.course.materials || [];
  const trained = Number(detail.trainedCount || 0);
  const video = item.type.startsWith('video/');
  const types = Object.entries(TRAINING_MATERIAL_LABELS).filter(([type]) => type !== 'TRAINING_VIDEO');
  const hint = item.type.includes('presentationml') ? 'Employees cannot view PowerPoint inside the training window, so the app cannot check that they read it. Save it as a PDF first to show it as a step.' : item.materialType === 'INSTRUCTOR_GUIDE' && !item.required ? 'Only trainers will see this.' : '';
  return `<li class="training-staged" data-staged="${i}">
    <div class="training-staged-head"><strong>${escapeHtml(item.file.name)}</strong><small>${formatFileSize(item.file.size)}</small>${item.uploading ? `<progress max="100" value="${item.progress || 0}" aria-label="Uploading ${escapeHtml(item.file.name)}"></progress>` : `<button type="button" class="ghost" data-staged-remove aria-label="Do not upload ${escapeHtml(item.file.name)}">×</button>`}</div>
    ${item.uploading ? '' : `<div class="training-staged-fields">
      <label>Save as<select data-staged-field="target"><option value="">New file</option>${materials.map((m) => `<option value="${escapeHtml(m.id)}" ${m.id === item.target ? 'selected' : ''}>Revision ${m.revisionNumber + 1} of “${escapeHtml(m.title)}”</option>`).join('')}</select></label>
      ${item.target ? `<label>What changed<input type="text" maxlength="2000" data-staged-field="changeSummary" value="${escapeHtml(item.changeSummary)}" placeholder="Optional" /></label>
        <div class="training-retrain"><label class="check-row"><input type="checkbox" data-staged-field="requireRetraining" ${item.requireRetraining ? 'checked' : ''} /><span>Everyone must do this training again<small>${trained ? `Reassigns the ${trained} ${trained === 1 ? 'person who has' : 'people who have'} already completed it. Their current certificates expire in 7 days.` : 'Nobody has completed it yet.'} Leave unchecked for small fixes.</small></span></label>
        ${item.requireRetraining ? `<label>Complete again by<input type="date" data-staged-field="retrainBy" value="${escapeHtml(item.retrainBy)}" /></label>` : ''}</div>`
    : `<label>Title<input type="text" maxlength="180" data-staged-field="title" value="${escapeHtml(item.title)}" /></label>
        <label>File type<select data-staged-field="materialType" ${video ? 'disabled' : ''}>${video ? `<option>${escapeHtml(TRAINING_MATERIAL_LABELS.TRAINING_VIDEO)}</option>` : types.map(([v, l]) => `<option value="${v}" ${v === item.materialType ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></label>
        <label class="check-row"><input type="checkbox" data-staged-field="required" ${item.required ? 'checked' : ''} /><span>Employees must finish this before moving on</span></label>
        ${hint ? `<p class="training-staged-hint">${escapeHtml(hint)}</p>` : ''}`}
    </div>`}</li>`;
}

const IN_PERSON_TRAINING_TYPES = new Set(['INSTRUCTOR_LED', 'TOOLBOX_TALK', 'ON_THE_JOB']);
// What saving did to people's training. Someone is only taken off while they have not started.
const assignedNote = ({ assigned, withdrawn }) => `${assigned ? ` ${assigned} ${assigned === 1 ? 'person was' : 'people were'} assigned.` : ''}${withdrawn ? ` ${withdrawn} ${withdrawn === 1 ? 'person who does not need it was' : 'people who do not need it were'} taken off.` : ''}`;

// Why active training has not been assigned to anybody yet.
function stillWaiting(course, modal) {
  if (!course.active) return '';
  if (!trainingContentItems(modal.detail.course).some((x) => x.kind === 'MATERIAL') && !modal.staged.length) return ' It has no files yet. People are assigned once you add the first one.';
  return course.assignMode === 'AUTO' && !(modal.detail.groups || []).length ? ' Nobody has to take it yet. Choose who under Who must take this training.' : '';
}

// A finished draft that would be turned on by saving it: closing the popup should not quietly leave it off.
const isReadyDraft = (modal) => Boolean(modal?.type === 'training-course' && modal.detail?.course?.draft && (modal.detail.course.materials || []).length && document.querySelector('#training-course-form [name="active"]')?.checked);

const trainingTypeHint = (type) => (IN_PERSON_TRAINING_TYPES.has(type) ? 'In person. Employees sign with their name, and can use a sign-in code instead of a login.' : '');

function trainingCourseMarkup(modal) {
  const detail = modal.detail || {};
  const c = detail.course || {};
  const isNew = !c.id;
  const items = trainingContentItems(c);
  const staged = modal.staged || [];
  const published = (c.quizzes || []).some((q) => q.published);
  const categories = trainingList('CATEGORY');
  const categoryId = c.categoryId || (categories.find((x) => x.name === 'Safety') || categories[0])?.id || '';
  const type = c.deliveryType || 'INSTRUCTOR_LED';
  const groups = detail.groups || [];
  const covered = Number(detail.requiredCount || 0), count = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;
  const head = (n, title, text = '') => `<div class="training-program-section-head"><span class="step-number">${n}</span><div><strong>${title}</strong>${text ? `<small>${text}</small>` : ''}</div></div>`;
  const check = (name, checked, text, small = '') => `<label class="check-row"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''} /><span>${text}${small ? `<small>${small}</small>` : ''}</span></label>`;
  return `<div class="modal-backdrop"><div class="modal corrective-modal training-program-modal">
    <div class="modal-head"><div><h3>${isNew ? 'Create training' : escapeHtml(c.title)}</h3>${isNew || c.active ? '' : `<p class="muted">${c.draft ? 'Draft. It becomes active when you save it.' : 'Not active, so nobody new is assigned.'}</p>`}</div><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <form id="training-course-form" data-guard><div class="modal-body">${modalNotice(modal)}
      <section class="training-program-section">${head(1, 'Details')}
        <div class="form-grid">
          <div class="field span-2"><label>Training title<input name="title" minlength="3" maxlength="180" value="${escapeHtml(c.title || '')}" required /></label></div>
          <div class="field span-2"><label>What it is about<textarea name="description" rows="2" maxlength="10000" placeholder="Optional">${escapeHtml(c.description || '')}</textarea></label></div>
          <div class="field"><label>Category<select name="categoryId">${categories.map((x) => `<option value="${escapeHtml(x.id)}" ${x.id === categoryId ? 'selected' : ''}>${escapeHtml(x.name)}</option>`).join('')}</select></label></div>
          <div class="field"><label>Training type<select name="deliveryType">${Object.entries(TRAINING_DELIVERY_LABELS).map(([v, l]) => `<option value="${v}" ${v === type ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></label><small id="training-type-hint">${trainingTypeHint(type)}</small></div>
          <details class="record-controls span-2"><summary>Duration and references</summary><div class="form-grid training-details-body">
          <div class="field"><label>Expected duration (minutes)<input name="durationMinutes" type="number" min="0" value="${c.durationMinutes ?? ''}" placeholder="Optional" /></label></div>
          <div class="field"><label>Regulatory / policy basis<input name="regulatoryCitation" maxlength="180" value="${escapeHtml(c.regulatoryCitation || '')}" placeholder="Example: 29 CFR 1910.147" /></label></div>
          <div class="field span-2"><label>Reference URL<input name="sourceUrl" type="url" maxlength="1000" value="${escapeHtml(c.sourceUrl || '')}" placeholder="Optional" /></label></div>
          </div></details>
        </div></section>
      ${isNew ? '' : `
      <section class="training-program-section" id="training-content-section">${head(2, 'Files and quizzes', 'Employees go through these in order.')}
        ${(detail.needsRetraining || []).length ? `<div class="alert warning"><strong>${detail.needsRetraining.length} ${detail.needsRetraining.length === 1 ? 'person still has' : 'people still have'} to redo this training on a newer revision:</strong> ${escapeHtml(detail.needsRetraining.map((p) => p.employeeName).join(', '))}.</div>` : ''}
        ${items.length && items.every((x) => x.trainerOnly) ? '<div class="alert warning"><strong>Employees have nothing to read or watch yet.</strong> Everything below is an instructor guide, which only trainers see. Choose Show to employees, or add other files.</div>' : ''}
        ${items.length ? `<ol class="training-content-list">${items.map((item, i) => trainingContentRowMarkup(item, i, items.length)).join('')}</ol>` : '<div class="empty compact"><strong>Nothing here yet.</strong><span>Add the files employees are trained on, then a quiz if you want one.</span></div>'}
        ${staged.length ? `<div class="training-staging"><h4>Ready to upload</h4><ol>${staged.map((item, i) => stagedTrainingFileMarkup(item, i, detail)).join('')}</ol><button type="button" class="primary" data-upload-staged ${modal.busy ? 'disabled' : ''}>${modal.busy ? 'Uploading…' : `Upload ${staged.length} file${staged.length === 1 ? '' : 's'}`}</button></div>` : ''}
        <div class="training-button-row training-add-row"><label class="training-drop"><input type="file" id="training-files" multiple accept=".pdf,.docx,.pptx,.txt,.jpg,.jpeg,.png,.webp,.mp4,.m4v,.webm" /><span><strong>Add files</strong> or drop them here<small>PDF, Word, PowerPoint, text, images, MP4 or WebM video. Up to 250 MB each.</small></span></label><button type="button" class="secondary" data-quiz-add="">Add final quiz</button></div>
        ${c.passingScore != null && !published ? `<p class="training-section-summary">Until a quiz is published, completing this training also asks for a score of at least ${c.passingScore}% entered by hand. <button type="button" class="ghost" data-clear-score>Stop asking for a score</button></p>` : ''}
      </section>
      <section class="training-program-section">${head(3, 'Completion')}
        <div class="checkbox-stack">${check('acknowledgmentRequired', c.acknowledgmentRequired, 'Employees acknowledge each file and sign at the end')}${check('certificateEnabled', c.certificateEnabled, 'Issue a certificate')}${check('evidenceRequired', c.evidenceRequired, 'Proof of completion must be attached', 'A photo or PDF, such as a signed practical evaluation.')}</div>
        <fieldset class="training-radio-stack"><legend>When someone finishes</legend>
          <label><input type="radio" name="autoVerifyQuiz" value="yes" ${c.autoVerifyQuiz ? 'checked' : ''} /><span><strong>Approve automatically</strong>${published ? '' : '<small>Needs a quiz. Until there is one, someone still has to approve.</small>'}</span></label>
          <label><input type="radio" name="autoVerifyQuiz" value="no" ${c.autoVerifyQuiz ? '' : 'checked'} /><span><strong>Wait for a person to approve</strong><small>For training that needs a hands-on evaluation.</small></span></label></fieldset>
        <div class="form-grid"><div class="field"><label>Days to finish once assigned<input name="dueWithinDays" type="number" min="0" max="3650" value="${c.dueWithinDays}" required /></label></div><div class="field"><label>Repeat every (months)<input name="recurrenceMonths" type="number" min="1" max="120" value="${c.recurrenceMonths ?? ''}" placeholder="One time only" /></label><small>Also sets when the certificate expires.</small></div></div></section>
      <section class="training-program-section" id="training-audience-section">${head(4, 'Who must take this training')}
        <fieldset class="training-radio-stack">
          <label><input type="radio" name="assignMode" value="AUTO" ${c.assignMode === 'AUTO' ? 'checked' : ''} /><span><strong>Certain people</strong><small>${groups.length ? `By job type, location, or equipment. ${count(covered)} right now. New people are included as they join or change jobs.` : 'By job type, location, or equipment. Choose them below.'}</small></span></label>
          <label><input type="radio" name="assignMode" value="EVERYONE" ${c.assignMode === 'EVERYONE' ? 'checked' : ''} /><span><strong>Everyone</strong><small>All employees, ${count(Number(detail.everyoneCount || 0))} right now, and everyone who joins later.</small></span></label>
          <label><input type="radio" name="assignMode" value="MANUAL" ${c.assignMode === 'MANUAL' ? 'checked' : ''} /><span><strong>Only people I assign by hand</strong></span></label></fieldset>
        <div data-audience-groups>${groups.length ? `<ul class="training-rule-list">${groups.map((g) => `<li><div><strong>${escapeHtml(trainingGroupSummary(g))}</strong></div><div class="training-button-row"><button type="button" class="secondary" data-group-edit="${escapeHtml(g.id)}">Change</button>${groups.length > 1 ? `<button type="button" class="ghost" data-group-remove="${escapeHtml(g.id)}">Remove</button>` : ''}</div></li>`).join('')}</ul>` : ''}
        <button type="button" class="secondary" data-group-add>${groups.length ? 'Add another group' : 'Choose job types, locations, or equipment'}</button></div>
        <div class="checkbox-stack training-active">${check('active', c.active || c.draft, 'Training is active', c.active ? 'Turn off to stop assigning it. People already assigned keep it.' : c.draft ? 'The people above are assigned when you save. Turn this off to keep it as a draft.' : 'The people above are assigned when you save.')}</div></section>
      ${c.inPerson ? `<section class="training-program-section">${head(5, 'Sign-in code', 'One code for the whole group, to show on a screen or print.')}<button type="button" class="secondary" data-open-link>Show QR code and link</button></section>` : ''}`}
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button><button class="primary" type="submit" ${modal.busy ? 'disabled' : ''}>${isNew ? 'Save and continue' : 'Save changes'}</button></div></form>
  </div></div>`;
}

const trainingAudienceSummary = (course) => (course.assignMode === 'EVERYONE' ? 'Everyone' : course.assignMode === 'MANUAL' ? 'Assigned by hand' : (state.data.training?.requirements || []).filter((g) => g.courseId === course.id).map(trainingGroupSummary).join('; or ') || 'Nobody chosen yet');

// Says who a group covers, in words.
function trainingGroupSummary(g) {
  const facility = (id) => (state.data.facilities || []).find((f) => f.id === id)?.name || 'Removed location';
  const parts = [
    g.jobTypeIds.length ? g.jobTypeIds.map(trainingListName).join(' or ') : '', g.facilityIds.length ? `at ${g.facilityIds.map(facility).join(' or ')}` : '',
    g.equipmentIds.length ? `using ${g.equipmentIds.map(trainingListName).join(g.equipmentMatch === 'ALL' ? ' and ' : ' or ')}` : '', g.requiredRoles.length ? `with role ${g.requiredRoles.map(roleLabel).join(' or ')}` : '', g.hazardTags.length ? `exposed to ${g.hazardTags.join(' and ')}` : ''
  ].filter(Boolean);
  if (!parts.length) return 'Nobody';
  return `${g.jobTypeIds.length ? '' : 'Anyone '}${parts.join(', ')}`;
}


function stageTrainingFiles(modal, files, target = '') {
  const materials = modal.detail.course.materials || [];
  // "LOTO procedure v2.pdf" is recognised as a revision of "LOTO procedure.pdf".
  const key = (name) => String(name).toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9().]+/g, ' ').trim().replace(/ ?\(\d+\)$/, '').replace(/ (v|ver|version|rev|revision)[ .]?\d+(\.\d+)*$/, '').trim();
  const rejected = [];
  for (const file of files) {
    const type = TRAINING_FILE_TYPES[file.name.split('.').pop().toLowerCase()];
    if (!type) { rejected.push(`${file.name} is not a supported file type${/\.(mov|avi|wmv|mkv)$/i.test(file.name) ? '. Save the video as MP4 first' : ''}.`); continue; }
    if (!file.size || file.size > MAX_TRAINING_FILE_BYTES) { rejected.push(`${file.name} is ${file.size ? 'larger than 250 MB' : 'empty'}.`); continue; }
    const match = target || materials.find((m) => key(m.fileName) === key(file.name) && !modal.staged.some((s) => s.target === m.id))?.id || '';
    modal.staged.push({
      file, type, target: match, changeSummary: '', requireRetraining: false, retrainBy: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      title: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 180), materialType: 'TRAINING_DOCUMENT', required: true
    });
    target = '';
  }
  modal.notice = '';
  render();
  if (rejected.length) showModalError(rejected.join(' '));
  else document.querySelector('.training-staging')?.scrollIntoView({ block: 'nearest' });
}

// The length of a video, so the server can tell whether all of it was watched. 0 when the browser cannot read it.
function videoSeconds(file) {
  return new Promise((resolve) => {
    const video = document.createElement('video'), url = URL.createObjectURL(file);
    const finish = (seconds) => { window.clearTimeout(timer); URL.revokeObjectURL(url); resolve(Number.isFinite(seconds) && seconds > 0 ? seconds : 0); };
    const timer = window.setTimeout(() => finish(0), 15000);
    video.preload = 'metadata';
    video.muted = true;
    video.onerror = () => finish(0);
    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration)) return finish(video.duration);
      // Recordings made in a browser do not state their length until someone jumps to the end.
      video.ondurationchange = () => { if (Number.isFinite(video.duration)) finish(video.duration); };
      video.currentTime = 1e7;
      return undefined;
    };
    video.src = url;
  });
}

async function uploadTrainingFile(course, item, onProgress) {
  const form = new FormData();
  if (item.type.startsWith('video/')) form.set('durationSeconds', String(await videoSeconds(item.file)));
  if (item.file.size <= TRAINING_DIRECT_UPLOAD_BYTES) form.set('file', new File([item.file], item.file.name, { type: item.type }));
  else {
    const { upload } = await api(`/api/training/courses/${encodeURIComponent(course.id)}/uploads`, { method: 'POST', body: JSON.stringify({ fileName: item.file.name, contentType: item.type, sizeBytes: item.file.size }) });
    for (let part = 1; part <= upload.partCount; part += 1) {
      const send = () => api(`/api/training/uploads/${encodeURIComponent(upload.id)}/parts/${part}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: item.file.slice((part - 1) * upload.partSize, part * upload.partSize) });
      try { await send(); } catch (err) {
        if (err.status && err.status < 500) throw err;
        await new Promise((resolve) => window.setTimeout(resolve, 1500)); // One brief connection drop should not lose a long upload.
        await send();
      }
      onProgress(Math.round((part / upload.partCount) * 100));
    }
    form.set('uploadId', upload.id);
  }
  if (item.target) {
    form.set('replacesMaterialId', item.target); form.set('changeSummary', item.changeSummary);
    if (item.requireRetraining) { form.set('requireRetraining', 'true'); form.set('retrainBy', item.retrainBy); }
  } else { form.set('title', item.title); form.set('materialType', item.materialType); if (item.required) form.set('required', 'true'); }
  return api(`/api/training/courses/${encodeURIComponent(course.id)}/materials`, { method: 'POST', body: form });
}

async function uploadStagedFiles(modal) {
  const course = modal.detail.course;
  let reassigned = 0, uploaded = 0;
  modal.busy = true;
  try {
    while (modal.staged.length) {
      const item = modal.staged[0];
      item.uploading = true;
      render();
      try {
        reassigned += (await uploadTrainingFile(course, item, (percent) => { item.progress = percent; const bar = document.querySelector('.training-staged progress'); if (bar) bar.value = percent; })).reassigned;
      } catch (err) {
        item.uploading = false;
        throw new Error(`${item.file.name} was not uploaded. ${err.status ? err.message : 'Check your connection and try again.'}`);
      }
      modal.staged.shift();
      uploaded += 1;
    }
  } finally { modal.busy = false; }
  return `${uploaded} file${uploaded === 1 ? '' : 's'} uploaded.${reassigned ? ` ${reassigned} ${reassigned === 1 ? 'person has' : 'people have'} been assigned this training again.` : ''}`;
}

function bindTrainingCourseModal() {
  const modal = state.modal;
  const course = modal.detail?.course || null;
  const section = document.querySelector('#training-content-section');
  const reopen = async (notice = '', keep = {}) => {
    state.data.training = await api('/api/training');
    if (state.modal !== modal) return; // Closed while this was saving.
    await openTrainingCourseModal(course.id, { typed: modal.typed, staged: modal.staged, scrollTop: modal.scrollTop, views: modal.views, notice, ...keep });
  };
  const attempt = async (work) => { try { await work(); } catch (err) { if (state.modal === modal) { render(); showModalError(err.message); } else setFlash('error', err.message); } };

  bindGuardedForm('training-course-form', async (fd) => {
    const text = ['title', 'description', 'categoryId', 'deliveryType', 'durationMinutes', 'regulatoryCitation', 'sourceUrl'];
    const payload = Object.fromEntries(text.map((name) => [name, fd.get(name)]));
    if (course) {
      for (const name of ['acknowledgmentRequired', 'certificateEnabled', 'evidenceRequired', 'active']) payload[name] = fd.get(name) === 'on';
      Object.assign(payload, { autoVerifyQuiz: fd.get('autoVerifyQuiz') === 'yes', assignMode: fd.get('assignMode'), dueWithinDays: fd.get('dueWithinDays'), recurrenceMonths: fd.get('recurrenceMonths') });
      const everyone = payload.assignMode === 'EVERYONE', people = Number((everyone ? modal.detail.everyoneCount : modal.detail.requiredCount) || 0);
      const starting = payload.active && payload.assignMode !== 'MANUAL' && !(course.active && course.assignMode === payload.assignMode);
      if (starting && people && !modal.savingToClose && !confirm(`This requires the training for ${everyone ? `everyone (${people} ${people === 1 ? 'person' : 'people'})` : `${people} ${people === 1 ? 'person' : 'people'}`} and assigns it to anyone who does not have it yet. Continue?`)) throw new Error('Not saved. Change who must take this training, or leave it inactive for now.');
    } else Object.assign(payload, { assignMode: 'AUTO', active: false }); // Nobody is assigned until it says who it is for and is turned on.
    const saved = await api(course ? `/api/training/courses/${encodeURIComponent(course.id)}` : '/api/training/courses', { method: course ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
    modal.typed = {};
    let notice = course ? `Changes saved.${assignedNote(saved)}${stillWaiting(saved.course, modal)}` : 'Training created. Add the files employees will be trained on and choose who must take it. It becomes active when you save.';
    if (modal.staged.length) {
      try { notice = `Changes saved. ${await uploadStagedFiles(modal)}`; } catch (err) { render(); throw err; }
    }
    state.data.training = await api('/api/training');
    if (!modal.savingToClose) await openTrainingCourseModal(saved.course.id, { notice, scrollTop: course ? modal.scrollTop : 0 });
  });
  modal.saveAll = () => modal.savers['training-course-form']();
  const typeSelect = document.querySelector('#training-course-form [name="deliveryType"]');
  typeSelect.addEventListener('change', () => { document.querySelector('#training-type-hint').textContent = trainingTypeHint(typeSelect.value); });
  if (!section) return;

  const allQuizzes = () => trainingContentItems(course).flatMap((x) => (x.kind === 'QUIZ' ? [x] : x.quizzes));
  const contentItem = (el) => { const row = el.closest('[data-content-id]'); return trainingContentItems(course).find((x) => x.id === row.dataset.contentId); };
  const input = section.querySelector('#training-files');
  input.addEventListener('change', () => { stageTrainingFiles(modal, [...input.files], modal.reviseTarget || ''); modal.reviseTarget = ''; });
  input.addEventListener('cancel', () => { modal.reviseTarget = ''; });
  section.addEventListener('dragover', (event) => { event.preventDefault(); section.classList.add('dropping'); });
  section.addEventListener('dragleave', (event) => { if (!section.contains(event.relatedTarget)) section.classList.remove('dropping'); });
  section.addEventListener('drop', (event) => { event.preventDefault(); section.classList.remove('dropping'); if (event.dataTransfer.files.length) stageTrainingFiles(modal, [...event.dataTransfer.files]); });

  const stagedAt = (el) => modal.staged[Number(el.closest('[data-staged]').dataset.staged)];
  section.addEventListener('input', (event) => { const field = event.target.dataset.stagedField; if (field && event.target.type !== 'checkbox') stagedAt(event.target)[field] = event.target.value; });
  section.addEventListener('change', async (event) => {
    const el = event.target;
    if (el.dataset.stagedField) {
      const index = el.closest('[data-staged]').dataset.staged;
      stagedAt(el)[el.dataset.stagedField] = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.stagedField === 'materialType') stagedAt(el).required = el.value !== 'INSTRUCTOR_GUIDE'; // Guides are for trainers unless someone says otherwise.
      if (['target', 'materialType', 'requireRetraining', 'required'].includes(el.dataset.stagedField)) { render(); document.querySelector(`[data-staged="${index}"] [data-staged-field="${el.dataset.stagedField}"]`)?.focus(); }
    }
    const change = 'contentTitle' in el.dataset ? { title: el.value } : 'contentRequired' in el.dataset ? { required: el.checked } : 'contentType' in el.dataset ? { materialType: el.value } : null;
    if (change) {
      const item = contentItem(el);
      await attempt(async () => {
        await api(`/api/training/materials/${encodeURIComponent(item.id)}`, { method: 'PATCH', body: JSON.stringify(change) });
        await reopen('Saved.');
      });
    }
  });
  section.addEventListener('click', async (event) => {
    const el = event.target.closest('button');
    if (!el) return;
    if (el.dataset.contentMove) {
      const items = trainingContentItems(course);
      const from = items.findIndex((x) => x.id === contentItem(el).id), to = from + (el.dataset.contentMove === 'up' ? -1 : 1);
      [items[from], items[to]] = [items[to], items[from]];
      const moved = items[to];
      await attempt(async () => {
        await saveTrainingContentOrder(course.id, items);
        await reopen();
        document.querySelector(`[data-content-id="${moved.id}"] [data-content-move="${el.dataset.contentMove}"]:not([disabled]), [data-content-id="${moved.id}"] [data-content-move]:not([disabled])`)?.focus();
      });
    }
    if ('contentRevise' in el.dataset) { modal.reviseTarget = contentItem(el).id; input.click(); }
    if ('showEmployees' in el.dataset) await attempt(async () => { await api(`/api/training/materials/${encodeURIComponent(contentItem(el).id)}`, { method: 'PATCH', body: JSON.stringify({ materialType: 'TRAINING_DOCUMENT', required: true }) }); await reopen('Employees now see this file and have to read it to the end.'); });
    if (el.dataset.contentRemove) {
      const [kind, id] = el.dataset.contentRemove.split(':');
      const item = kind === 'QUIZ' ? allQuizzes().find((q) => q.id === id) : contentItem(el);
      if (!confirm(`Remove “${item.title}”${kind === 'MATERIAL' && item.quizzes.length ? ' and its quiz' : ''} from this training? Records of people already trained on it are kept.`)) return;
      await attempt(async () => { await api(`/api/training/${kind === 'QUIZ' ? 'quizzes' : 'materials'}/${encodeURIComponent(id)}`, { method: 'DELETE' }); await reopen('Removed.'); });
    }
    if (el.dataset.quizEdit) openQuizEditor(modal, allQuizzes().find((q) => q.id === el.dataset.quizEdit));
    if ('quizAdd' in el.dataset) openQuizEditor(modal, null, el.dataset.quizAdd || null);
    if ('stagedRemove' in el.dataset) { modal.staged.splice(Number(el.closest('[data-staged]').dataset.staged), 1); render(); }
    if ('uploadStaged' in el.dataset) await attempt(async () => { const notice = await uploadStagedFiles(modal); await reopen(notice); });
    if ('clearScore' in el.dataset) await attempt(async () => { await api(`/api/training/courses/${encodeURIComponent(course.id)}`, { method: 'PATCH', body: JSON.stringify({ passingScore: null }) }); await reopen('Saved.'); });
  });
  bindFileViews(modal, (key, button) => {
    const item = contentItem(button), revision = item.revisions.find((r) => r.id === key) || item;
    return { item: { title: `${item.title}, ${revisionLabel(revision).toLowerCase()}`, fileName: revision.fileName, contentType: revision.contentType }, url: trainingFileUrl(revision.url) };
  });
  const audience = document.querySelector('#training-audience-section');
  const showGroups = () => { audience.querySelector('[data-audience-groups]').hidden = audience.querySelector('[name="assignMode"]:checked')?.value !== 'AUTO'; };
  audience.addEventListener('change', showGroups);
  showGroups();
  const groups = modal.detail.groups || [];
  document.querySelector('[data-group-add]').addEventListener('click', () => openTrainingGroupModal(modal));
  document.querySelectorAll('[data-group-edit]').forEach((button) => button.addEventListener('click', () => openTrainingGroupModal(modal, groups.find((g) => g.id === button.dataset.groupEdit))));
  document.querySelectorAll('[data-group-remove]').forEach((button) => button.addEventListener('click', () => attempt(async () => {
    if (!confirm('Remove this group? People in it who have not started are taken off the training.')) return;
    const removed = await api(`/api/training/requirements/${encodeURIComponent(button.dataset.groupRemove)}`, { method: 'DELETE' });
    await reopen(`Group removed.${assignedNote(removed)}`);
  })));
  document.querySelector('[data-open-link]')?.addEventListener('click', () => attempt(() => openTrainingLinkModal(course, modal)));
}

function saveTrainingContentOrder(courseId, items) {
  return api(`/api/training/courses/${encodeURIComponent(courseId)}/content-order`, { method: 'PUT', body: JSON.stringify({ items: items.map(({ kind, id }) => ({ kind, id })) }) });
}

// --- Files shown right below their row ---
// The viewer element is kept in modal.views, so a re-render does not reload the file or lose the place.
const fileViewSlot = (key) => `<div class="file-view-slot" data-view-slot="${escapeHtml(key)}"></div>`;
const fileViewButton = (key, title) => `<button type="button" class="ghost" data-view-file="${escapeHtml(key)}" aria-expanded="false" aria-label="Preview ${escapeHtml(title)}">Preview</button>`;

// Stops files that were open in a popup that has been closed or replaced.
let fileViewsInUse = null;
function stopOldFileViews() {
  const current = state.modal?.views || null;
  if (fileViewsInUse && fileViewsInUse !== current) for (const view of fileViewsInUse.values()) view.work.abort();
  fileViewsInUse = current;
}

// find(key) returns { item, url } for the file behind a button.
function bindFileViews(modal, find) {
  modal.views ||= new Map();
  const mount = (key) => {
    const view = modal.views.get(key), slot = document.querySelector(`[data-view-slot="${CSS.escape(key)}"]`);
    if (view && slot) { const at = view.element.scrollTop; slot.replaceChildren(view.element); view.element.scrollTop = at || view.at || 0; }
    document.querySelectorAll(`[data-view-file="${CSS.escape(key)}"]`).forEach((button) => { button.textContent = view ? 'Hide' : 'Preview'; button.setAttribute('aria-expanded', String(Boolean(view))); });
  };
  document.querySelectorAll('[data-view-file]').forEach((button) => {
    const key = button.dataset.viewFile;
    mount(key);
    button.addEventListener('click', () => {
      const open = modal.views.get(key);
      if (open) { open.work.abort(); open.element.remove(); modal.views.delete(key); mount(key); return; }
      const { item, url } = find(key, button);
      const element = document.createElement('div');
      element.className = 'file-view viewer-window';
      element.tabIndex = 0;
      element.setAttribute('role', 'region');
      element.setAttribute('aria-label', item.title);
      element.innerHTML = '<div></div>';
      const view = { element, work: new AbortController(), at: 0 };
      element.addEventListener('scroll', () => { view.at = element.scrollTop; }, { passive: true });
      modal.views.set(key, view);
      mount(key);
      showTrainingFile(element.firstElementChild, item, url, { signal: view.work.signal });
    });
  });
}

// --- Taking training ---
function accountTrainingClient(assignmentId) {
  const base = `/api/training/assignments/${encodeURIComponent(assignmentId)}`;
  const send = (path, method, body) => api(path, { method, body: JSON.stringify(body) });
  const attempts = (id) => `/api/training/quiz-attempts/${encodeURIComponent(id)}`;
  return {
    readOnly: Boolean(state.viewAs),
    previewQuiz: async (id) => (await api(`${base}/quizzes/${encodeURIComponent(id)}/preview`)).attempt,
    checkQuiz: async (id, answers) => (await api(`${base}/quizzes/${encodeURIComponent(id)}/preview`, { method: 'POST', body: JSON.stringify({ answers }), recordsNothing: true })).attempt,
    attempt: async (id) => (await api(attempts(id))).attempt,
    async load() {
      const detail = await api(base);
      const id = detail.assignment.status === 'VERIFIED' && detail.assignment.certificateId;
      return { course: detail.course, assignment: detail.assignment, quizAttempts: detail.quizAttempts, path: detail.path.filter((item) => !item.trainerOnly), hiddenGuides: detail.path.filter((item) => item.trainerOnly).length, evidenceCount: detail.attachments.length, certificate: id ? (await api(`/api/training/certifications/${encodeURIComponent(id)}`)).certification : null };
    },
    fileUrl: (item) => trainingFileUrl(item.url),
    track: (id, action, revisionId, seen = {}) => send(`${base}/materials/${encodeURIComponent(id)}`, 'POST', { action, revisionId, ...seen }),
    startQuiz: async (id) => (await send(`${base}/quizzes/${encodeURIComponent(id)}/attempts`, 'POST', {})).attempt,
    saveAnswers: (id, answers) => send(attempts(id), 'PATCH', { answers }),
    submitQuiz: async (id, answers) => (await send(`${attempts(id)}/submit`, 'POST', { answers })).attempt,
    complete: (body) => send(base, 'PATCH', { status: 'COMPLETED', ...body }),
    uploadEvidence: (file) => { const form = new FormData(); form.set('file', file); return api(`${base}/attachments`, { method: 'POST', body: form }); }
  };
}

// Training opens as a page of the app, not in a popup: steps on one side, the current file or quiz on the other.
async function openTrainingPlayer(assignmentId, { push = true } = {}) {
  const leave = async () => {
    state.taking = null;
    history.replaceState({ page: state.page }, '', pageUrl(state.page));
    await loadPage(state.page, { historyMode: 'none' });
    window.scrollTo(0, 0);
  };
  const emptyNote = ({ hiddenGuides }) => `<div class="alert ${can('training.manage') ? 'warning' : 'info'}"><strong>There is nothing to read or watch in this training yet.</strong> ${hiddenGuides && can('training.manage') ? `It has ${hiddenGuides} instructor guide${hiddenGuides === 1 ? '' : 's'}, which only trainers see. Open the training to show ${hiddenGuides === 1 ? 'it' : 'them'} to employees or to add other files.` : 'Your trainer goes through it with you. Sign below when you are done.'}</div>`;
  const player = createTrainingPlayer(accountTrainingClient(assignmentId), {
    formatTimestamp, certificateMarkup, emptyNote, exitLabel: state.viewAs ? 'Close' : 'Save and close', doneLabel: 'Close', onExit: leave, onDone: leave
  });
  state.modal = null;
  state.taking = { assignmentId, player };
  const url = new URL(pageUrl(state.page), location.origin);
  url.searchParams.set('take', assignmentId);
  history[push ? 'pushState' : 'replaceState']({ page: state.page, take: assignmentId }, '', url);
  render();
  window.scrollTo(0, 0);
  await player.start();
}

function renderTaking() {
  const { element } = state.taking.player;
  const at = element.querySelector('.player-body')?.scrollTop || 0;
  // Employees see the training and nothing else. Managers keep the menu.
  if (can('training.manage')) shell('<div class="taking"></div>');
  else {
    app.innerHTML = writable(`<main class="main taking-only" ${state.viewAs ? 'data-viewing-as' : ''}>${state.viewAs ? viewAsBannerMarkup() : ''}<h1 class="sr-only">Training</h1><div class="taking"></div></main>`);
    bindShell();
  }
  document.querySelector('.taking').append(element);
  if (at) element.querySelector('.player-body').scrollTop = at;
}

// --- Quiz editor ---
function blankQuizQuestion() { return { type: 'SINGLE', prompt: '', options: ['', ''], correct: [], explanation: '' }; }

function openQuizEditor(parent, quizItem, materialId = null) {
  const course = parent.detail.course;
  const base = quizItem?.draft || quizItem?.published;
  const source = base ? JSON.parse(JSON.stringify(base)) : {};
  const file = materialId ? course.materials.find((m) => m.id === materialId) : null;
  state.modal = {
    type: 'training-quiz-edit', parent, course, courseQuizId: quizItem?.id || null, liveVersion: quizItem?.published?.version || null, dirty: false,
    quiz: {
      title: source.title || `${file?.title || course.title} quiz`.slice(0, 180), instructions: source.instructions || '', passingScore: source.passingScore ?? course.passingScore ?? 80,
      place: quizItem ? (quizItem.materialId ? `FILE:${quizItem.materialId}` : 'KEEP') : materialId ? `FILE:${materialId}` : 'END',
      maxAttempts: source.maxAttempts ?? '', changeSummary: quizItem?.draft?.changeSummary || '', questions: source.questions?.length ? source.questions : [blankQuizQuestion()]
    }
  };
  render();
}

function quizPlaceOptions(modal) {
  const option = (value, label) => `<option value="${escapeHtml(value)}" ${modal.quiz.place === value ? 'selected' : ''}>${escapeHtml(label)}</option>`;
  const standsAlone = modal.courseQuizId && !modal.course.quizzes.find((q) => q.id === modal.courseQuizId)?.materialId;
  return `${modal.course.materials.length ? `<optgroup label="On the page after a file">${modal.course.materials.map((m) => option(`FILE:${m.id}`, `After “${m.title}”`)).join('')}</optgroup>` : ''}<optgroup label="As its own step">${standsAlone ? option('KEEP', 'Where it is now') : ''}${option('END', 'At the end, covering everything')}${option('START', 'At the beginning')}</optgroup>`;
}

function quizQuestionEditorMarkup(q, i, total) {
  const multi = q.type === 'MULTIPLE';
  return `<fieldset class="quiz-question" data-question="${i}">
    <legend>Question ${i + 1}</legend>
    <div class="quiz-question-tools"><button type="button" class="ghost" data-quiz-action="up" ${i === 0 ? 'disabled' : ''} aria-label="Move question ${i + 1} up">↑</button><button type="button" class="ghost" data-quiz-action="down" ${i === total - 1 ? 'disabled' : ''} aria-label="Move question ${i + 1} down">↓</button><button type="button" class="ghost" data-quiz-action="remove" aria-label="Remove question ${i + 1}">Remove</button></div>
    <div class="field"><label>Type<select data-quiz-field="type">${Object.entries(QUIZ_TYPE_LABELS).map(([v, l]) => `<option value="${v}" ${v === q.type ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></label></div>
    <div class="field"><label>Question<textarea data-quiz-field="prompt" rows="2" maxlength="2000">${escapeHtml(q.prompt)}</textarea></label></div>
    <div class="quiz-options"><span class="quiz-options-label">${multi ? 'Answers — check every correct one' : 'Answers — select the correct one'}</span>
      ${q.options.map((option, o) => `<div class="quiz-option" data-option="${o}"><input type="${multi ? 'checkbox' : 'radio'}" name="quiz-correct-${i}" data-quiz-correct ${q.correct.includes(o) ? 'checked' : ''} aria-label="Answer ${o + 1} is correct" />${q.type === 'TRUE_FALSE' ? `<span>${escapeHtml(option)}</span>` : `<textarea data-quiz-option data-one-line rows="1" maxlength="500" aria-label="Question ${i + 1}, answer ${o + 1}" placeholder="Answer ${o + 1}">${escapeHtml(option)}</textarea>${q.options.length > 2 ? `<button type="button" class="ghost" data-quiz-action="remove-option" aria-label="Remove answer ${o + 1}">×</button>` : ''}`}</div>`).join('')}
      ${q.type !== 'TRUE_FALSE' && q.options.length < 8 ? '<button type="button" class="ghost" data-quiz-action="add-option">Add answer</button>' : ''}</div>
    <div class="field"><label>Explanation (shown after passing)<textarea data-quiz-field="explanation" rows="2" maxlength="2000" placeholder="Optional">${escapeHtml(q.explanation || '')}</textarea></label></div>
  </fieldset>`;
}

function quizEditorMarkup(modal) {
  const q = modal.quiz;
  return `<div class="modal-backdrop"><div class="modal corrective-modal training-program-modal">
    <div class="modal-head"><div><h3>${modal.courseQuizId ? 'Edit quiz' : 'Add quiz'}</h3><p class="muted">${escapeHtml(modal.course.title)}</p></div><button class="close-btn" type="button" data-close-modal aria-label="Back to training">×</button></div>
    <form id="training-quiz-form" data-keep-open><div class="modal-body"><div id="modal-error"></div>
      ${modal.liveVersion ? `<div class="alert info">Version ${modal.liveVersion} stays live until you publish. Publishing creates a new version: finished results keep the version they were taken on, and anyone partway through starts over without losing an attempt.</div>` : ''}
      <div class="form-grid">
        <div class="field span-2"><label>Quiz title<input name="title" maxlength="180" value="${escapeHtml(q.title)}" required /></label></div>
        <div class="field span-2"><label>When it appears<select name="place">${quizPlaceOptions(modal)}</select></label><small>Employees must pass this quiz before the page after it opens. A quiz on a file moves with that file.</small></div>
        <div class="field"><label>Passing score (%)<input name="passingScore" type="number" min="1" max="100" value="${escapeHtml(q.passingScore)}" required /></label></div>
        <div class="field"><label>Attempts allowed<input name="maxAttempts" type="number" min="1" max="50" value="${escapeHtml(q.maxAttempts ?? '')}" placeholder="Unlimited" /></label></div>
        <div class="field span-2"><label>Instructions<textarea name="instructions" rows="2" maxlength="4000" placeholder="Optional">${escapeHtml(q.instructions)}</textarea></label></div>
        ${modal.liveVersion ? `<div class="field span-2"><label>What changed in this version<textarea name="changeSummary" rows="1" maxlength="2000" placeholder="Optional, kept in the version history">${escapeHtml(q.changeSummary)}</textarea></label></div>` : ''}
      </div>
      <div id="quiz-questions">${q.questions.map((question, i) => quizQuestionEditorMarkup(question, i, q.questions.length)).join('')}</div>
      <button type="button" class="secondary" data-quiz-action="add">Add question</button>
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Back to training</button><button type="button" class="secondary" data-quiz-save>Save draft</button><button type="submit" class="primary">Publish quiz</button></div></form>
  </div></div>`;
}

function bindQuizEditor() {
  const modal = state.modal;
  const form = document.querySelector('#training-quiz-form');
  if (!form) return;
  const quiz = modal.quiz;
  const list = form.querySelector('#quiz-questions');
  const redraw = (focusSelector) => {
    list.innerHTML = writable(quiz.questions.map((question, i) => quizQuestionEditorMarkup(question, i, quiz.questions.length)).join(''));
    if (focusSelector) list.querySelector(focusSelector)?.focus();
  };
  const at = (element) => {
    const index = Number(element.closest('[data-question]')?.dataset.question);
    return { index, question: quiz.questions[index], option: Number(element.closest('[data-option]')?.dataset.option) };
  };
  form.addEventListener('input', (event) => {
    const el = event.target;
    modal.dirty = true;
    if (['title', 'place', 'passingScore', 'maxAttempts', 'instructions', 'changeSummary'].includes(el.name)) quiz[el.name] = el.value;
    else if (el.dataset.quizField && el.dataset.quizField !== 'type') at(el).question[el.dataset.quizField] = el.value;
    else if ('quizOption' in el.dataset) { const { question, option } = at(el); question.options[option] = el.value; }
  });
  form.addEventListener('change', (event) => {
    const el = event.target;
    if (el.dataset.quizField === 'type') {
      const { question, index } = at(el);
      const wasTrueFalse = question.type === 'TRUE_FALSE';
      question.type = el.value;
      if (el.value === 'TRUE_FALSE') Object.assign(question, { options: ['True', 'False'], correct: [] });
      else if (wasTrueFalse) Object.assign(question, { options: ['', ''], correct: [] });
      else if (el.value === 'SINGLE') question.correct = question.correct.slice(0, 1);
      redraw(`[data-question="${index}"] [data-quiz-field="type"]`);
    } else if ('quizCorrect' in el.dataset) {
      const { question, option } = at(el);
      if (question.type === 'MULTIPLE') question.correct = el.checked ? [...question.correct, option].sort((a, b) => a - b) : question.correct.filter((o) => o !== option);
      else question.correct = [option];
    }
  });
  form.addEventListener('click', (event) => {
    const button = event.target.closest('[data-quiz-action]');
    if (!button) return;
    const { index, question, option } = at(button);
    const action = button.dataset.quizAction;
    modal.dirty = true;
    if (action === 'add') { quiz.questions.push(blankQuizQuestion()); redraw(`[data-question="${quiz.questions.length - 1}"] textarea`); }
    if (action === 'remove') { quiz.questions.splice(index, 1); redraw(); }
    if (action === 'up' || action === 'down') {
      const target = action === 'up' ? index - 1 : index + 1;
      [quiz.questions[index], quiz.questions[target]] = [quiz.questions[target], quiz.questions[index]];
      redraw(`[data-question="${target}"] [data-quiz-action="${action}"]`);
    }
    if (action === 'add-option') { question.options.push(''); redraw(`[data-question="${index}"] [data-option="${question.options.length - 1}"] [data-quiz-option]`); }
    if (action === 'remove-option') {
      question.options.splice(option, 1);
      question.correct = question.correct.filter((o) => o !== option).map((o) => (o > option ? o - 1 : o));
      redraw(`[data-question="${index}"] [data-quiz-action="add-option"]`);
    }
  });
  const save = async () => {
    const { place, ...fields } = quiz;
    const materialId = place.startsWith('FILE:') ? place.slice(5) : null;
    const body = JSON.stringify({ ...fields, materialId, passingScore: Number(quiz.passingScore), maxAttempts: quiz.maxAttempts === '' || quiz.maxAttempts === null ? null : Number(quiz.maxAttempts) });
    const created = !modal.courseQuizId;
    const result = await api(created ? `/api/training/courses/${encodeURIComponent(modal.course.id)}/quizzes` : `/api/training/quizzes/${encodeURIComponent(modal.courseQuizId)}`, { method: created ? 'POST' : 'PUT', body });
    modal.courseQuizId = result.quiz.courseQuizId;
    if (place === 'START' || place === 'END') {
      const others = trainingContentItems(modal.course).filter((item) => item.id !== modal.courseQuizId);
      const own = { kind: 'QUIZ', id: modal.courseQuizId };
      await saveTrainingContentOrder(modal.course.id, place === 'START' ? [own, ...others] : [...others, own]);
      quiz.place = 'KEEP';
    }
    modal.dirty = false;
    return result;
  };
  const finish = async (notice) => {
    state.data.training = await api('/api/training');
    const { parent } = modal;
    await openTrainingCourseModal(modal.course.id, { typed: parent.typed, staged: parent.staged, scrollTop: parent.scrollTop, notice });
  };
  const run = async (work) => {
    if (!form.reportValidity()) return false;
    const buttons = form.querySelectorAll('.modal-foot button');
    buttons.forEach((b) => { b.disabled = true; });
    try { await work(); return true; } catch (err) { showModalError(err.message); buttons.forEach((b) => { b.disabled = false; }); return false; }
  };
  modal.saveAll = () => run(save);
  form.querySelector('[data-quiz-save]').addEventListener('click', () => run(async () => {
    const { problems } = await save();
    await finish(problems.length ? `Draft saved. ${problems.length} thing${problems.length === 1 ? '' : 's'} to fix before it can be published.` : 'Draft saved and ready to publish.');
  }));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    run(async () => {
      const { quiz: saved } = await save();
      const { mustRetake } = await api(`/api/training/quizzes/${encodeURIComponent(modal.courseQuizId)}/publish`, { method: 'POST', body: '{}' });
      await finish(`“${saved.title}” version ${saved.version} is live.${mustRetake ? ` ${mustRetake} ${mustRetake === 1 ? 'person who had passed and has not finished the training has' : 'people who had passed and have not finished the training have'} to take it again, because the passing score went up.` : ''}`);
    });
  });
}

// --- Taking a quiz ---



// --- Graded result ---
async function openQuizResult(attemptId, parent) {
  const { attempt } = await api(`/api/training/quiz-attempts/${encodeURIComponent(attemptId)}`);
  state.modal = { type: 'training-quiz-result', attempt, parent, attempts: (parent?.detail?.quizAttempts || []).filter((x) => x.courseQuizId === attempt.courseQuizId), own: parent?.detail?.assignment?.employeeUserId === state.me.user.id };
  render();
}


function quizResultMarkup({ attempt: a, attempts, own }) {
  return `<div class="modal-backdrop"><div class="modal corrective-modal training-program-modal">
    <div class="modal-head"><div><h3>${escapeHtml(a.title)}</h3><p class="muted">Attempt ${a.number}</p></div><button class="close-btn" type="button" data-close-modal aria-label="Back to training record">×</button></div>
    <div class="modal-body"><div id="modal-error"></div>
      ${attemptReviewMarkup(a, { formatTimestamp, own })}
      ${attempts.filter((x) => x.status === 'SUBMITTED').length > 1 ? `<h4>All attempts</h4>${attemptListMarkup(attempts, { formatTimestamp, current: a.id })}` : ''}
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Back to training record</button></div></div></div>`;
}

function bindQuizResult() {
  const { parent } = state.modal;
  document.querySelectorAll('.modal [data-quiz-attempt]').forEach((button) => button.addEventListener('click', () => openQuizResult(button.dataset.quizAttempt, parent).catch((err) => showModalError(err.message))));
}


// --- Certificate ---
function certificateMarkup(c) {
  const d = c.details || {};
  const verification = { VERIFIER: `Verified by ${d.verification?.verifiedByName || 'an authorized verifier'}`, QUIZ: (d.quizzes || []).length > 1 ? 'Verified by passing every quiz' : 'Verified by passing the quiz', NOT_REQUIRED: 'Completed under a requirement that does not need separate verification' }[d.verification?.method] || '';
  const reviewed = (d.materials || []).filter((m) => !(['QUIZ', 'ROSTER_TEMPLATE'].includes(m.materialType) || (m.materialType === 'INSTRUCTOR_GUIDE' && !m.reviewedAt)));
  const status = c.status === 'REVOKED' ? `Revoked ${formatTimestamp(c.revokedAt)}${c.revokedReason ? `. ${c.revokedReason}` : ''}` : c.expired || c.status === 'EXPIRED' ? `Expired ${formatDate(c.expirationDate)}` : '';
  return `<article class="certificate ${status ? 'void' : ''}">
    ${status ? `<p class="certificate-status">${escapeHtml(status)}</p>` : ''}
    <p class="certificate-org">${escapeHtml(d.organizationName || c.issuer)}</p>
    <h2>Certificate of Training</h2>
    <p>This certifies that</p>
    <p class="certificate-name">${escapeHtml(d.employeeName || c.userName)}</p>
    <p>completed</p>
    <p class="certificate-course">${escapeHtml(d.courseTitle || c.title)}</p>
    ${d.regulatoryCitation ? `<p class="certificate-basis">Reference: ${escapeHtml(d.regulatoryCitation)}</p>` : ''}
    <dl class="certificate-facts">
      ${d.completedAt ? `<div><dt>Training completed</dt><dd><time datetime="${escapeHtml(d.completedAt)}">${escapeHtml(formatTimestamp(d.completedAt))}</time></dd></div>` : ''}
      <div><dt>Certificate issued</dt><dd><time datetime="${escapeHtml(c.issuedAt)}">${escapeHtml(formatTimestamp(c.issuedAt))}</time></dd></div>
      <div><dt>Valid until</dt><dd>${c.expirationDate ? escapeHtml(formatDate(c.expirationDate)) : 'No expiration'}</dd></div>
      <div><dt>Certificate number</dt><dd>${escapeHtml(c.credentialNumber)}</dd></div>
      ${d.score != null ? `<div><dt>Score</dt><dd>${d.score}%</dd></div>` : ''}
      ${d.signature ? `<div><dt>Signed by</dt><dd>${escapeHtml(d.signature.name)}</dd></div>` : ''}
      ${d.employeeId ? `<div><dt>Employee ID</dt><dd>${escapeHtml(d.employeeId)}</dd></div>` : ''}
      ${d.facilityName ? `<div><dt>Facility</dt><dd>${escapeHtml(d.facilityName)}</dd></div>` : ''}
    </dl>
    ${reviewed.length ? `<div class="certificate-materials"><strong>Trained on</strong><ul>${reviewed.map((m) => `<li>${escapeHtml(m.title)}, ${escapeHtml(revisionLabel(m).replace('Revision', 'revision'))}</li>`).join('')}${(d.quizzes || []).map((q) => `<li>${escapeHtml(q.title || 'Quiz')} (quiz version ${q.version}), passed with ${q.score}%</li>`).join('')}</ul></div>` : ''}
    <p class="certificate-verification">${escapeHtml(verification)}${d.verification?.verifiedAt && d.verification.method !== 'NOT_REQUIRED' ? ` on ${escapeHtml(formatTimestamp(d.verification.verifiedAt))}` : ''}.</p>
  </article>`;
}

function certificateModalMarkup(c) {
  return `<div class="modal-backdrop"><div class="modal corrective-modal certificate-modal">
    <div class="modal-head"><h3>Training certificate</h3><button class="close-btn" data-close-modal aria-label="Close">×</button></div>
    <div class="modal-body"><div id="modal-error"></div>${certificateMarkup(c)}
      ${can('training.manage') && c.status !== 'REVOKED' ? `<details class="record-controls"><summary>Revoke certificate</summary><form id="certificate-revoke-form" data-guard><div class="field"><label>Reason<textarea name="revokedReason" rows="2" maxlength="2000" required></textarea></label><small>Revoking is permanent. To have this person retrain, open the training record and change its status to Assigned.</small></div><button class="danger" type="submit">Revoke certificate</button></form></details>` : ''}
    </div>
    <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button>${c.trainingAssignmentId ? '<button type="button" class="secondary" data-certificate-training>Open training record</button>' : ''}<button type="button" class="primary" data-certificate-print>Print or save as PDF</button></div>
  </div></div>`;
}

function bindCertificateModal() {
  const c = state.modal.detail.certification;
  document.querySelector('[data-certificate-print]')?.addEventListener('click', () => window.print());
  document.querySelector('[data-certificate-training]')?.addEventListener('click', () => openTrainingRecord(c.trainingAssignmentId));
  const modal = state.modal;
  bindGuardedForm('certificate-revoke-form', async (fd) => {
    const result = await api(`/api/training/certifications/${encodeURIComponent(c.id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'REVOKED', revokedReason: fd.get('revokedReason') }) });
    state.data.training = await api('/api/training');
    modal.typed = {};
    if (modal.savingToClose) return;
    state.modal = { type: 'training-certificate', detail: result };
    render();
  });
}

// --- Settings: training lists ---
const TRAINING_LIST_COPY = {
  DEPARTMENT: { title: 'Departments', text: '', one: 'department' },
  JOB_TYPE: { title: 'Job types', text: '', one: 'job type' },
  EQUIPMENT: { title: 'Equipment', text: 'Say which departments and job types use it, and which training comes with it. Only the people who use it are assigned that training.', one: 'equipment' },
  CATEGORY: { title: 'Training categories', text: '', one: 'category' }
};

// "Manufacturing, Press Operator": who a row of an equipment's users stands for.
const equipmentUserLabel = ({ departmentId, jobTypeId }) => [departmentId && trainingListName(departmentId), jobTypeId && trainingListName(jobTypeId)].filter(Boolean).join(', ');
const usesEquipment = (users, { departmentId, jobTypeId }) => users.some((u) => (u.departmentId || u.jobTypeId) && (!u.departmentId || u.departmentId === departmentId) && (!u.jobTypeId || u.jobTypeId === jobTypeId));
const listItemSummary = (item) => (item.type === 'EQUIPMENT'
  ? [item.users.length || item.employees.length ? `Used by ${[...item.users.map(equipmentUserLabel), ...item.employees.slice(0, 5).map((p) => p.name), ...(item.employees.length > 5 ? [`${item.employees.length - 5} more employees`] : [])].join('; ')}` : 'Nobody uses it yet', item.courseIds.length ? `Training: ${item.courseIds.map((id) => (state.data.training.courses || []).find((c) => c.id === id)?.title || 'Training').join(', ')}` : 'No training linked']
  : [item.usedBy?.length ? `Used by ${item.usedBy.join(', ')}` : 'Not used yet']).join(' · ');

function renderTrainingSettings() {
  const lists = state.data.training?.lists || [];
  shell(`<div class="simple-page-head"><div><h2>Lists</h2><p>The choices offered when you add people and training. Renaming an entry updates it everywhere.</p></div><div class="page-actions"><button class="secondary" type="button" data-page="import-history">Import history</button></div></div>
    ${Object.keys(TRAINING_LIST_COPY).map((type) => {
      const copy = TRAINING_LIST_COPY[type];
      const items = lists.filter((item) => item.type === type);
      return `<section class="panel training-list-panel"><div class="panel-head"><div><h3>${copy.title}</h3>${copy.text ? `<p class="muted">${copy.text}</p>` : ''}</div><div class="training-button-row">${IMPORT_OF_LIST[type] ? `<button class="ghost" type="button" data-list-import="${IMPORT_OF_LIST[type]}" aria-label="Import ${copy.title.toLowerCase()} from a file">Import a file</button>` : ''}<button class="secondary" type="button" data-list-add="${type}">Add ${copy.one}</button></div></div>
        ${items.length ? `<ul class="training-rule-list">${items.map((item) => `<li><div><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(listItemSummary(item))}</small></div><div class="training-button-row"><button type="button" class="secondary" data-list-edit="${escapeHtml(item.id)}">Edit</button><button type="button" class="ghost" data-list-remove="${escapeHtml(item.id)}" aria-label="Remove ${escapeHtml(item.name)}">Remove</button></div></li>`).join('')}</ul>` : '<p class="training-section-summary">Nothing on this list yet.</p>'}</section>`;
    }).join('')}`);
  document.querySelectorAll('[data-list-import]').forEach((b) => b.addEventListener('click', () => openImport(b.dataset.listImport)));
  document.querySelectorAll('[data-list-add]').forEach((b) => b.addEventListener('click', () => openTrainingListItem({ type: b.dataset.listAdd, name: '', users: [], employees: [], courseIds: [] })));
  document.querySelectorAll('[data-list-edit]').forEach((b) => b.addEventListener('click', () => openTrainingListItem(lists.find((item) => item.id === b.dataset.listEdit))));
  document.querySelectorAll('[data-list-remove]').forEach((b) => b.addEventListener('click', async () => {
    const item = lists.find((x) => x.id === b.dataset.listRemove);
    if (!confirm(`Remove “${item.name}”?`)) return;
    try { await api(`/api/training/lists/${encodeURIComponent(item.id)}`, { method: 'DELETE' }); await loadTrainingLists(); setFlash('success', `“${item.name}” removed.`); }
    catch (err) { setFlash('error', err.message); window.scrollTo(0, 0); }
  }));
}

async function loadTrainingLists() {
  // Equipment also needs the trainings it can come with and the people who would use it.
  const [training, { lists }] = await Promise.all([api('/api/training'), api('/api/training/lists')]);
  state.data.training = { ...training, lists };
}

function openTrainingListItem(item) {
  state.modal = { type: 'training-list-item', item };
  render();
}

const equipmentUserRow = (i, user = {}) => `<div class="equipment-user" data-user-row="${i}">${listField('DEPARTMENT', `departmentId${i}`, 'Department', user.departmentId, '', 'Any department')}${listField('JOB_TYPE', `jobTypeId${i}`, 'Job type', user.jobTypeId, '', 'Any job type')}<button type="button" class="ghost" data-user-remove aria-label="Remove this row">×</button></div>`;

function equipmentFieldsMarkup(item, rows) {
  const chosen = new Set(item.courseIds), courses = state.data.training.courses || [];
  return `<fieldset class="training-fieldset"><legend>Who uses it</legend><p class="subhead">By department and job type</p><div id="equipment-users">${(rows || (item.users.length || item.employees?.length ? item.users : [{}])).map((user, i) => equipmentUserRow(i, user)).join('')}</div><button type="button" class="ghost" data-user-add>Add a department or job type</button>
      <p class="subhead">Specific employees</p><ul class="picked-people" data-people-picked></ul>
      <div class="field"><label>Add an employee<input type="search" data-people-search placeholder="Search name or ID" autocomplete="off" /></label><div class="person-choices" data-people-found></div></div>
      <p class="training-section-summary" id="equipment-people" aria-live="polite"></p></fieldset>
    <fieldset class="training-fieldset"><legend>Training and safety procedures that come with it</legend>
      ${courses.length ? `<div class="training-check-grid">${courses.map((c) => `<label class="check-row"><input type="checkbox" name="courseIds" value="${escapeHtml(c.id)}" ${chosen.has(c.id) ? 'checked' : ''} /><span>${escapeHtml(c.title)}${c.active ? '' : `<small>${c.draft ? 'Draft' : 'Not active'}</small>`}</span></label>`).join('')}</div>` : ''}
      <div class="new-course"><label class="check-row"><input type="checkbox" name="createCourse" /><span>Create a new training<small>It opens after you save, so you can add its procedure, videos and quiz.</small></span></label>
        <div class="field" data-new-course hidden><label>Name of the new training<input name="newCourse" maxlength="180" autocomplete="off" /></label></div></div></fieldset>`;
}

function trainingListItemMarkup({ item, rows }) {
  const copy = TRAINING_LIST_COPY[item.type];
  return `<div class="modal-backdrop"><div class="modal task-modal"><div class="modal-head"><h3>${item.id ? `Edit ${copy.one}` : `Add ${copy.one}`}</h3><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <form id="training-list-form" data-guard><div class="modal-body"><div id="modal-error"></div>
      <div class="field"><label>Name<input name="name" maxlength="80" value="${escapeHtml(item.name)}" required /></label></div>
      ${item.type === 'EQUIPMENT' ? equipmentFieldsMarkup(item, rows) : ''}
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Save</button></div></form></div></div>`;
}

function bindTrainingListItem() {
  const modal = state.modal;
  const { item } = modal;
  const form = document.querySelector('#training-list-form'), box = document.querySelector('#equipment-users');
  const readUsers = (fd) => [...box.querySelectorAll('[data-user-row]')].map((row) => { const department = listChoice(fd, `departmentId${row.dataset.userRow}`), job = listChoice(fd, `jobTypeId${row.dataset.userRow}`); return { departmentId: department.id, department: department.name, jobTypeId: job.id, jobTitle: job.name }; });
  if (box) {
    modal.people ??= (item.employees || []).map((p) => p.userId);
    const count = () => {
      const users = readUsers(new FormData(form)), people = (state.data.training.profiles || []).filter((p) => usesEquipment(users, p) || modal.people.includes(p.userId));
      document.querySelector('#equipment-people').textContent = users.some((u) => u.departmentId || u.jobTypeId) || modal.people.length ? `${people.length} ${people.length === 1 ? 'person' : 'people'} right now${people.length ? `: ${people.slice(0, 6).map((p) => p.userName).join(', ')}${people.length > 6 ? ` and ${people.length - 6} more` : ''}` : ''}.${users.some((u) => u.departmentId || u.jobTypeId) ? ' People who join later or change jobs are included.' : ''}` : 'Choose a department, a job type, or both, or add employees one by one.';
    };
    // Employees who use it besides what comes with their job. The same list as on their own record.
    const all = state.data.training.profiles || [], picked = form.querySelector('[data-people-picked]'), search = form.querySelector('[data-people-search]'), found = form.querySelector('[data-people-found]');
    const showPeople = () => {
      picked.innerHTML = modal.people.map((id) => { const p = all.find((x) => x.userId === id); return `<li><span><strong>${escapeHtml(p?.userName || item.employees?.find((x) => x.userId === id)?.name || 'Employee')}</strong><small>${escapeHtml([p?.employeeId, p?.jobTypeName, p?.department].filter(Boolean).join(' · '))}</small></span><button type="button" class="ghost" data-person-off="${escapeHtml(id)}" aria-label="Remove ${escapeHtml(p?.userName || 'this employee')}">×</button></li>`; }).join('') || '<li class="muted">Nobody added one by one.</li>';
    };
    const showFound = () => {
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = words.length ? all.filter((p) => !modal.people.includes(p.userId) && words.every((w) => `${p.userName} ${p.employeeId}`.toLowerCase().includes(w))).slice(0, 6) : [];
      found.innerHTML = hits.map((p) => `<button type="button" class="secondary" data-person-on="${escapeHtml(p.userId)}"><strong>${escapeHtml(p.userName)}</strong><small>${escapeHtml([p.employeeId, p.jobTypeName, p.department].filter(Boolean).join(' · '))}</small></button>`).join('') || (words.length ? '<p class="training-section-summary">Nobody else matches.</p>' : '');
    };
    const people = (ids) => { modal.people = ids; modal.typed[form.id] = readGuardedFields(form); showPeople(); showFound(); count(); };
    search.addEventListener('input', showFound);
    found.addEventListener('click', (event) => { const on = event.target.closest('[data-person-on]'); if (!on) return; search.value = ''; people([...modal.people, on.dataset.personOn]); search.focus(); });
    picked.addEventListener('click', (event) => { const off = event.target.closest('[data-person-off]'); if (off) people(modal.people.filter((id) => id !== off.dataset.personOff)); });
    showPeople();
    let next = box.children.length;
    const changed = () => { modal.rows = readUsers(new FormData(form)); count(); };
    document.querySelector('[data-user-add]').addEventListener('click', () => { box.insertAdjacentHTML('beforeend', writable(equipmentUserRow(next))); next += 1; bindListFields(form); changed(); });
    box.addEventListener('click', (event) => { if (!('userRemove' in event.target.dataset)) return; event.target.closest('[data-user-row]').remove(); modal.typed[form.id] = readGuardedFields(form); changed(); });
    form.addEventListener('change', count);
    bindListFields(form);
    count();
    // The new training is named after the equipment until somebody types a name of their own.
    const { createCourse, newCourse, name } = form.elements, usual = () => (name.value.trim() ? `${name.value.trim().replace(/\s+/g, ' ')} Operation Training` : '');
    modal.courseNamed ??= false;
    const showNewCourse = () => {
      form.querySelector('[data-new-course]').hidden = !createCourse.checked;
      newCourse.required = createCourse.checked;
      if (!modal.courseNamed) newCourse.value = usual();
    };
    name.addEventListener('input', showNewCourse);
    createCourse.addEventListener('change', () => { showNewCourse(); if (createCourse.checked) { newCourse.focus(); newCourse.select(); } });
    newCourse.addEventListener('input', () => { modal.courseNamed = Boolean(newCourse.value.trim()) && newCourse.value.trim() !== usual(); });
    showNewCourse();
  }
  bindGuardedForm('training-list-form', async (fd) => {
    const body = { type: item.type, name: fd.get('name') };
    let course = null;
    if (box) {
      const title = fd.get('createCourse') ? String(fd.get('newCourse') || '').trim() : '';
      // Made once, even if saving the equipment has to be tried again.
      if (title && modal.created?.title !== title) modal.created = (await api('/api/training/courses', { method: 'POST', body: JSON.stringify({ title, assignMode: 'MANUAL', active: false }) })).course;
      if (title) course = modal.created;
      Object.assign(body, { users: readUsers(fd), employeeIds: modal.people, courseIds: [...fd.getAll('courseIds'), ...(course ? [course.id] : [])] });
    }
    // Training that comes with equipment is for the people who use it, not for the whole company.
    const narrowed = (state.data.training.courses || []).filter((c) => c.assignMode === 'EVERYONE' && (body.courseIds || []).includes(c.id));
    if (narrowed.length && !confirm(`${narrowed.map((c) => `“${c.title}”`).join(' and ')} ${narrowed.length === 1 ? 'is' : 'are'} assigned to everyone now. From now on only the people who use ${body.name} have to take ${narrowed.length === 1 ? 'it' : 'them'}, and anyone else who has not started is taken off. Continue?`)) throw new Error('Not saved. Uncheck the training that everyone should keep taking.');
    const { assigned, withdrawn } = await api(item.id ? `/api/training/lists/${encodeURIComponent(item.id)}` : '/api/training/lists', { method: item.id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
    modal.typed = {};
    await loadTrainingLists();
    const message = `Saved.${assigned ? ` ${assigned} training assignment${assigned === 1 ? ' was' : 's were'} added.` : ''}${withdrawn ? ` ${withdrawn} that ${withdrawn === 1 ? 'is' : 'are'} no longer needed ${withdrawn === 1 ? 'was' : 'were'} taken back.` : ''}`;
    // Straight on to the new training, also when the equipment was saved by closing this popup.
    const openCourse = () => openTrainingCourseModal(course.id, { notice: `${message} Now add the files for this training. It is turned on when you save it.` });
    if (modal.savingToClose) { if (course) modal.afterClose = openCourse; return; }
    if (course) { await openCourse(); return; }
    state.modal = null;
    setFlash('success', message);
  });
}

function trainingStatusBadge(status, overdue = false, withdrawn = false) {
  if (withdrawn) return '<span class="badge">No longer required</span>';
  if (overdue) return '<span class="badge red">Overdue</span>';
  const cls = status === 'VERIFIED' ? 'green' : status === 'COMPLETED' || status === 'IN_PROGRESS' ? 'amber' : status === 'EXPIRED' ? 'red' : status === 'WAIVED' ? '' : '';
  return `<span class="badge ${cls}">${escapeHtml(TRAINING_STATUS_LABELS[status] || status)}</span>`;
}

function certificationStatusBadge(status, expired = false) {
  if (expired || status === 'EXPIRED') return '<span class="badge red">Expired</span>';
  const cls = status === 'ACTIVE' ? 'green' : status === 'PENDING_RENEWAL' ? 'amber' : status === 'REVOKED' ? 'red' : '';
  return `<span class="badge ${cls}">${escapeHtml(CERT_STATUS_LABELS[status] || status)}</span>`;
}

function trainingAssigneeOptions(selected = '') {
  const people = state.data.training?.profiles || [];
  return `<option value="">Select employee</option>${people.map((p) => `<option value="${escapeHtml(p.userId)}" ${p.userId === selected ? 'selected' : ''}>${escapeHtml(personLabel(p))}</option>`).join('')}`;
}

function trainingFacilityOptions(selected = '', blankLabel = 'Organization-wide / no facility') {
  return `<option value="">${escapeHtml(blankLabel)}</option>${(state.data.facilities || []).map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === selected ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}`;
}

function trainingCourseOptions(selected = '') {
  const courses = (state.data.training?.courses || []).filter((c) => c.active || c.id === selected);
  return `<option value="">Select course</option>${courses.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === selected ? 'selected' : ''}>${escapeHtml(c.title)}</option>`).join('')}`;
}

function trainingAssignmentTable(assignments, { mine = false } = {}) {
  if (!assignments.length) return `<div class="empty compact"><strong>${mine ? 'You have no training to do.' : 'No training here.'}</strong></div>`;
  return `<div class="training-work-list">
    ${assignments.map((a) => {
      const open = ['ASSIGNED', 'IN_PROGRESS'].includes(a.status), step = a.nextStep, percent = Number(a.progress?.percent || 0);
      const next = open ? (step?.outOfAttempts ? `Out of attempts: ${step.title}` : a.employeeUserId !== state.me.user.id ? 'Open' : percent || a.startedAt ? 'Continue' : 'Start') : a.status === 'COMPLETED' ? (mine ? 'Waiting for approval' : 'Approve') : a.status === 'EXPIRED' ? 'Renew' : mine ? 'Completed' : 'Open';
      const when = a.completedAt && !open ? `Completed ${formatDate(a.completedAt)}` : a.dueDate ? `Due ${formatDate(a.dueDate)}` : '';
      return `<button class="training-work-card" type="button" data-open-training-assignment="${escapeHtml(a.id)}">
        <span class="training-work-main"><strong>${escapeHtml(a.courseTitle || 'Training')}</strong><em>${escapeHtml([mine ? '' : a.employeeName || 'Employee', when].filter(Boolean).join(' · '))}</em></span>
        <span class="training-work-state">${mine && !a.overdue && a.status !== 'EXPIRED' ? '' : trainingStatusBadge(a.status, a.overdue, a.withdrawn)}${open && percent ? progressMarkup(percent, `${a.courseTitle || 'Training'} progress`) : ''}</span>
        <span class="training-work-next">${escapeHtml(next)}</span>
      </button>`;
    }).join('')}
  </div>`;
}

function trainingCourseTable(courses) {
  if (!courses.length) return '<div class="empty compact"><strong>No training programs exist yet.</strong><span>Create one, then add the files and videos people are trained on.</span></div>';
  return `<div class="training-course-list">${courses.map((c) => `<div class="training-course-item"><button type="button" class="training-course-card ${c.documented ? '' : 'needs-documentation'}" ${can('training.manage') ? `data-edit-training-course="${escapeHtml(c.id)}"` : ''}>
    <span class="training-course-main"><strong>${escapeHtml(c.title)}</strong><small>${escapeHtml(TRAINING_DELIVERY_LABELS[c.deliveryType] || c.deliveryType)}${c.durationMinutes != null ? ` · ${c.durationMinutes} min` : ''}${c.regulatoryCitation ? ` · ${escapeHtml(c.regulatoryCitation)}` : ''}</small></span>
    <span class="training-course-proof">${c.documented ? `<span class="badge green">${Number(c.materialCount || 0)} file${Number(c.materialCount || 0)===1?'':'s'}</span>` : '<span class="badge amber">No files yet</span>'}<small>${escapeHtml(c.category)} · ${c.quizzes?.length ? `${c.quizzes.length} quiz${c.quizzes.length === 1 ? '' : 'zes'}` : 'No quiz'} · ${escapeHtml(trainingAudienceSummary(c))}</small></span>
    <span class="training-course-state">${c.active ? '<span class="badge green">Active</span>' : `<span class="badge">${c.draft ? 'Draft' : 'Not active'}</span>`}</span>
  </button>${c.inPerson && c.active && c.documented ? `<button type="button" class="secondary" data-course-code="${escapeHtml(c.id)}" aria-label="Sign-in code for ${escapeHtml(c.title)}">Sign-in code</button>` : ''}</div>`).join('')}</div>`;
}

function certificationTable(certs) {
  if (!certs.length) return '<div class="empty">No certifications or credentials are recorded.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Credential</th><th>Employee</th><th>Facility</th><th>Expiration</th><th>Status</th></tr></thead><tbody>
    ${certs.map((c) => `<tr class="clickable-row" data-open-certification="${escapeHtml(c.id)}">
      <td><strong>${escapeHtml(c.title)}</strong><div class="muted">${escapeHtml(c.issuer || 'Issuer not recorded')}${c.credentialNumber ? ` · ${escapeHtml(c.credentialNumber)}` : ''}</div></td>
      <td>${escapeHtml(c.userName || 'Employee')}</td>
      <td>${escapeHtml(c.facilityName || 'Organization-wide')}</td>
      <td>${c.expirationDate ? escapeHtml(formatDate(c.expirationDate)) : 'No expiration'}</td>
      <td>${certificationStatusBadge(c.status, c.expired && c.status !== 'REVOKED')}${c.issuedByTraining ? `<div class="muted">Completed ${escapeHtml(formatDate(c.details?.completedAt, true))}<br>Issued ${escapeHtml(formatDate(c.issuedAt, true))}</div>` : ''}</td>
    </tr>`).join('')}
  </tbody></table></div>`;
}

function renderTraining() {
  const t = state.data.training;
  if (!t) return shell('<div class="loading"><div class="spinner"></div></div>');
  if (!can('training.manage') && !TRAINING_OVERVIEW_ROLES.has(activeMembership().role)) return renderMyTraining(t);
  const manage = can('training.manage');
  const missing = (t.courses || []).filter((c) => c.active !== false && !c.documented);
  shell(`
    <div class="simple-page-head"><div><h2>Training records</h2></div>${manage ? '<div class="page-actions"><button class="primary" id="training-manual-assignment">Assign training</button></div>' : ''}</div>
    ${manage && missing.length ? `<section class="compact-callout warning-callout"><div><strong>${missing.length === 1 ? `${escapeHtml(missing[0].title)} has` : `${missing.length} active trainings have`} no files yet</strong><span>Completions cannot be approved until there is something to be trained on.</span></div><button class="secondary" type="button" data-page="people-training">Open programs</button></section>` : ''}
    <section class="panel training-work-panel">
      <div class="filters"><select id="training-status-filter" aria-label="Status"><option value="">Needs action</option>${Object.entries(TRAINING_STATUS_LABELS).map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select>${manage ? '<label class="filter-check"><input type="checkbox" id="training-mine-filter" /> Assigned to me</label>' : ''}</div>
      <div id="training-assignment-results"></div>
    </section>
    ${trainingProgramProgressMarkup(t)}
    <details class="workflow-config-drawer" data-drawer="credentials" ${state.trainingDrawers?.has('credentials') ? 'open' : ''}>
      <summary><strong>Certificates and outside credentials</strong><b>${(t.certifications || []).length}</b></summary>
      <div class="workflow-config-body">${manage ? '<div class="panel-head"><div></div><button class="secondary" id="training-new-certification">Add outside credential</button></div>' : ''}${certificationTable(t.certifications || [])}</div>
    </details>`);

  const filter = () => {
    const status = document.querySelector('#training-status-filter').value, mine = document.querySelector('#training-mine-filter')?.checked;
    const rows = (t.assignments || []).filter((a) => (status ? a.status === status : !['VERIFIED', 'WAIVED'].includes(a.status)) && (!mine || a.employeeUserId === state.me.user.id));
    document.querySelector('#training-assignment-results').innerHTML = trainingAssignmentTable(rows);
    bindTrainingAssignmentRows();
  };
  filter();
  document.querySelector('#training-status-filter').addEventListener('change', filter);
  document.querySelector('#training-mine-filter')?.addEventListener('change', filter);
  document.querySelector('#training-manual-assignment')?.addEventListener('click', () => openTrainingAssignmentCreateModal());
  document.querySelector('#training-new-certification')?.addEventListener('click', () => openCertificationModal());
  bindTrainingDrawers();
  bindCertificationRows();
}

// They see everybody's records without running training.
const TRAINING_OVERVIEW_ROLES = new Set(['AUDITOR', 'EXECUTIVE']);

function renderMyTraining(t) {
  const mine = (t.assignments || []).filter((a) => a.employeeUserId === state.me.user.id && a.status !== 'WAIVED');
  const todo = mine.filter((a) => ['ASSIGNED', 'IN_PROGRESS'].includes(a.status));
  // A training that has to be done again is listed once, as what is left to do.
  const again = new Set(todo.map((a) => a.courseId));
  const done = mine.filter((a) => !todo.includes(a) && !again.has(a.courseId));
  shell(`
    <div class="simple-page-head"><div><h2>My training</h2></div></div>
    <section class="panel training-work-panel">${trainingAssignmentTable(todo, { mine: true })}</section>
    ${done.length ? `<section class="panel training-work-panel"><div class="panel-head"><h3>Completed</h3></div>${trainingAssignmentTable(done, { mine: true })}</section>` : ''}`);
  bindTrainingAssignmentRows();
}

// Keep sections open when a screen opened from them closes.
function bindTrainingDrawers() {
  document.querySelectorAll('[data-drawer]').forEach((drawer) => drawer.addEventListener('toggle', () => { (state.trainingDrawers ||= new Set())[drawer.open ? 'add' : 'delete'](drawer.dataset.drawer); }));
}

function bindTrainingAssignmentRows() {
  document.querySelectorAll('[data-open-training-assignment]').forEach((row) => row.addEventListener('click', () => openTrainingAssignment(row.dataset.openTrainingAssignment)));
}

function bindCertificationRows() {
  document.querySelectorAll('[data-open-certification]').forEach((row) => row.addEventListener('click', () => openCertificationModal(row.dataset.openCertification)));
}


// The "who must take this" page. It only chooses people; everything else is set on the training.
function openTrainingGroupModal(parent, group = null) {
  state.modal = { type: 'training-requirement', parent, course: parent.detail.course, group };
  render();
}

function trainingChecklist(name, items, selected, empty) {
  const chosen = new Set(selected || []);
  return items.length ? `<div class="training-check-grid">${items.map((item) => `<label class="check-row"><input type="checkbox" name="${name}" value="${escapeHtml(item.id)}" ${chosen.has(item.id) ? 'checked' : ''} /><span>${escapeHtml(item.name)}</span></label>`).join('')}</div>` : `<p class="training-section-summary">${escapeHtml(empty)}</p>`;
}

function trainingRequirementMarkup({ course, group }) {
  const settingsHint = can('training.settings') ? 'Add them in Settings, Lists.' : 'Ask an administrator to add them in Settings.';
  const g = group || {};
  const limits = [g.requiredRoles?.length ? `role ${g.requiredRoles.map(roleLabel).join(' or ')}` : '', g.hazardTags?.length ? `hazard ${g.hazardTags.join(' and ')}` : '', g.equipmentMatch === 'ALL' ? 'people who use all of the equipment, not just some' : ''].filter(Boolean);
  return `<div class="modal-backdrop"><div class="modal corrective-modal">
    <div class="modal-head"><div><h3>Who must take this training</h3><p class="muted">${escapeHtml(course.title)}</p></div><button class="close-btn" type="button" data-close-modal aria-label="Back to training">×</button></div>
    <form id="training-requirement-form" data-guard><div class="modal-body"><div id="modal-error"></div>
      <p class="training-section-summary">If you use more than one section, a person has to match each of them. To require it for all employees, go back and choose Everyone.</p>
      <fieldset class="training-fieldset"><legend>Job types</legend>${trainingChecklist('jobTypeIds', trainingList('JOB_TYPE'), g.jobTypeIds, `No job types yet. ${settingsHint}`)}</fieldset>
      <fieldset class="training-fieldset"><legend>Locations</legend>${trainingChecklist('facilityIds', state.data.facilities || [], g.facilityIds, 'No locations yet. Add them in Settings, Facilities.')}</fieldset>
      <fieldset class="training-fieldset"><legend>Equipment they use</legend>${trainingChecklist('equipmentIds', trainingList('EQUIPMENT'), g.equipmentIds, `No equipment yet. ${settingsHint}`)}</fieldset>
      ${limits.length ? `<div class="alert info">This group was set up earlier and is also limited to ${escapeHtml(limits.join(', and '))}.<label class="check-row"><input type="checkbox" name="clearLimits" /><span>Remove that limit</span></label></div>` : ''}
      <div class="training-preview" id="training-rule-preview" aria-live="polite"></div></div>
      <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Back to training</button><button class="primary" type="submit">${course.active ? 'Save and assign' : 'Save'}</button></div></form>
  </div></div>`;
}


function trainingGroupPayload(fd) {
  return { jobTypeIds: fd.getAll('jobTypeIds'), facilityIds: fd.getAll('facilityIds'), equipmentIds: fd.getAll('equipmentIds'), ...(fd.get('clearLimits') ? { requiredRoles: [], hazardTags: [], equipmentMatch: 'ANY' } : {}) };
}

function bindTrainingRequirementModal() {
  const modal = state.modal;
  const { course, group } = modal;
  const form = document.querySelector('#training-requirement-form');
  const preview = document.querySelector('#training-rule-preview');
  const chosen = () => Boolean(form.querySelector('.training-fieldset input:checked'));
  const refreshPreview = async () => {
    const turn = modal.previewTurn = (modal.previewTurn || 0) + 1;
    const legacy = group ? { requiredRoles: group.requiredRoles, hazardTags: group.hazardTags, equipmentMatch: group.equipmentMatch } : {};
    try {
      const { people, unset, active } = await api('/api/training/requirements/preview', { method: 'POST', body: JSON.stringify({ courseId: course.id, ...legacy, ...trainingGroupPayload(new FormData(form)) }) });
      if (turn !== modal.previewTurn) return; // A newer choice is already being checked.
      const waiting = people.filter((p) => p.willAssign);
      const names = waiting.slice(0, 8).map((p) => p.name).join(', ') + (waiting.length > 8 ? ` and ${waiting.length - 8} more` : '');
      const missing = [unset.jobType ? `${unset.jobType} with no job type set` : '', unset.location ? `${unset.location} with no location set` : ''].filter(Boolean);
      preview.innerHTML = `<strong>${people.length ? `Covers ${people.length} ${people.length === 1 ? 'person' : 'people'}.` : chosen() ? 'Nobody matches right now.' : 'Nobody is chosen yet.'}</strong> ${!chosen() ? '' : !people.length ? 'People are added as their job, location, or equipment changes.' : !active ? 'They are assigned once the training is active.' : waiting.length ? `Assigned when you save: ${escapeHtml(names)}.` : 'They already have this training or are working on it.'}${missing.length ? `<br>Not counted: ${missing.join(' and ')}. Set these under Employees on the People & Training page.` : ''}`;
    } catch (err) { if (turn === modal.previewTurn) preview.textContent = err.message; }
  };
  form.addEventListener('change', refreshPreview);
  refreshPreview();
  bindGuardedForm('training-requirement-form', async (fd) => {
    const result = await api(group ? `/api/training/requirements/${encodeURIComponent(group.id)}` : '/api/training/requirements', { method: group ? 'PATCH' : 'POST', body: JSON.stringify({ courseId: course.id, ...trainingGroupPayload(fd) }) });
    modal.typed = {};
    if (modal.parent.typed?.['training-course-form']) modal.parent.typed['training-course-form'].set('assignMode|AUTO', true).set('assignMode|EVERYONE', false).set('assignMode|MANUAL', false);
    await finishTrainingForm(modal, `Saved.${assignedNote(result) || (course.active ? ' Nobody new needed assigning.' : ' They are assigned once the training is active.')}`);
  });
}

// After a small form saves: back to the screen it was opened from, or close it and say what happened.
async function finishTrainingForm(modal, message) {
  state.data.training = await api('/api/training');
  if (modal.savingToClose) return;
  if (modal.parent?.type === 'training-course') return openTrainingCourseModal(modal.parent.detail.course.id, { typed: modal.parent.typed, staged: modal.parent.staged, scrollTop: modal.parent.scrollTop, notice: message });
  state.modal = null;
  setFlash('success', message);
}

// --- The employee form: one place to add, invite, and edit people ---
// userId null adds someone. start: { invitation } names someone whose invitation was sent without one.
async function openEmployeeModal(userId = null, { notice = '' } = {}) {
  const [training, people, facilities, rules] = await Promise.all([api('/api/training'), api('/api/people'), api('/api/facilities'), can('members.manage') ? api('/api/role-rules').then((x) => x.rules) : []]);
  Object.assign(state.data, { training, people: people.people, toReview: people.toReview, facilities: facilities.facilities, roleRules: rules });
  const profile = userId ? training.profiles.find((p) => p.userId === userId) : { isNew: true, noLogin: true, equipmentIds: [], hazardTags: [] };
  if (!profile) throw new Error('That person is no longer on the list.');
  state.modal = { type: 'training-profile', profile, notice, person: state.data.people.find((p) => p.userId === userId) || null };
  render();
}

// A choice from a list admins keep. Whoever may change the list can add to it right here.
function listField(type, name, label, selected, extra = '', blank = 'Not set') {
  return `<div class="field"><label>${label}<select name="${name}" data-list-field><option value="">${blank}</option>${trainingList(type).map((x) => `<option value="${escapeHtml(x.id)}" ${x.id === selected ? 'selected' : ''}>${escapeHtml(x.name)}</option>`).join('')}${can('training.settings') ? '<option value="NEW">Add a new one…</option>' : ''}</select></label><input name="${name}New" maxlength="80" placeholder="New ${TRAINING_LIST_COPY[type].one}" aria-label="New ${TRAINING_LIST_COPY[type].one}" autocomplete="off" hidden />${extra}</div>`;
}

function bindListFields(form) {
  for (const select of form.querySelectorAll('[data-list-field]')) {
    const other = form.elements[`${select.name}New`];
    const show = () => { other.hidden = select.value !== 'NEW'; other.required = !other.hidden; };
    select.addEventListener('change', () => { show(); if (!other.hidden) other.focus(); });
    show();
  }
}

const listChoice = (fd, name) => (fd.get(name) === 'NEW' ? { id: null, name: fd.get(`${name}New`) } : { id: fd.get(name) || null, name: '' });

// People who share a name also show their employee ID, so the right one can be picked.
function personLabel(p) {
  const twins = (state.data.training?.profiles || []).filter((x) => x.userName === p.userName).length > 1;
  return [p.userName, p.jobTypeName || (p.noLogin ? '' : roleLabel(p.role)), twins ? p.employeeId : ''].filter(Boolean).join(' · ');
}

// What someone may do now: from their login, their open invitation, or the usual starting point.
const currentAccess = (person) => (person?.memberId ? person : person?.invitation) || { role: person?.plannedRole || 'EMPLOYEE', facilityScope: 'ALL', facilityIds: [] };

// Automatic is what the role rules say, and Employee without any. A role chosen here stays until somebody changes it.
const roleField = (person, role) => `<div class="field" data-signs-in><label>Role in the app<select name="role"><option value="AUTO" data-auto-role ${person?.roleBy === 'PERSON' ? '' : 'selected'}>Automatic</option>${roleOptions(person?.roleBy === 'PERSON' ? role : '')}</select></label><small>Automatic follows your role rules.</small></div>`;

// One piece of equipment from the shared list. Adding a new one puts it on that list for everybody.
const personEquipmentRow = (i, selected = '') => `<div class="person-equipment-row" data-equipment-row="${i}">${listField('EQUIPMENT', `equipment${i}`, '<span class="sr-only">Equipment</span>', selected, '', 'Choose equipment')}<button type="button" class="ghost" data-equipment-remove aria-label="Remove this equipment">×</button></div>`;

function trainingProfileMarkup({ profile: p, person, notice, sameName, rows }) {
  const grant = currentAccess(person), member = Boolean(person?.memberId), invited = Boolean(person?.invitation), owner = grant.role === 'OWNER';
  const manageAccess = can('members.manage') && !owner;
  const others = (state.data.training?.profiles || []).filter((x) => x.userId !== p.userId);
  const managerId = p.managerUserId || (p.isNew ? '' : 'NONE');
  const named = !String(p.firstName || '').includes('@'); // Invitations from before names were asked for carry the email.
  const place = grant.facilityScope === 'LIMITED' ? (grant.facilityIds.length === 1 ? grant.facilityIds[0] : 'SEVERAL') : p.primaryFacilityId || 'ALL';
  const text = (name, label, value, extra = '') => `<div class="field"><label>${label}<input name="${name}" value="${escapeHtml(value || '')}" ${extra} /></label></div>`;
  return `<div class="modal-backdrop"><div class="modal corrective-modal employee-modal">
    <div class="modal-head"><div><h3>${p.isNew ? 'Add employee' : escapeHtml(p.userName)}</h3>${p.isNew ? '' : `<p class="muted">${escapeHtml(p.employeeId)}</p>`}</div><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <form id="training-profile-form" data-guard><div class="modal-body">${modalNotice({ notice })}
      <div class="form-grid form-grid-3">
        ${text('firstName', 'First name', named && p.firstName, 'autocapitalize="words" maxlength="80" autocomplete="off" required')}
        ${text('middleName', 'Middle name', p.middleName, 'autocapitalize="words" maxlength="80" autocomplete="off" placeholder="Optional"')}
        ${text('lastName', 'Last name', p.lastName, 'autocapitalize="words" maxlength="80" autocomplete="off" required')}
      </div>
      <label class="check-row same-name" ${sameName ? '' : 'hidden'}><input type="checkbox" name="allowSameName" /><span>This is a different person with the same name</span></label>
      <div class="form-grid">
        <div class="field"><label>Reports to<select name="managerUserId" required><option value="">Choose who they report to</option><option value="NONE" ${managerId === 'NONE' ? 'selected' : ''}>Nobody (top of the company)</option>${others.map((x) => `<option value="${escapeHtml(x.userId)}" ${x.userId === managerId ? 'selected' : ''}>${escapeHtml(personLabel(x))}</option>`).join('')}</select></label><small>Managers can have a manager too.</small></div>
        <div class="field"><label>Location<select name="location"><option value="ALL">All locations</option>${(state.data.facilities || []).map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === place ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}<option value="SEVERAL" ${place === 'SEVERAL' ? 'selected' : ''}>Several locations…</option></select></label><small data-location-hint></small></div>
        <div class="field span-2" data-several>${facilityChecks(grant.facilityIds)}</div>
        ${listField('JOB_TYPE', 'jobTypeId', 'Job type', p.jobTypeId, '<small id="training-job-equipment"></small>')}
        ${listField('DEPARTMENT', 'departmentId', 'Department', p.departmentId)}
        <div class="field"><label>Employee ID<input name="hrEmployeeId" spellcheck="false" maxlength="100" value="${escapeHtml(p.hrEmployeeId || '')}" placeholder="Optional" autocomplete="off" /></label><small>${p.isNew ? 'From your HR system. You can add it later.' : p.hrEmployeeId ? 'From your HR system.' : `From your HR system. Until you add it, ${escapeHtml(p.systemEmployeeId)} is used.`}</small>${p.hrLinks?.length ? `<small>Matched to ${p.hrLinks.map((x) => `${escapeHtml([x.name, x.employeeId || x.email].filter(Boolean).join(', '))} in “${escapeHtml(x.source)}”`).join(' and ')}.${can('integrations.manage') ? ' <button type="button" class="link-button" data-hr-unlink>Wrong person?</button>' : ''}</small>` : ''}</div>
        <div class="field"><label>Start date<input name="startDate" type="date" value="${escapeHtml(p.startDate || '')}" /></label><small>They are active from this date.</small></div>
        ${owner || (member && !can('members.manage')) ? '' : `<div class="field"><label>Last day<input name="lastDay" type="date" value="${escapeHtml(p.lastDay || '')}" /></label><small>They lose access on this date.</small></div>`}
      </div>
      ${member ? `<h4>Sign-in</h4><div class="form-grid"><div class="field"><label>Sign-in email<input ${manageAccess ? 'name="signInEmail" type="email" required' : 'disabled'} value="${escapeHtml(p.email || '')}" autocomplete="off" /></label>${p.workEmail && p.email && p.workEmail.toLowerCase() !== p.email.toLowerCase() ? `<small>Their work email in HR is ${escapeHtml(p.workEmail)}.</small>` : ''}</div>${manageAccess ? roleField(person, grant.role) : ''}</div>` : manageAccess ? `<h4>Sign-in</h4><div class="form-grid">
        <div class="field"><label>Work email<input name="email" type="email" value="${escapeHtml(person?.invitation?.email || p.workEmail || '')}" placeholder="Leave blank if they have none" autocomplete="off" /></label></div>
        <div class="field" data-has-email><label>First sign-in<select name="signIn"><option value="LOGIN">Temporary password</option><option value="INVITE" ${invited ? 'selected' : ''}>Invitation link</option><option value="NONE" ${!invited && !p.isNew ? 'selected' : ''}>No login yet</option></select></label><small data-sign-in-hint></small></div>
        ${roleField(person, grant.role)}</div>` : ''}
      <fieldset class="training-fieldset"><legend>Other equipment they use</legend>
        <p class="training-section-summary">Besides what comes with their job. They are assigned its training.</p>
        <div id="person-equipment">${(rows || p.equipmentIds.map((id, i) => [i, id])).map(([i, id]) => personEquipmentRow(i, id)).join('')}</div>
        ${trainingList('EQUIPMENT').length || can('training.settings') ? '<button type="button" class="secondary" data-equipment-add>Add equipment</button>' : '<p class="training-section-summary">There is no equipment on the list yet. Ask an administrator to add it.</p>'}</fieldset>
      ${!p.isNew && p.noLogin && !invited && can('training.manage') ? '<p class="training-section-summary">Is this employee on the list twice? <button type="button" class="link-button" data-person-join>Join this record into another one</button></p>' : ''}
      <details class="record-controls"><summary>Notes</summary><div class="training-details-body">
        <div class="field"><label>Notes<textarea name="notes" rows="3" maxlength="5000">${escapeHtml(p.notes || '')}</textarea></label></div></div></details>
      </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">${p.isNew ? 'Add employee' : 'Save'}</button></div></form>
  </div></div>`;
}

function bindTrainingProfileModal() {
  const modal = state.modal;
  const { profile, person } = modal;
  const grant = currentAccess(person), member = Boolean(person?.memberId), invitation = person?.invitation;
  const form = document.querySelector('#training-profile-form');
  const field = (name) => form.elements[name];
  const signIn = () => (member ? 'MEMBER' : field('email')?.value.trim() ? field('signIn').value : 'NONE');
  // An auditor limited to one plant stays limited until someone changes their role or location.
  const automaticRole = () => roleFor({ hasReports: (state.data.people || []).some((p) => p.managerUserId && p.managerUserId === profile.userId && p.status !== 'REMOVED'), jobTypeId: field('jobTypeId').value, departmentId: field('departmentId').value, facilityId: field('location').value }, state.data.roleRules || []) || 'EMPLOYEE';
  const chosenRole = () => (field('role')?.value === 'AUTO' ? automaticRole() : field('role')?.value || grant.role);
  const seesAll = () => { const role = chosenRole(); return field('location').value === 'ALL' || (COMPANY_ROLES.has(role) && !(grant.facilityScope === 'LIMITED' && role === grant.role)); };
  const describe = () => {
    const signs = signIn(), place = field('location');
    const equipment = trainingList('EQUIPMENT').filter((x) => usesEquipment(x.users, { departmentId: field('departmentId').value, jobTypeId: field('jobTypeId').value }));
    document.querySelector('#training-job-equipment').textContent = equipment.length ? `Uses ${equipment.map((x) => x.name).join(', ')}.` : '';
    const automatic = form.querySelector('[data-auto-role]');
    if (automatic) automatic.textContent = `Automatic: ${roleLabel(automaticRole())}`;
    form.querySelectorAll('[data-has-email]').forEach((el) => { el.hidden = !field('email').value.trim(); });
    form.querySelectorAll('[data-signs-in]').forEach((el) => { el.hidden = signs === 'NONE'; });
    place.querySelector('[value="SEVERAL"]').hidden = signs === 'NONE';
    form.querySelector('[data-several]').hidden = place.value !== 'SEVERAL';
    form.querySelector('[data-location-hint]').textContent = signs === 'NONE' ? '' : !seesAll() ? `In the app they only see ${place.value === 'SEVERAL' ? 'the locations checked below' : place.selectedOptions[0].textContent}.` : place.value === 'ALL' ? 'In the app they see every location.' : 'Their role sees every location.';
    const hint = form.querySelector('[data-sign-in-hint]');
    if (hint) hint.textContent = { LOGIN: 'You get a password to give them. They choose their own when they first sign in.', INVITE: 'You get a link to send them. They join when they accept it.', NONE: 'They can still take in-person training with a sign-in code.' }[field('signIn').value];
  };
  const equipmentBox = document.querySelector('#person-equipment');
  const equipmentRows = () => [...equipmentBox.querySelectorAll('[data-equipment-row]')].map((row) => Number(row.dataset.equipmentRow));
  // Equipment already chosen, or already part of the job, is not offered again.
  const limitEquipment = () => {
    const fromJob = new Set(trainingList('EQUIPMENT').filter((x) => usesEquipment(x.users, { departmentId: field('departmentId').value, jobTypeId: field('jobTypeId').value })).map((x) => x.id));
    const selects = equipmentRows().map((i) => field(`equipment${i}`)), chosen = selects.map((x) => x.value);
    selects.forEach((select, n) => { for (const option of select.options) option.hidden = option.disabled = Boolean(option.value) && option.value !== 'NEW' && option.value !== select.value && (fromJob.has(option.value) || chosen.some((v, m) => m !== n && v === option.value)); });
  };
  let nextRow = Math.max(-1, ...equipmentRows()) + 1;
  // Remembered, so a popup that is drawn again shows the same rows.
  const rowsChanged = () => { modal.rows = equipmentRows().map((i) => [i, field(`equipment${i}`).value]); modal.typed[form.id] = readGuardedFields(form); limitEquipment(); };
  form.querySelector('[data-equipment-add]')?.addEventListener('click', () => { equipmentBox.insertAdjacentHTML('beforeend', writable(personEquipmentRow(nextRow))); nextRow += 1; bindListFields(form); rowsChanged(); field(`equipment${nextRow - 1}`).focus(); });
  equipmentBox.addEventListener('click', (event) => { if (!('equipmentRemove' in event.target.dataset)) return; event.target.closest('[data-equipment-row]').remove(); rowsChanged(); });
  form.addEventListener('change', limitEquipment);
  limitEquipment();
  form.querySelector('[data-person-join]')?.addEventListener('click', () => openPersonMatch(profile.userId));
  form.querySelector('[data-hr-unlink]')?.addEventListener('click', async () => {
    if (!confirm(`Is ${profile.userName} not the person in the HR list? Their training stays on this record. At the next sync that entry is added as a separate employee. Names and details the sync brought over stay until you correct them.`)) return;
    try { await api(`/api/training/people/${encodeURIComponent(profile.userId)}/unlink`, { method: 'POST', body: '{}' }); await refreshPeople(); await openEmployeeModal(profile.userId, { notice: 'Separated from the HR entry. Check the name, email and job here.' }); }
    catch (err) { showModalError(err.message); }
  });
  bindListFields(form);
  form.addEventListener('input', describe);
  form.addEventListener('change', describe);
  describe();
  bindGuardedForm('training-profile-form', async (fd) => {
    const send = (path, method, body) => api(path, { method, body: JSON.stringify(body) });
    const job = listChoice(fd, 'jobTypeId'), department = listChoice(fd, 'departmentId'), location = fd.get('location'), signs = signIn();
    const equipment = equipmentRows().map((i) => listChoice(fd, `equipment${i}`));
    const facilityIds = location === 'SEVERAL' ? fd.getAll('facilityId') : location === 'ALL' ? [] : [location];
    const access = { role: fd.get('role') || grant.role, facilityScope: seesAll() ? 'ALL' : 'LIMITED', facilityIds };
    const fields = { firstName: fd.get('firstName'), middleName: fd.get('middleName'), lastName: fd.get('lastName'), allowSameName: fd.get('allowSameName') === 'on', managerUserId: fd.get('managerUserId') === 'NONE' ? null : fd.get('managerUserId'),
      primaryFacilityId: location === 'SEVERAL' ? (facilityIds.includes(profile.primaryFacilityId) ? profile.primaryFacilityId : null) : location === 'ALL' ? null : location, jobTypeId: job.id, jobTitle: job.name, departmentId: department.id, department: department.name,
      startDate: fd.get('startDate') || null, ...(fd.has('lastDay') ? { lastDay: fd.get('lastDay') || null } : {}), hrEmployeeId: fd.get('hrEmployeeId'), equipmentIds: equipment.map((x) => x.id).filter(Boolean), equipmentTags: equipment.map((x) => x.name).filter(Boolean), hazardTags: profile.hazardTags, notes: fd.get('notes'), timeZone: browserTimeZone(),
      ...(fd.has('email') ? { email: fd.get('email').trim() } : {}), ...(signs === 'LOGIN' ? { ...access, createLogin: true } : {}) };
    const name = [fields.firstName, fields.middleName, fields.lastName].map((x) => x.trim()).filter(Boolean).join(' ');
    const result = {};
    const save = async () => {
      // Access first: a new location may depend on it.
      if (member && fd.has('role')) await send(`/api/members/${encodeURIComponent(person.memberId)}`, 'PATCH', { ...access, ...(fd.get('signInEmail').trim().toLowerCase() === profile.email.toLowerCase() ? {} : { email: fd.get('signInEmail').trim() }) });
      if (!profile.isNew) Object.assign(result, await send(`/api/training/profiles/${encodeURIComponent(profile.userId)}`, 'PATCH', fields));
      if (signs === 'INVITE' && invitation) Object.assign(result, await send(`/api/invitations/${encodeURIComponent(invitation.id)}`, 'PATCH', { ...access, email: fields.email }));
      else if (signs === 'INVITE') Object.assign(result, await send('/api/invitations', 'POST', { ...fields, ...access, personUserId: profile.userId || null }));
      else if (profile.isNew) Object.assign(result, await send('/api/training/people', 'POST', fields));
    };
    try { await save(); }
    catch (err) {
      if (err.code === 'PERSON_EXISTS') { modal.sameName = true; form.querySelector('.same-name').hidden = false; }
      // An ID from HR always goes to the person it belongs to, once someone confirms it.
      if (err.code !== 'EMPLOYEE_ID_IN_USE' || !confirm(`${err.message} Move it to ${name}? The other person goes back to an automatic ID.`)) throw err;
      fields.moveEmployeeId = true;
      await save();
    }
    modal.typed = {};
    await refreshPeople();
    const more = `${result.assigned ? ` ${result.assigned} required training${result.assigned === 1 ? ' was' : 's were'} assigned.` : ''}${result.ended ? ' Their last day has passed, so they were taken off the list.' : ''}`;
    if (modal.savingToClose) { window.setTimeout(() => setFlash('success', `${name} was saved.${result.inviteUrl ? ' Choose Invitation link next to their name to get the link to send them.' : result.login ? ' Choose New password next to their name to get a password to give them.' : ''}${more}`)); return; }
    if (result.inviteUrl || result.login) { state.modal = { type: 'training-invited', name, email: fields.email, inviteUrl: result.inviteUrl, password: result.login?.temporaryPassword, again: profile.isNew, more }; render(); return; }
    state.modal = null;
    setFlash('success', `${name} was ${profile.isNew ? 'added' : 'saved'}.${more}`);
  });
}

// Whatever page is open shows the change.
async function refreshPeople() {
  const [training, people] = await Promise.all([api('/api/training'), api('/api/people')]);
  Object.assign(state.data, { training, people: people.people, toReview: people.toReview });
}

// What to pass on to someone: an invitation link, or their email and temporary password.
function invitedMarkup({ name, email, inviteUrl, password, again, more }) {
  return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><h3>${inviteUrl ? 'Invitation link' : 'Sign-in'} for ${escapeHtml(name)}</h3><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <div class="modal-body"><div class="invite-box">${inviteUrl ? `<strong>Send this link to ${escapeHtml(email)}</strong><code>${escapeHtml(inviteUrl)}</code>` : `<strong>Give them these details</strong><code>${escapeHtml(signInDetails(email, password))}</code>`}<button type="button" class="primary" data-copy-invite>Copy</button></div>
      <p class="training-section-summary">${inviteUrl ? 'It works for 7 days. You can make a new one from the employee list; the old one then stops working.' : 'The password is shown only now. They choose their own when they first sign in. If it gets lost, choose New password in the employee list.'}${escapeHtml(more || '')}</p></div>
    <div class="modal-foot">${again ? '<button type="button" class="secondary" data-invite-another>Add another employee</button>' : ''}<button type="button" class="secondary" data-close-modal>Done</button></div></div></div>`;
}

const signInDetails = (email, password) => `${location.origin}\nEmail: ${email}\nTemporary password: ${password}`;

function bindInvited() {
  const copy = document.querySelector('[data-copy-invite]'), code = document.querySelector('.invite-box code');
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(code.textContent); copy.textContent = 'Copied'; }
    catch { getSelection().selectAllChildren(code); copy.textContent = 'Selected. Press Ctrl+C or Cmd+C'; }
  });
  document.querySelector('[data-invite-another]')?.addEventListener('click', () => openEmployeeModal());
}

// --- Role rules: which role imported employees get ---
const ruleConditions = (rule) => {
  const names = (type, ids) => ids.map(trainingListName).join(' or '), places = rule.facilityIds.map((id) => (state.data.facilities || []).find((f) => f.id === id)?.name || 'Removed').join(' or ');
  return [rule.hasReports && 'Somebody reports to them', rule.jobTypeIds.length && `Job type ${names('JOB_TYPE', rule.jobTypeIds)}`, rule.departmentIds.length && `Department ${names('DEPARTMENT', rule.departmentIds)}`, rule.facilityIds.length && `Location ${places}`].filter(Boolean).join(', and ');
};
// The same people and the same check as on the server, so the counts say what will happen.
const peopleForRules = () => { const byId = new Map((state.data.people || []).map((p) => [p.userId, p])); return (state.data.training?.profiles || []).filter((p) => !p.needsConfirming).map((p) => { const person = byId.get(p.userId); return { userId: p.userId, name: p.userName, role: person?.role || person?.plannedRole || 'EMPLOYEE', roleBy: person?.roleBy || '', managerUserId: p.managerUserId, jobTypeId: p.jobTypeId, departmentId: p.departmentId, facilityId: p.primaryFacilityId }; }); };
const withReports = (people) => { const leads = new Set(people.map((p) => p.managerUserId).filter(Boolean)); return people.map((p) => ({ ...p, hasReports: leads.has(p.userId) })); };
const nameList = (people) => `${people.slice(0, 6).map((p) => p.name).join(', ')}${people.length > 6 ? ` and ${people.length - 6} more` : ''}`;

async function loadRoleRules() {
  const [{ rules }] = await Promise.all([api('/api/role-rules'), refreshPeople(), api('/api/facilities').then((x) => { state.data.facilities = x.facilities; })]);
  state.data.roleRules = rules;
}

async function saveRoleRules(rules) {
  state.data.roleRules = (await api('/api/role-rules', { method: 'PUT', body: JSON.stringify({ rules }) })).rules;
}

function renderRoleRules() {
  const rules = state.data.roleRules;
  if (!rules) return shell('<div class="loading"><div class="spinner"></div></div>');
  const people = withReports(peopleForRules()), first = new Map(rules.map((r) => [r.id, []]));
  for (const p of people) { const rule = rules.find((r) => ruleFits(r, p)); if (rule && p.role !== 'OWNER') first.get(rule.id).push(p); }
  shell(`<div class="simple-page-head"><div><h2>Role rules</h2><p>Give imported employees their role in the app. A role that somebody chose by hand is never changed.</p></div><div class="page-actions">${rules.length ? '<button class="secondary" type="button" id="rules-apply">Use for current employees</button>' : ''}<button class="primary" type="button" id="rule-add">Add a rule</button></div></div>
    <section class="panel">${rules.length ? `<p class="training-section-summary">The first rule that fits, from the top, decides. If none fits, they are an Employee. The rules are used at every import and sync, and when you add or change an employee.</p>
      <ol class="training-rule-list rule-list">${rules.map((r, i) => `<li data-rule="${escapeHtml(r.id)}"><div class="training-move"><button type="button" class="ghost" data-rule-move="-1" ${i ? '' : 'disabled'} aria-label="Move up">↑</button><button type="button" class="ghost" data-rule-move="1" ${i < rules.length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button></div>
        <div class="rule-text"><strong>${escapeHtml(roleLabel(r.role))}</strong><span>${escapeHtml(ruleConditions(r))}</span><small>${first.get(r.id).length ? `Fits ${first.get(r.id).length} now: ${escapeHtml(nameList(first.get(r.id)))}` : people.some((p) => p.role !== 'OWNER' && ruleFits(r, p)) ? 'Everybody it fits gets their role from a rule above' : 'Fits nobody right now'}</small></div>
        <div class="training-button-row"><button type="button" class="secondary" data-rule-edit>Edit</button><button type="button" class="ghost" data-rule-remove>Remove</button></div></li>`).join('')}</ol>`
    : '<div class="empty compact"><strong>No rules yet.</strong><span>For example: whoever has people reporting to them is a Supervisor, and everybody in the Safety department is a Facility Safety Manager. Without rules, new employees are Employees.</span></div>'}</section>`);
  document.querySelector('#rule-add').addEventListener('click', () => openRoleRule(null));
  const work = async (button, task) => { button.disabled = true; try { await task(); render(); } catch (err) { setFlash('error', err.message); } };
  document.querySelector('#rules-apply')?.addEventListener('click', (event) => work(event.currentTarget, async () => { state.modal = { type: 'training-rules-apply', plan: await api('/api/role-rules/apply', { method: 'POST', body: JSON.stringify({ dryRun: true }) }) }; }));
  document.querySelectorAll('[data-rule]').forEach((row) => {
    const i = rules.findIndex((r) => r.id === row.dataset.rule);
    row.querySelector('[data-rule-edit]').addEventListener('click', () => openRoleRule(rules[i]));
    row.querySelector('[data-rule-remove]').addEventListener('click', (event) => { if (confirm(`Remove this rule? People keep the role they have until the next import.`)) work(event.currentTarget, () => saveRoleRules(rules.filter((r) => r !== rules[i]))); });
    row.querySelectorAll('[data-rule-move]').forEach((b) => b.addEventListener('click', () => work(b, () => { const next = [...rules], [rule] = next.splice(i, 1); next.splice(i + Number(b.dataset.ruleMove), 0, rule); return saveRoleRules(next); })));
  });
}

function openRoleRule(rule) {
  state.modal = { type: 'training-role-rule', rule };
  render();
}

function roleRuleMarkup({ rule }) {
  const r = rule || { role: 'SUPERVISOR', hasReports: false, jobTypeIds: [], departmentIds: [], facilityIds: [] };
  const some = (legend, name, items, chosen) => `<fieldset class="training-fieldset"><legend>${legend}</legend>${trainingChecklist(name, items, chosen, 'Nothing on this list yet.')}</fieldset>`;
  return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><h3>${rule ? 'Edit rule' : 'Add a rule'}</h3><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <form id="role-rule-form" data-guard><div class="modal-body"><div id="modal-error"></div>
      <div class="form-grid"><div class="field"><label>Role they get<select name="role">${roleOptions(r.role)}</select></label></div></div>
      <p class="training-section-summary">Who gets it? Everything you choose has to be true. Leave a list empty if it does not matter. One of the checked entries in a list is enough.</p>
      <label class="check-row rule-reports"><input type="checkbox" name="hasReports" ${r.hasReports ? 'checked' : ''} /><span>Somebody reports to them</span></label>
      ${some('Job type', 'jobTypeIds', trainingList('JOB_TYPE'), r.jobTypeIds)}${some('Department', 'departmentIds', trainingList('DEPARTMENT'), r.departmentIds)}${some('Location', 'facilityIds', state.data.facilities || [], r.facilityIds)}
      <p class="training-section-summary" id="rule-people" aria-live="polite"></p>
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Save</button></div></form></div></div>`;
}

function bindRoleRule() {
  const modal = state.modal, form = document.querySelector('#role-rule-form'), people = withReports(peopleForRules()).filter((p) => p.role !== 'OWNER');
  const read = () => { const fd = new FormData(form); return { role: fd.get('role'), hasReports: fd.get('hasReports') === 'on', jobTypeIds: fd.getAll('jobTypeIds'), departmentIds: fd.getAll('departmentIds'), facilityIds: fd.getAll('facilityIds') }; };
  const count = () => { const rule = read(), fits = people.filter((p) => ruleFits(rule, p)); document.querySelector('#rule-people').textContent = !ruleConditions(rule) ? 'Choose at least one thing.' : fits.length ? `Fits ${fits.length} of your employees now: ${nameList(fits)}.` : 'Fits none of your employees right now.'; };
  form.addEventListener('change', count);
  count();
  bindGuardedForm('role-rule-form', async () => {
    const rule = read(), rules = state.data.roleRules;
    if (!ruleConditions(rule)) throw new Error('Choose at least one thing that has to be true.');
    await saveRoleRules(modal.rule ? rules.map((r) => (r === modal.rule ? rule : r)) : [...rules, rule]);
    modal.typed = {};
    if (modal.savingToClose) return;
    state.modal = null;
    setFlash('success', 'Rule saved. It is used from the next import on. Choose “Use for current employees” to use it now.');
  });
}

// What the rules change for the people who are here already, before it happens.
function rulesApplyMarkup({ plan: { changes, byHand }, byHandToo }) {
  const list = (rows) => `<ul class="training-rule-list rule-changes">${rows.slice(0, 200).map((c) => `<li><strong>${escapeHtml(c.name)}</strong><span>${escapeHtml(roleLabel(c.from))} → <strong>${escapeHtml(roleLabel(c.to))}</strong></span></li>`).join('')}</ul>${rows.length > 200 ? `<p class="muted">and ${rows.length - 200} more</p>` : ''}`;
  return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><h3>Use the rules for current employees</h3><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <div class="modal-body"><div id="modal-error"></div>${changes.length ? `<p><strong>${changes.length} ${changes.length === 1 ? 'person gets' : 'people get'} another role.</strong></p>${list(changes)}` : '<p>Everybody whose role is automatic has the right one already.</p>'}
      ${byHand.length ? `<label class="check-row"><input type="checkbox" data-by-hand ${byHandToo ? 'checked' : ''} /><span>Also change ${byHand.length} ${byHand.length === 1 ? 'person' : 'people'} whose role was chosen by hand</span></label>${byHandToo ? list(byHand) : ''}` : ''}
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button type="button" class="primary" data-rules-go ${changes.length || byHandToo ? '' : 'disabled'}>Change roles</button></div></div></div>`;
}

function bindRulesApply() {
  const modal = state.modal;
  document.querySelector('[data-by-hand]')?.addEventListener('change', (event) => { modal.byHandToo = event.target.checked; render(); });
  document.querySelector('[data-rules-go]').addEventListener('click', async (event) => {
    event.currentTarget.disabled = modal.busy = true;
    try {
      const { changes } = await api('/api/role-rules/apply', { method: 'POST', body: JSON.stringify({ byHand: Boolean(modal.byHandToo) }) });
      await loadRoleRules();
      state.modal = null;
      setFlash('success', `${changes.length} ${changes.length === 1 ? 'role was' : 'roles were'} changed.`);
    } catch (err) { modal.busy = false; showModalError(err.message); document.querySelector('[data-rules-go]').disabled = false; }
  });
}

// --- Employee sync: HR platforms and shared spreadsheets ---
const linkHost = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
const syncSource = (id) => state.data.employeeSync.sources.find((s) => s.id === id);
const syncCounts = (s, planned = false) => [[s.added, 'added', 'new'], [s.changed, 'changed', 'to change'], [s.leaving, 'left', 'leaving'], [s.waiting, 'to review', 'to review'], [s.unchanged, 'already up to date', 'already up to date']].filter(([n]) => n).map(([n, done, plan]) => `${n} ${planned ? plan : done}`).join(', ') || 'Nothing to change';

function renderEmployeeSync() {
  const sync = state.data.employeeSync;
  if (!sync) return shell('<div class="loading"><div class="spinner"></div></div>');
  const problems = (list) => (list?.length ? `<details class="record-controls"><summary>${list.length} ${list.length === 1 ? 'note' : 'notes'}</summary><ul class="sync-notes">${list.map((text) => `<li>${escapeHtml(text)}</li>`).join('')}</ul></details>` : '');
  shell(`
    <div class="simple-page-head"><div><h2>Employee sync</h2><p>Keeps the employee list up to date from your HR system or a shared spreadsheet.</p></div><div class="page-actions"><button class="secondary" type="button" data-page="import-history">Import history</button><button class="primary" type="button" id="sync-add">Add a source</button></div></div>
    ${sync.connections.length ? sync.connections.map((c) => `<section class="panel sync-source" data-sync="${escapeHtml(c.id)}"><div class="panel-head"><div><h3>${escapeHtml(c.name)}</h3><p class="muted">${escapeHtml(syncSource(c.source)?.label || c.source)}${c.config.url ? ` · ${escapeHtml(linkHost(c.config.url))}` : ''} · ${c.paused ? 'Paused' : c.lastSyncedAt ? `Synced ${escapeHtml(formatDate(c.lastSyncedAt, true))}` : 'Not synced yet'}</p></div>
        <div class="page-actions"><button type="button" class="primary" data-sync-run>Sync now</button><button type="button" class="secondary" data-sync-look>Preview changes</button><button type="button" class="secondary" data-sync-edit>Edit</button><button type="button" class="ghost" data-sync-history>History</button><button type="button" class="ghost" data-sync-pause>${c.paused ? 'Resume' : 'Pause'}</button><button type="button" class="ghost danger-text" data-sync-remove>Remove</button></div></div>
      ${c.lastError ? `<div class="alert error">${escapeHtml(c.lastError)}</div>` : ''}${c.toReview ? `<div class="alert warning"><strong>${c.toReview} ${c.toReview === 1 ? 'entry needs' : 'entries need'} a person to look at ${c.toReview === 1 ? 'it' : 'them'}.</strong> Nothing about them changes until then. <button type="button" class="link-button" data-page="employee-review">Review now</button></div>` : ''}${c.summary ? `<p>${escapeHtml(syncCounts({ ...c.summary, waiting: c.toReview }))}${c.summary.missing ? `. ${c.summary.missing} no longer on it` : ''}</p>${problems(c.summary.problems)}` : ''}</section>`).join('') : '<section class="panel"><div class="empty compact"><strong>No source yet.</strong><span>Connect BambooHR, Workday, Microsoft Entra ID and others, or a spreadsheet in SharePoint, OneDrive, Google Drive or Dropbox.</span></div></section>'}`);
  document.querySelector('#sync-add').addEventListener('click', () => openSyncSource());
  document.querySelectorAll('[data-sync]').forEach((panel) => {
    const connection = sync.connections.find((c) => c.id === panel.dataset.sync), url = `/api/employee-sync/${encodeURIComponent(connection.id)}`;
    const on = (name, work) => panel.querySelector(`[data-sync-${name}]`).addEventListener('click', async (event) => {
      const button = event.currentTarget, label = button.textContent;
      button.disabled = true;
      try { await work(button); } catch (err) { await loadEmployeeSync(); setFlash('error', err.message); }
      button.disabled = false;
      button.textContent = label;
    });
    on('run', async (button) => { button.textContent = 'Syncing…'; const { summary } = await api(`${url}/run`, { method: 'POST', body: '{}' }); await loadEmployeeSync(); setFlash('success', `${syncCounts(summary)}.`, seeRun(summary.runId)); });
    on('look', () => { state.modal = { type: 'training-sync-preview', connection }; render(); });
    on('history', () => { state.data.history = { from: connection }; return loadPage('import-history'); });
    on('edit', () => openSyncSource(connection));
    on('pause', async () => { await api(url, { method: 'PATCH', body: JSON.stringify({ paused: !connection.paused }) }); await loadEmployeeSync(); render(); });
    on('remove', async () => { if (!confirm(`Remove “${connection.name}”? Your employees stay on the list; they are no longer updated from it.`)) return; await api(url, { method: 'DELETE' }); await loadEmployeeSync(); setFlash('success', 'Source removed.'); });
  });
}

async function loadEmployeeSync() { state.data.employeeSync = await api('/api/employee-sync'); }

function openSyncSource(connection = null) {
  state.modal = { type: 'training-sync', connection, source: connection?.source || state.data.employeeSync.sources[0].id };
  render();
}

function syncSourceMarkup({ connection, source }) {
  const { sources } = state.data.employeeSync, definition = syncSource(source), config = connection?.config || {}, hasSecret = Boolean(connection?.hasSecret) && source === connection.source;
  const groups = [...new Set(sources.map((s) => s.group))];
  const field = (f) => {
    const attributes = `name="${f.name}" ${f.required && !(f.secret && hasSecret) ? 'required' : ''} placeholder="${escapeHtml(f.secret && hasSecret ? 'Saved. Leave blank to keep it.' : f.placeholder || '')}" autocomplete="off"`;
    const input = f.options ? `<select name="${f.name}">${f.options.map(([v, l]) => `<option value="${v}" ${v === config[f.name] ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select>` : f.multiline ? `<textarea ${attributes} rows="4" spellcheck="false"></textarea>` : `<input ${attributes} spellcheck="false" ${f.secret ? 'type="password"' : `value="${escapeHtml(config[f.name] || '')}"`} />`;
    return `<div class="field ${f.name === 'url' || f.multiline ? 'span-2' : ''}" ${f.when ? `data-when="${escapeHtml(JSON.stringify(f.when))}"` : ''}><label>${escapeHtml(f.label)}${input}</label></div>`;
  };
  const choice = (name, label, options, selected) => `<div class="field"><label>${label}<select name="${name}">${options.map(([v, l]) => `<option value="${v}" ${String(v) === String(selected) ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>`;
  return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><h3>${connection ? escapeHtml(connection.name) : 'Add a source'}</h3><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <form id="sync-source-form" data-guard><div class="modal-body"><div id="modal-error"></div>
      <div class="form-grid">
        ${`<div class="field span-2"><label>Where is your employee list?<select name="source">${groups.map((g) => `<optgroup label="${escapeHtml(g)}">${sources.filter((x) => x.group === g).map((x) => `<option value="${x.id}" ${x.id === source ? 'selected' : ''}>${escapeHtml(x.label)}</option>`).join('')}</optgroup>`).join('')}</select></label>${connection ? '<small>Moved the list? Choose its new place or change the link. Everybody stays matched.</small>' : ''}</div>`}
        <p class="span-2 sync-help">${escapeHtml(definition.help)}</p>
        ${definition.fields.map(field).join('')}
        ${definition.fields.some((f) => f.name === 'url') ? '<p class="span-2 sync-help">Starting a new spreadsheet? <button type="button" class="link-button" data-sync-template>Download a template</button> with the columns this app reads.</p>' : ''}
        <div class="field"><label>Name<input name="name" maxlength="120" value="${escapeHtml(connection?.name || '')}" placeholder="${escapeHtml(definition.label)}" autocomplete="off" /></label></div>
        ${choice('everyHours', 'Sync', [[1, 'Every hour'], [6, 'Every 6 hours'], [24, 'Every day'], [168, 'Every week']], config.everyHours || 24)}
        ${choice('whenMissing', 'When someone is no longer on the list', [['KEEP', 'Keep them here'], ['REMOVE', 'End their access that day']], config.whenMissing || 'KEEP')}
      </div>
      <div id="sync-result" aria-live="polite"></div>
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button type="button" class="secondary" data-sync-check>Check</button><button class="primary" type="submit" disabled>Save and sync</button></div></form></div></div>`;
}

const syncLead = (s) => `<div class="alert info"><strong>${s.total} ${s.total === 1 ? 'person' : 'people'} found.</strong> ${escapeHtml(syncCounts(s, true))}${s.missing ? `. ${s.missing} synced before and no longer listed` : ''}. Nothing is saved yet.</div>`;

function syncColumnsMarkup({ headings, columns, summary, message }) {
  return `${message ? `<div class="alert warning">${escapeHtml(message)}</div>` : ''}
    ${headings ? `<details class="record-controls" ${summary ? '' : 'open'}><summary>Columns</summary><div class="form-grid form-grid-3 sync-columns">${state.data.employeeSync.columns.map(({ field, label }) => `<div class="field"><label>${escapeHtml(label)}<select data-column="${field}"><option value="">Not in the list</option>${headings.map((h) => `<option value="${escapeHtml(h)}" ${h === columns[field] ? 'selected' : ''}>${escapeHtml(h)}</option>`).join('')}</select></label></div>`).join('')}</div></details>` : ''}`;
}

const previewSync = (modal, body) => api('/api/employee-sync/preview', { method: 'POST', body: JSON.stringify({ ...body, decisions: decisionsToSend(modal) }) });

function bindSyncSource() {
  const modal = state.modal;
  const { connection } = modal;
  const form = document.querySelector('#sync-source-form'), result = document.querySelector('#sync-result'), save = form.querySelector('[type="submit"]'), check = form.querySelector('[data-sync-check]');
  const definition = syncSource(modal.source);
  const showFields = () => form.querySelectorAll('[data-when]').forEach((el) => { el.hidden = Object.entries(JSON.parse(el.dataset.when)).some(([name, values]) => !values.includes(form.elements[name].value)); });
  const read = () => {
    const config = { everyHours: Number(form.elements.everyHours.value), whenMissing: form.elements.whenMissing.value };
    for (const f of definition.fields) if (!f.secret) config[f.name] = form.elements[f.name].value;
    if (modal.columns) config.columns = modal.columns;
    return { connectionId: connection?.id, source: modal.source, name: form.elements.name.value, config, secret: form.elements.secret?.value || '', timeZone: browserTimeZone() };
  };
  const look = async () => {
    if (!form.reportValidity()) return;
    check.disabled = save.disabled = true;
    modal.decisions = new Map();
    result.innerHTML = '<div class="viewer-loading" role="status"><div class="spinner"></div><span>Reading the list…</span></div>';
    document.querySelector('#modal-error').innerHTML = '';
    try {
      [modal.preview] = await Promise.all([previewSync(modal, read()), loadPeopleForReview()]);
      show();
      result.scrollIntoView({ block: 'nearest' });
    } catch (err) { modal.preview = null; result.innerHTML = ''; showModalError(err.message); }
    check.disabled = false;
  };
  const show = () => {
    if (!modal.preview) return;
    result.innerHTML = `${outcomeMarkup()}${syncColumnsMarkup(modal.preview)}`;
    save.disabled = !modal.preview.summary;
    bindOutcome(modal, { key: 'preview', lead: syncLead, read: () => previewSync(modal, read()) });
    result.querySelectorAll('[data-column]').forEach((select) => select.addEventListener('change', () => {
      modal.columns = Object.fromEntries([...result.querySelectorAll('[data-column]')].map((el) => [el.dataset.column, el.value]));
      look();
    }));
  };
  form.elements.source.addEventListener('change', () => {
    // The link and the settings below carry over; only what belongs to the old place goes.
    const typed = readGuardedFields(form);
    for (const key of ['source', 'secret']) typed.delete(key);
    Object.assign(modal, { source: form.elements.source.value, preview: null, columns: null, decisions: new Map(), typed: { [form.id]: typed } });
    render();
  });
  // Anything that changes what is read has to be checked again before it is saved.
  form.addEventListener('input', (event) => { if (!event.target.name || result.contains(event.target) || ['name', 'source', 'everyHours', 'whenMissing'].includes(event.target.name)) return; Object.assign(modal, { preview: null, columns: null, decisions: new Map() }); result.innerHTML = ''; save.disabled = true; showFields(); });
  check.addEventListener('click', look);
  form.querySelector('[data-sync-template]')?.addEventListener('click', () => saveTextFile('employee-list.csv', `${state.data.employeeSync.columns.filter(({ field }) => field !== 'fullName').map(({ label }) => label.replace(/ \(.*/, '')).join(',')}\r\n`));
  showFields();
  show();
  bindGuardedForm('sync-source-form', async () => {
    if (!modal.preview?.summary) throw new Error('Choose Check first, to see what will change.');
    const body = read();
    const { connectionId } = await api(connection ? `/api/employee-sync/${encodeURIComponent(connection.id)}` : '/api/employee-sync', { method: connection ? 'PATCH' : 'POST', body: JSON.stringify(body) });
    modal.typed = {};
    let outcome = ['success', ''];
    try { const { summary } = await api(`/api/employee-sync/${encodeURIComponent(connectionId)}/run`, { method: 'POST', body: JSON.stringify({ decisions: decisionsToSend(modal) }) }); modal.decisions = null; outcome = ['success', `Saved. ${syncCounts(summary)}.`, seeRun(summary.runId)]; }
    catch (err) { outcome = ['error', `Saved, but the first sync did not finish. ${err.message}`]; }
    modal.decisions = null;
    await loadEmployeeSync();
    state.modal = null;
    setFlash(...outcome);
  });
  modal.saveAll = () => modal.savers['sync-source-form']();
}

// Looking at what a sync would do, and settling what needs somebody, before it runs.
function syncPreviewMarkup({ connection, preview }) {
  return `<div class="modal-backdrop"><div class="modal corrective-modal import-modal"><div class="modal-head"><h3>What syncing “${escapeHtml(connection.name)}” changes</h3><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <div class="modal-body"><div id="modal-error"></div>${preview ? outcomeMarkup() : '<div class="viewer-loading" role="status" data-sync-reading><div class="spinner"></div><span>Reading the list…</span></div>'}</div>
    <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="button" data-sync-go ${preview?.summary ? '' : 'disabled'}>Sync now</button></div></div></div>`;
}

function bindSyncPreview() {
  const modal = state.modal, { connection } = modal, read = () => previewSync(modal, { connectionId: connection.id });
  if (!modal.preview) {
    Promise.all([read(), loadPeopleForReview()]).then(([preview]) => { modal.preview = preview; if (state.modal === modal) { render(); if (preview.message) showModalError(preview.message); } })
      .catch((err) => { if (state.modal !== modal) return; document.querySelector('[data-sync-reading]').remove(); showModalError(err.message); });
    return;
  }
  bindOutcome(modal, { key: 'preview', lead: syncLead, read });
  const go = document.querySelector('[data-sync-go]');
  const run = async () => {
    Object.assign(go, { disabled: true, textContent: 'Syncing…' });
    modal.busy = true;
    try {
      const { summary } = await api(`/api/employee-sync/${encodeURIComponent(connection.id)}/run`, { method: 'POST', body: JSON.stringify({ decisions: decisionsToSend(modal) }) });
      await loadEmployeeSync();
      if (state.modal === modal) state.modal = null;
      setFlash('success', `${syncCounts(summary)}.`, seeRun(summary.runId));
      return true;
    } catch (err) { Object.assign(go, { disabled: false, textContent: 'Sync now' }); showModalError(err.message); return false; }
    finally { modal.busy = false; }
  };
  go.addEventListener('click', run);
  Object.assign(modal, { saveAll: run, saveLabel: 'Sync and close' });
}

// --- Importing a file: employees, equipment, departments, or job types ---
const IMPORT_COPY = {
  employees: { title: 'Import employees', many: 'employees', template: ['Employee ID', 'First name', 'Middle name', 'Last name', 'Work email', 'Job type', 'Department', 'Location', 'Reports to', 'Start date', 'Last day'] },
  departments: { title: 'Import departments', many: 'departments', template: ['Department'] },
  'job-types': { title: 'Import job types', many: 'job types', template: ['Job type'] },
  equipment: { title: 'Import equipment', many: 'equipment', template: ['Equipment', 'Department', 'Job type', 'Training'] }
};
const IMPORT_OF_LIST = { DEPARTMENT: 'departments', JOB_TYPE: 'job-types', EQUIPMENT: 'equipment' };

function openImport(kind) {
  state.modal = { type: 'training-import', kind, file: null, header: true, sheet: '', columns: null, result: null, error: '' };
  render();
}

function importCounts(s) {
  return [[s.added, 'new'], [s.changed, 'to change'], [s.leaving, 'leaving'], [s.waiting, 'to review by hand'], [s.unchanged, 'already up to date'], [s.repeated, 'repeated in the file'], [s.ignored, 'left out earlier']].filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(', ') || 'Nothing to import';
}

const worthImporting = ({ result, decisions }) => { const s = result?.summary; return Boolean(s && (s.added || s.changed || s.leaving || s.waiting || decisions?.size)); };

function importMarkup({ kind, file, header, sheet, result: r, error, busy, decisions }) {
  const copy = IMPORT_COPY[kind], s = r?.summary;
  const choice = (f) => `<tr><th scope="row"><label for="import-${f.field}">${escapeHtml(f.label)}</label></th><td><select id="import-${f.field}" data-import-field="${f.field}"><option value="">Not in this file</option>${r.headings.map((h) => `<option value="${escapeHtml(h.heading)}" ${h.heading === f.heading ? 'selected' : ''}>${escapeHtml(h.heading)}</option>`).join('')}</select>${f.remembered ? '<small>Same as last time</small>' : ''}</td><td>${escapeHtml((r.headings.find((h) => h.heading === f.heading)?.samples || []).join(', '))}</td></tr>`;
  return `<div class="modal-backdrop"><div class="modal corrective-modal import-modal"><div class="modal-head"><h3>${copy.title}</h3><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <div class="modal-body"><div id="modal-error">${error ? `<div class="alert error" role="alert">${escapeHtml(error)}</div>` : ''}</div>
      <label class="training-drop"><input type="file" id="import-file" accept=".csv,.tsv,.txt,.xlsx,text/csv" /><span><strong>${file ? escapeHtml(file.name) : 'Choose a file'}</strong>${file ? '. Choose another file, or drop it here' : ' or drop it here'}<small>CSV or Excel, up to 15 MB. The columns can have any names, in any order.</small></span></label>
      ${file ? '' : `<p class="sync-help import-start">Starting from nothing? <button type="button" class="link-button" data-import-template>Download a template</button>.</p>`}
      ${r ? `<div class="import-options"><label class="check-row"><input type="checkbox" data-import-header ${header ? 'checked' : ''} /><span>The first row has the column names</span></label>${r.sheets.length > 1 ? `<div class="field"><label>Sheet<select data-import-sheet>${r.sheets.map((name, i) => `<option value="${escapeHtml(name)}" ${(sheet ? name === sheet : !i) ? 'selected' : ''}>${escapeHtml(name)}</option>`).join('')}</select></label></div>` : ''}</div>
      <h4>Match the columns</h4><p class="training-section-summary">What you choose is remembered for the next file.</p>
      <div class="table-wrap"><table class="import-columns"><thead><tr><th>Here</th><th>Column in your file</th><th>Example</th></tr></thead><tbody>${r.fields.map(choice).join('')}</tbody></table></div>
      ${r.missing ? `<div class="alert warning">${escapeHtml(r.missing)}</div>` : ''}
      ${s ? outcomeMarkup() : ''}` : ''}
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="button" data-import-run ${worthImporting({ result: r, decisions }) && !busy ? '' : 'disabled'}>${busy ? 'Working…' : `Import ${copy.many}`}</button></div></div></div>`;
}

function bindImport() {
  const modal = state.modal, { kind } = modal;
  const send = async (path) => {
    const form = new FormData();
    form.set('file', modal.file);
    form.set('options', JSON.stringify({ header: modal.header, sheet: modal.sheet, ...(modal.columns ? { columns: modal.columns } : {}), decisions: decisionsToSend(modal) }));
    return api(`/api/imports/${kind}${path}`, { method: 'POST', body: form });
  };
  // Read again after every choice, so what is shown is always what would be imported.
  const look = async () => {
    const turn = modal.turn = (modal.turn || 0) + 1;
    Object.assign(modal, { busy: true, error: '', decisions: new Map() });
    document.querySelector('[data-import-run]').disabled = true;
    let outcome; // After an error the choices stay, to choose differently.
    try { [outcome] = await Promise.all([send('/preview').then((result) => ({ result })), kind === 'employees' ? loadPeopleForReview() : null]); } catch (err) { outcome = { result: modal.result && { ...modal.result, summary: null, missing: '' }, error: err.message }; }
    if (state.modal !== modal || turn !== modal.turn) return;
    Object.assign(modal, { busy: false }, outcome);
    if (modal.result) modal.sheet = modal.result.sheet;
    const focus = document.activeElement?.id;
    render();
    if (focus) document.getElementById(focus)?.focus();
  };
  const choose = (file) => { if (!file) return; Object.assign(modal, { file, header: true, sheet: '', columns: null, result: null }); look(); };
  const input = document.querySelector('#import-file'), drop = input.closest('.training-drop');
  input.addEventListener('change', () => choose(input.files[0]));
  drop.addEventListener('dragover', (event) => { event.preventDefault(); drop.classList.add('dropping'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('dropping'));
  drop.addEventListener('drop', (event) => { event.preventDefault(); drop.classList.remove('dropping'); choose(event.dataTransfer.files[0]); });
  document.querySelector('[data-import-template]')?.addEventListener('click', () => saveTextFile(`${kind}.csv`, `${IMPORT_COPY[kind].template.join(',')}\r\n`));
  document.querySelector('[data-import-header]')?.addEventListener('change', (event) => { Object.assign(modal, { header: event.target.checked, columns: null }); look(); });
  document.querySelector('[data-import-sheet]')?.addEventListener('change', (event) => { Object.assign(modal, { sheet: event.target.value, columns: null }); look(); });
  document.querySelectorAll('[data-import-field]').forEach((select) => select.addEventListener('change', () => {
    // A column can be one thing only, so choosing it here takes it away from where it was.
    document.querySelectorAll('[data-import-field]').forEach((other) => { if (other !== select && select.value && other.value === select.value) other.value = ''; });
    modal.columns = Object.fromEntries([...document.querySelectorAll('[data-import-field]')].map((el) => [el.dataset.importField, el.value]));
    look();
  }));
  const go = document.querySelector('[data-import-run]');
  if (modal.result?.summary) bindOutcome(modal, { key: 'result', lead: () => `<div class="alert info" id="import-summary"><strong>${modal.result.rows} ${modal.result.rows === 1 ? 'row' : 'rows'} read.</strong> ${escapeHtml(importCounts(modal.result.summary))}. Nothing is saved yet.</div>`, read: () => send('/preview'), changed: () => { go.disabled = modal.busy || !worthImporting(modal); } });
  const run = async () => {
    Object.assign(go, { disabled: true, textContent: 'Importing…' });
    modal.busy = true;
    try {
      const { summary: s, runId } = await send('');
      const done = [[s.added, 'added'], [s.changed, 'changed'], [s.leaving, 'left'], [s.unchanged, 'already up to date']].filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(', ');
      modal.decisions = null;
      if (state.modal === modal) state.modal = null;
      await (kind === 'employees' ? refreshPeople() : loadTrainingLists());
      setFlash('success', `Import finished. ${done || 'Nothing was added'}.${assignedNote(s)}${s.waiting ? ` ${s.waiting} to review.` : ''}`, seeRun(runId));
      return true;
    } catch (err) { Object.assign(modal, { busy: false, error: err.message }); if (state.modal === modal) render(); return false; }
  };
  go.addEventListener('click', run);
  Object.assign(modal, { saveAll: run, saveLabel: 'Import and close' });
}

// --- Employees to review: entries from HR, an uploaded file, or a sign-in code that need a person ---
const MATCH_REASONS = {
  SAME_ID: 'Same employee ID, but the name and email are different', EMAIL_OTHER_ID: 'Same email, but a different employee ID', EMAIL_OTHER_NAME: 'Same email, but a different name', NAME_OTHER_ID: 'Same name, but a different employee ID',
  OTHER_START: 'Same name and email, but a different start date', NAME_ONLY: 'Same name, but no employee ID or email that agrees', LEFT: 'Left the company earlier', SIGNED_IN: 'Signed in with a sign-in code under this name', SAME_START: 'Same first name and start date, but the rest is different', SEVERAL: 'More than one person fits',
  HAS_ID: 'Has this employee ID', HAS_EMAIL: 'Has this email', PART_OF_NAME: 'Part of the name is the same', NOW_CERTAIN: 'ID, name or email agree now'
};
const REVIEW_PAGE = 25;

async function loadEmployeeReviews() {
  const [reviews] = await Promise.all([can('integrations.manage') ? api('/api/employee-reviews') : { items: [], ignored: [], fields: [] }, refreshPeople(), state.data.facilities ? null : api('/api/facilities').then((x) => { state.data.facilities = x.facilities; })]);
  state.data.employeeReviews = reviews;
}

const reviewName = (entry) => [entry.firstName, entry.middleName, entry.lastName].filter(Boolean).join(' ') || entry.fullName || entry.email || entry.employeeId || 'No name';
// The usual first import: people were added here by hand, without IDs or emails. Looked over once, not clicked one by one.
const isEasyMatch = (item) => !item.problem && item.candidates.length === 1 && ['NAME_ONLY', 'NOW_CERTAIN'].includes(item.candidates[0].reason);

function reviewCandidateMarkup(item, c) {
  const facts = [c.employeeId && `ID ${c.employeeId}`, c.email, c.jobType, c.department, c.location, c.startDate && `started ${formatDate(c.startDate)}`].filter(Boolean).join(' · ') || 'No other details';
  return `<label><input type="radio" name="who-${escapeHtml(item.id)}" value="${escapeHtml(c.userId)}" /><span><strong>Same as ${escapeHtml(c.name)}</strong><small>${escapeHtml(facts)}${c.formerNames?.length ? ` · formerly ${escapeHtml(c.formerNames.join(', '))}` : ''}${c.trainings === undefined ? '' : ` · ${c.trainings} ${c.trainings === 1 ? 'training' : 'trainings'} on record`}</small>${c.reason ? `<small>${escapeHtml(MATCH_REASONS[c.reason] || '')}</small>` : ''}</span></label>`;
}

// How long an entry is left out. "Just this time" ends when the list is read again.
const LEAVE_OUT = { ONCE: 'Just this time', UNTIL: 'Until a day', ALWAYS: 'Always' };
const dayFromNow = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };

function leaveOutMarkup({ leaveOut = 'ONCE', until = '' } = {}) {
  return `<span class="leave-out"><select data-leave-out aria-label="Leave out for how long">${Object.entries(LEAVE_OUT).map(([id, label]) => `<option value="${id}" ${id === leaveOut ? 'selected' : ''}>${label}</option>`).join('')}</select><input type="date" data-leave-until aria-label="Back for review on" min="${dayFromNow(1)}" value="${escapeHtml(until || '')}" ${leaveOut === 'UNTIL' ? '' : 'hidden'} /></span>`;
}

function readLeaveOut(box) {
  const leaveOut = box.querySelector('[data-leave-out]').value, until = leaveOut === 'UNTIL' ? box.querySelector('[data-leave-until]').value : null;
  if (leaveOut === 'UNTIL' && !until) throw new Error('Choose the day it comes back for review.');
  return { leaveOut, until };
}

// changed: called with every complete choice. Choosing "Until a day" is only complete with the day.
function bindLeaveOut(box, changed) {
  const choice = box.querySelector('[data-leave-out]'), day = box.querySelector('[data-leave-until]');
  choice.addEventListener('change', () => { day.hidden = choice.value !== 'UNTIL'; if (!day.hidden && !day.value) day.focus(); else changed?.(readLeaveOut(box)); });
  day.addEventListener('change', () => { if (day.value) changed?.(readLeaveOut(box)); });
}

// One entry, and everything somebody can decide about it. Used on the review page and in the popups that preview an import.
function reviewBodyMarkup(item, fields) {
  const e = { ...item.entry, ...item.draft }, split = !e.firstName && !e.lastName && e.fullName;
  const shown = fields.filter(({ field }) => field !== 'fullName' || split);
  return `<div data-keep-open><div data-review-error></div>${item.problem ? `<div class="alert warning">${escapeHtml(item.problem)}</div>` : ''}
    <div class="review-columns"><fieldset class="training-fieldset"><legend>What the list says</legend><div class="form-grid">${shown.map(({ field, label }) => `<div class="field"><label>${escapeHtml(field === 'fullName' ? 'Full name' : label.replace(/ \(.*/, ''))}<input data-entry="${field}" ${/Name$|^manager$/.test(field) ? 'autocapitalize="words"' : /Id$|^email$/.test(field) ? 'spellcheck="false"' : ''} value="${escapeHtml(e[field] || '')}" maxlength="254" autocomplete="off" ${field === 'location' ? 'list="review-locations"' : ''} /></label></div>`).join('')}</div><p class="training-section-summary">Correct what is wrong. It is remembered, so the next sync does not bring the mistake back.</p></fieldset>
      <div><fieldset class="training-fieldset"><legend>Who is this?</legend><div class="person-choices" data-review-choices>${item.candidates.map((c) => reviewCandidateMarkup(item, c)).join('')}
        <label><input type="radio" name="who-${escapeHtml(item.id)}" value="NEW" /><span><strong>Someone new</strong><small>Adds a separate employee.</small></span></label></div>
        <div class="field review-search"><label>Somebody else who is here<input type="search" data-review-search placeholder="Search name, ID, or email" autocomplete="off" /></label><div class="person-choices" data-review-found></div></div></fieldset></div></div>
    <div class="training-button-row review-actions"><button type="button" class="primary" data-review-save>Confirm</button><button type="button" class="ghost" data-review-ignore>Leave out</button>
      <div class="leave-out-now" hidden><strong>Leave out for how long?</strong>${leaveOutMarkup()}<button type="button" class="secondary" data-review-ignore-go>Leave out</button><button type="button" class="ghost" data-review-ignore-not>Cancel</button><small>Nothing about them changes, and nobody loses access. You can change this later.</small></div></div></div>`;
}

// decide gets { action, userId, entry, leaveOut, until } and the words for it. An error it throws is shown with the entry.
function bindReviewBody(box, item, decide) {
  const find = (selector) => box.querySelector(selector), name = reviewName(item.entry);
  const settle = async (button, read) => {
    button.disabled = true;
    try { await decide(...read()); }
    catch (err) { const place = find('[data-review-error]'); place.innerHTML = `<div class="alert error" role="alert">${escapeHtml(err.message)}</div>`; place.scrollIntoView({ block: 'nearest' }); }
    button.disabled = false;
  };
  // In a popup this sits inside another form, which Enter must not send.
  box.addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault(); });
  find('[data-review-save]').addEventListener('click', (event) => settle(event.currentTarget, () => {
    const who = box.querySelector('input[type="radio"]:checked');
    if (!who) throw new Error('Choose who this is: somebody who is here, or someone new.');
    const entry = Object.fromEntries([...box.querySelectorAll('[data-entry]')].map((el) => [el.dataset.entry, el.value.trim()]).filter(([field, value]) => value !== (item.entry[field] || '')));
    return who.value === 'NEW' ? [{ action: 'NEW', entry }, `${name} was added.`, 'Added as someone new'] : [{ action: 'MATCH', userId: who.value, entry }, `${name} was matched.`, who.closest('label').querySelector('strong').textContent];
  }));
  const ask = (open) => { find('.leave-out-now').hidden = !open; find('[data-review-ignore]').hidden = open; find(open ? '[data-leave-out]' : '[data-review-ignore]').focus(); };
  find('[data-review-ignore]').addEventListener('click', () => ask(true));
  find('[data-review-ignore-not]').addEventListener('click', () => ask(false));
  find('[data-review-ignore-go]').addEventListener('click', (event) => settle(event.currentTarget, () => [{ action: 'IGNORE', ...readLeaveOut(box) }, `${name} is left out.`]));
  bindLeaveOut(box);
  find('[data-review-search]').addEventListener('input', (event) => {
    const words = event.target.value.toLowerCase().split(/\s+/).filter(Boolean), offered = new Set(item.candidates.map((c) => c.userId));
    const found = words.length ? (state.data.people || []).filter((p) => !offered.has(p.userId) && words.every((w) => [p.name, p.employeeId, p.email].join(' ').toLowerCase().includes(w))).slice(0, 8) : [];
    find('[data-review-found]').innerHTML = found.map((p) => reviewCandidateMarkup(item, { userId: p.userId, name: p.name, employeeId: p.employeeId, email: p.email, jobType: p.jobTypeName, department: p.department, location: p.locationName })).join('') || (words.length ? '<p class="training-section-summary">Nobody here matches.</p>' : '');
  });
}

const reviewLocationsMarkup = () => `<datalist id="review-locations">${(state.data.facilities || []).map((f) => `<option value="${escapeHtml(f.name)}"></option>`).join('')}</datalist>`;
const confirmAllMarkup = (easy) => (easy.length >= 5 ? `<div class="review-all"><p><strong>${easy.length} entries only share a name with one employee.</strong> Usual after the first import, when people were added here without an ID. Look them over, then confirm them together.</p><button type="button" class="secondary" data-review-all>Confirm all ${easy.length} as the same person</button></div>` : '');

// --- What an import or sync would change, before it does ---
// Entries that need somebody can be settled here ahead of time, or left for later on the review page. What is decided is kept
// in modal.decisions, { key: { item, decision, said } }, and goes along with the import.
const CHANGE_BADGES = { NEW: ['green', 'New'], CHANGED: ['amber', 'Changed'], LEAVING: ['red', 'Leaving'], REVIEW: ['amber', 'To review'] };
const decisionsToSend = (modal) => Object.fromEntries([...(modal.decisions || [])].map(([key, d]) => [key, d.decision]));

async function loadPeopleForReview() {
  await Promise.all([state.data.people ? null : refreshPeople(), state.data.facilities ? null : api('/api/facilities').then((x) => { state.data.facilities = x.facilities; })]);
}

const outcomeMarkup = () => `<div data-outcome="lead" aria-live="polite"></div><div data-outcome="notes"></div>
  <section data-outcome="review" hidden><h4>To review</h4><p class="training-section-summary">These could not be matched for certain. Settle them now, or later under Employees to review. Nothing about them changes until then.</p><div data-review-easy></div><div class="review-entries"></div><button type="button" class="secondary" data-entries-more hidden>Show more</button></section>
  <section data-outcome="decided" hidden><h4>Decided</h4><ul class="training-rule-list"></ul></section>
  <section data-outcome="changes" hidden><details class="record-controls" open><summary>What changes</summary><div class="table-wrap sync-changes"><table><tbody></tbody></table></div></details></section>
  <section data-outcome="out" hidden><details class="record-controls" open><summary>Left out</summary><ul class="training-rule-list"></ul></details></section>${reviewLocationsMarkup()}`;

/** Keeps the elements of entries that did not change, so nobody loses what they are typing when the rest is read again. */
function patchList(box, items, { sign, create }) {
  const old = new Map([...box.children].map((el) => [el.dataset.key, el])), now = new Map(items.map((item) => [item.key, item]));
  for (const [key, el] of old) if (!now.has(key) || el.dataset.sign !== sign(now.get(key))) { el.remove(); old.delete(key); }
  items.forEach((item, i) => {
    let el = old.get(item.key);
    if (!el) { el = create(item); Object.assign(el.dataset, { key: item.key, sign: sign(item) }); }
    if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
  });
}

const elementOf = (markup) => { const holder = document.createElement('template'); holder.innerHTML = writable(markup).trim(); return holder.content.firstElementChild; };

/** Fills outcomeMarkup(). key: where the preview is kept in the modal. read: asks for it again, with what was decided. */
function bindOutcome(modal, { key, lead, read, changed }) {
  const part = (name) => document.querySelector(`[data-outcome="${name}"]`), decisions = modal.decisions ||= new Map();
  let turn = 0, shown = REVIEW_PAGE;
  const decide = (item, decision, said = '') => { decisions.set(item.key, { item, decision, said }); show(); again(); };
  // The rest of the import can depend on it: an ID that moves, or somebody's manager. So it is worked out again, in the background.
  const again = async () => {
    const mine = turn += 1, sent = new Map(decisions);
    let preview;
    try { preview = await read(); } catch (err) { if (state.modal === modal && mine === turn) showModalError(err.message); return; }
    if (state.modal !== modal || mine !== turn) return;
    // Still not right, for example without a last name: it is back, with what was typed.
    for (const item of preview.review || []) { const d = sent.get(item.key); if (['MATCH', 'NEW'].includes(d?.decision.action)) { item.draft = d.decision.entry; decisions.delete(item.key); } }
    modal[key] = preview;
    show();
  };
  const show = () => {
    const { summary, problems = summary.problems || [], changes = [], review = [], leftOut = [], fields = [] } = modal[key], action = (x) => decisions.get(x.key)?.decision.action;
    const open = review.filter((x) => !['MATCH', 'NEW', 'IGNORE'].includes(action(x))), settled = [...decisions.values()].filter((d) => ['MATCH', 'NEW'].includes(d.decision.action)), easy = open.filter((x) => isEasyMatch(x) && !x.draft);
    const out = [...leftOut.filter((x) => !action(x) || action(x) === 'IGNORE'), ...[...decisions.values()].filter((d) => d.decision.action === 'IGNORE' && !leftOut.some((x) => x.key === d.item.key)).map((d) => d.item)];
    part('lead').innerHTML = lead(summary);
    part('notes').innerHTML = problems.length ? `<ul class="sync-notes">${problems.slice(0, 20).map((text) => `<li>${escapeHtml(text)}</li>`).join('')}${problems.length > 20 ? `<li>and ${problems.length - 20} more</li>` : ''}</ul>` : '';
    part('review').hidden = !open.length;
    part('review').querySelector('h4').textContent = `${open.length} to review`;
    part('review').querySelector('[data-review-easy]').innerHTML = confirmAllMarkup(easy);
    part('review').querySelector('[data-review-all]')?.addEventListener('click', () => { for (const x of easy) decisions.set(x.key, { item: x, decision: { action: 'MATCH', userId: x.candidates[0].userId, entry: {} }, said: `Same as ${x.candidates[0].name}` }); show(); again(); });
    patchList(part('review').querySelector('.review-entries'), open.slice(0, shown), {
      sign: (x) => JSON.stringify([x.problem, x.candidates.map((c) => c.userId), x.draft]),
      create: (x) => {
        const item = { ...x, id: x.key }, names = [...new Set(x.candidates.map((c) => c.name))];
        const el = elementOf(`<details class="review-entry" ${x.draft ? 'open' : ''}><summary><span><strong>${escapeHtml(reviewName(x.entry))}</strong><small>${escapeHtml(x.problem || `Could be ${names.slice(0, 3).join(' or ')}`)}</small></span></summary>${reviewBodyMarkup(item, fields)}</details>`);
        bindReviewBody(el, item, (decision, message, said) => decide(x, decision, said));
        return el;
      }
    });
    const more = part('review').querySelector('[data-entries-more]');
    more.hidden = open.length <= shown;
    more.onclick = () => { shown += REVIEW_PAGE; show(); };
    part('decided').hidden = !settled.length;
    patchList(part('decided').querySelector('ul'), settled.map((d) => ({ ...d, key: d.item.key })), { sign: (d) => d.said, create: (d) => {
      const el = elementOf(`<li><div><strong>${escapeHtml(reviewName({ ...d.item.entry, ...d.decision.entry }))}</strong><small>${escapeHtml(d.said)}</small></div><button type="button" class="secondary">Change</button></li>`);
      el.querySelector('button').addEventListener('click', () => { decisions.delete(d.item.key); if (!modal[key].review.some((x) => x.key === d.item.key)) modal[key].review.unshift(d.item); show(); again(); });
      return el;
    } });
    const rows = changes.filter((c) => !(c.change === 'REVIEW' && review.length) && action(c) !== 'IGNORE');
    part('changes').hidden = !rows.length;
    part('changes').querySelector('tbody').innerHTML = rows.map((c, i) => `<tr><td><strong>${escapeHtml(c.name)}</strong></td><td><span class="badge ${CHANGE_BADGES[c.change][0]}">${CHANGE_BADGES[c.change][1]}</span></td><td>${escapeHtml(c.details)}</td>${c.key ? `<td class="row-action"><button type="button" class="link-button" data-change-out="${i}">Leave out</button></td>` : '<td></td>'}</tr>`).join('');
    part('changes').querySelectorAll('[data-change-out]').forEach((b) => b.addEventListener('click', () => { const c = rows[b.dataset.changeOut]; decide({ key: c.key, entry: { fullName: c.name } }, { action: 'IGNORE', leaveOut: 'ONCE', until: null }); }));
    part('out').hidden = !out.length;
    part('out').querySelector('summary').textContent = `Left out (${out.length})`;
    patchList(part('out').querySelector('ul'), out.slice(0, 200), { sign: () => '', create: (x) => {
      const el = elementOf(`<li><div><strong>${escapeHtml(reviewName(x.entry))}</strong><small>${escapeHtml([x.entry.employeeId, x.entry.email].filter(Boolean).join(' · '))}</small></div><div class="training-button-row">${leaveOutMarkup(decisions.get(x.key)?.decision || x)}<button type="button" class="secondary">Put back</button></div></li>`);
      bindLeaveOut(el, (choice) => { decisions.set(x.key, { item: x, decision: { action: 'IGNORE', ...choice } }); changed?.(); });
      el.querySelector('button').addEventListener('click', () => decide(x, { action: 'INCLUDE' }));
      return el;
    } });
    changed?.();
  };
  show();
}

// --- The page with everything that still waits ---
function reviewCardMarkup(item, fields) {
  return `<section class="panel review-card" data-review="${escapeHtml(item.id)}"><div class="panel-head"><div><h3>${escapeHtml(reviewName(item.entry))}</h3><p class="muted">${escapeHtml(item.source)} · since ${escapeHtml(formatDate(item.since))}</p></div></div>${reviewBodyMarkup(item, fields)}</section>`;
}

function renderEmployeeReviews() {
  const data = state.data.employeeReviews;
  if (!data) return shell('<div class="loading"><div class="spinner"></div></div>');
  const shown = state.reviewsShown || REVIEW_PAGE, easy = data.items.filter(isEasyMatch), codes = peopleToConfirmMarkup();
  const drafts = readReviewDrafts();
  shell(`<div class="simple-page-head"><div><h2>Employees to review</h2><p>These could not be matched for certain. Nothing about them changes until you decide.</p></div>${can('integrations.manage') ? '<div class="page-actions"><button class="secondary" type="button" data-page="import-history">Import history</button></div>' : ''}</div>
    ${codes}
    ${data.items.length ? `${easy.length >= 5 ? `<section class="panel">${confirmAllMarkup(easy)}</section>` : ''}
      ${data.items.slice(0, shown).map((item) => reviewCardMarkup(item, data.fields)).join('')}
      ${data.items.length > shown ? `<button type="button" class="secondary" data-review-more>Show ${Math.min(REVIEW_PAGE, data.items.length - shown)} more of ${data.items.length}</button>` : ''}` : codes ? '' : '<section class="panel"><div class="empty compact"><strong>Nobody to review.</strong><span>Entries show up here when a file or your HR system names somebody who cannot be matched for certain.</span></div></section>'}
    ${data.ignored.length ? `<section class="panel"><div class="panel-head"><div><h3>Left out (${data.ignored.length})</h3><p class="muted">Choose how long each one is passed over, or review it again.</p></div></div><ul class="training-rule-list">${data.ignored.map((item) => `<li data-left-out="${escapeHtml(item.id)}"><div><strong>${escapeHtml(reviewName(item.entry))}</strong><small>${escapeHtml([item.entry.employeeId, item.entry.email, item.source].filter(Boolean).join(' · '))}</small></div><div class="training-button-row">${leaveOutMarkup(item)}<button type="button" class="secondary" data-review-back="${escapeHtml(item.id)}">Review again</button></div></li>`).join('')}</ul></section>` : ''}
    ${reviewLocationsMarkup()}`);
  bindPeopleToConfirm();
  restoreReviewDrafts(drafts);
  const settle = async (items, message) => {
    let answer;
    try { answer = await api('/api/employee-reviews', { method: 'POST', body: JSON.stringify({ items }) }); }
    catch (err) {
      if (err.code !== 'EMPLOYEE_ID_IN_USE' || !confirm(`${err.message} Move it? The other person goes back to an automatic ID.`)) throw err;
      answer = await api('/api/employee-reviews', { method: 'POST', body: JSON.stringify({ items: items.map((x) => ({ ...x, moveEmployeeId: true })) }) });
    }
    const top = window.scrollY;
    await loadEmployeeReviews();
    setFlash('success', [message, ...answer.problems].join(' '));
    window.scrollTo(0, top);
  };
  const busy = async (button, work) => { button.disabled = true; try { await work(); } catch (err) { setFlash('error', err.message); window.scrollTo(0, 0); } };
  document.querySelectorAll('[data-review]').forEach((card) => {
    const item = data.items.find((x) => x.id === card.dataset.review);
    bindReviewBody(card, item, (decision, message) => settle([{ id: item.id, ...decision }], message));
  });
  document.querySelectorAll('[data-left-out]').forEach((row) => bindLeaveOut(row, async (choice) => {
    try { await settle([{ id: row.dataset.leftOut, action: 'IGNORE', ...choice }], 'Saved.'); } catch (err) { setFlash('error', err.message); window.scrollTo(0, 0); }
  }));
  document.querySelector('[data-review-all]')?.addEventListener('click', (event) => busy(event.currentTarget, async () => {
    if (!confirm(`Confirm ${easy.length} entries as the employees with the same names?`)) return render();
    for (let i = 0; i < easy.length; i += 200) await settle(easy.slice(i, i + 200).map((item) => ({ id: item.id, action: 'MATCH', userId: item.candidates[0].userId })), `${Math.min(i + 200, easy.length)} entries were matched.`);
  }));
  document.querySelector('[data-review-more]')?.addEventListener('click', () => { state.reviewsShown = shown + REVIEW_PAGE; render(); });
  document.querySelectorAll('[data-review-back]').forEach((button) => button.addEventListener('click', () => busy(button, () => settle([{ id: button.dataset.reviewBack, action: 'REOPEN' }], 'It is back on this page.'))));
}

// Settling one entry draws the page again. What was typed or chosen with the others stays.
function readReviewDrafts() {
  return new Map([...document.querySelectorAll('[data-review]')].map((card) => [card.dataset.review, { fields: [...card.querySelectorAll('[data-entry]')].filter((el) => el.value !== el.defaultValue).map((el) => [el.dataset.entry, el.value]), who: card.querySelector('[data-review-choices] input:checked')?.value }]));
}

function restoreReviewDrafts(drafts) {
  document.querySelectorAll('[data-review]').forEach((card) => {
    const { fields = [], who } = drafts.get(card.dataset.review) || {};
    for (const [field, value] of fields) { const el = card.querySelector(`[data-entry="${field}"]`); if (el) el.value = value; }
    for (const el of card.querySelectorAll('[data-review-choices] input')) if (el.value === who) el.checked = true;
  });
}

// Shown wherever employees are managed while somebody waits there.
function reviewBannerMarkup() {
  const codes = can('training.manage') ? (state.data.training?.profiles || []).filter((p) => p.needsConfirming).length : 0, n = codes + Number(state.data.toReview || 0);
  return n ? `<div class="alert warning review-banner"><span><strong>${n} ${n === 1 ? 'employee needs' : 'employees need'} a person to look at them.</strong> They could not be matched for certain.</span><button type="button" class="secondary" data-page="employee-review">Review</button></div>` : '';
}

// --- Import history: every import and sync, what each one changed, and taking one back ---
const RUN_WHAT = { EMPLOYEE: 'Employees', EQUIPMENT: 'Equipment', DEPARTMENT: 'Departments', JOB_TYPE: 'Job types' };
const RUN_CHANGES = { ADDED: ['green', 'Added'], CHANGED: ['amber', 'Changed'], LEFT: ['red', 'Left'], BACK: ['green', 'Back'], TO_REVIEW: ['amber', 'To review'], CORRECTED: ['', 'Corrected'], LEFT_OUT: ['', 'Left out'], USED_AGAIN: ['green', 'No longer left out'], REVIEWED: ['green', 'Reviewed'], MATCHED: ['', 'Matched'] };
const ENTITY_NAMES = { DEPARTMENT: 'Department', JOB_TYPE: 'Job type', EQUIPMENT: 'Equipment', COURSE: 'Training' };
const OUTCOMES = { UNDONE: ['green', 'Undone'], PARTLY: ['amber', 'Partly undone'], KEPT: ['', 'Kept'] };

const seeRun = (runId) => (runId ? { label: 'See what changed', go: () => openRun(runId) } : null);

const runTitle = (r) => (r.startedBy === 'REVIEW' ? `Review of ${r.source === 'Uploaded file' ? 'an uploaded file' : `“${r.source}”`}` : r.fileName ? `${RUN_WHAT[r.kind]} from ${r.fileName}` : r.startedBy === 'UPLOAD' || !r.source ? `${RUN_WHAT[r.kind]} from a file` : `Sync with “${r.source}”`);
const runStarter = (r) => (r.startedBy === 'SCHEDULE' ? 'Automatic' : r.startedBy ? `By ${r.initiatedBy || 'somebody who left'}` : 'Automatic or by hand: not recorded back then');
const runCounts = ({ counts: c, changeCount, status }) => (status === 'FAILED' && !changeCount ? '' : [[c.added, 'added'], [c.changed, 'changed'], [c.leaving, 'left'], [c.waiting, 'to review'], [c.assigned, c.assigned === 1 ? 'training assigned' : 'trainings assigned']].filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(', ') || (changeCount ? `${changeCount} ${changeCount === 1 ? 'change' : 'changes'}` : 'Nothing changed'));
const runBadge = (r) => (r.status === 'ROLLED_BACK' ? '<span class="badge">Rolled back</span>' : r.status === 'FAILED' ? '<span class="badge red">Failed</span>' : r.status === 'RUNNING' ? '<span class="badge amber">Not finished</span>' : '');
const runRollbackNote = (r) => (r.status === 'ROLLED_BACK' ? `Rolled back by ${r.rolledBackBy || 'somebody who left'}, ${formatDate(r.rolledBackAt, true)}. ${rollbackCounts(r.rollback)}.` : '');
const rollbackCounts = ({ undone, partly, kept }) => [[undone, 'undone'], [partly, 'partly undone'], [kept, 'kept']].filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(', ') || 'Nothing to undo';

// fresh: the page is opened, with one import (open) or one source (from) when somebody asked for that.
async function loadImportHistory({ more = false, fresh = false } = {}) {
  const h = state.data.history ||= {};
  if (fresh) Object.assign(h, { detail: h.open ? { run: { id: h.open }, q: '', change: '' } : null, source: h.from || (h.open ? h.source : null), open: null, from: null });
  const query = new URLSearchParams({ ...(h.all ? { all: '1' } : {}), ...(h.kind ? { kind: h.kind } : {}), ...(h.source ? { source: h.source.id } : {}), offset: String(more ? h.runs.length : 0) });
  const answer = await api(`/api/import-runs?${query}`);
  Object.assign(h, { runs: more ? [...h.runs, ...answer.runs] : answer.runs, more: answer.more });
  if (h.detail) await loadRun(h.detail.run.id);
}

async function openRun(id) {
  state.modal = null;
  state.data.history = { ...state.data.history, open: id };
  await loadPage('import-history');
  window.scrollTo(0, 0);
}

async function loadRun(id, { more = false } = {}) {
  const d = state.data.history.detail, query = new URLSearchParams({ q: d.q, change: d.change, offset: String(more ? d.changes.length : 0) });
  const answer = await api(`/api/import-runs/${encodeURIComponent(id)}?${query}`);
  Object.assign(d, answer, { changes: more ? [...d.changes, ...answer.changes] : answer.changes });
}

function renderImportHistory() {
  const h = state.data.history;
  if (!h?.runs) return shell('<div class="loading"><div class="spinner"></div></div>');
  if (h.detail?.changes) return renderRun();
  const kinds = can('integrations.manage') && can('training.settings'), reload = async () => { try { await loadImportHistory(); render(); } catch (err) { setFlash('error', err.message); } };
  shell(`<div class="simple-page-head"><div><h2>Import history</h2><p>Every import and sync, who started it, and what it changed. Each one can be rolled back.</p></div></div>
    <section class="panel"><div class="panel-head people-tools">${kinds ? `<select id="history-kind" aria-label="Show"><option value="">Everything</option>${Object.entries(RUN_WHAT).map(([id, label]) => `<option value="${id}" ${h.kind === id ? 'selected' : ''}>${label}</option>`).join('')}</select>` : ''}
        ${can('integrations.manage') ? `<label class="filter-check"><input type="checkbox" id="history-all" ${h.all ? 'checked' : ''} /> Show syncs that changed nothing</label>` : ''}${h.source ? `<span class="muted">Only “${escapeHtml(h.source.name)}” <button type="button" class="link-button" id="history-source">Show all</button></span>` : ''}</div>
      ${h.runs.length ? `<ul class="training-rule-list run-list">${h.runs.map((r) => `<li><div><strong>${escapeHtml(runTitle(r))}</strong> ${runBadge(r)}<small>${escapeHtml([formatDate(r.at, true), runStarter(r), runCounts(r)].filter(Boolean).join(' · '))}</small>${r.error ? `<small class="danger-text">${escapeHtml(r.error)}</small>` : ''}${r.rolledBackAt ? `<small>${escapeHtml(runRollbackNote(r))}</small>` : ''}</div><button type="button" class="secondary" data-run="${escapeHtml(r.id)}">See changes</button></li>`).join('')}</ul>` : '<div class="empty compact"><strong>Nothing here yet.</strong><span>Imports and syncs show up here as they happen.</span></div>'}
      ${h.more ? '<button type="button" class="secondary" id="history-more">Show more</button>' : ''}</section>`);
  const on = (id, type, work) => document.querySelector(id)?.addEventListener(type, work);
  on('#history-kind', 'change', (event) => { h.kind = event.target.value; reload(); });
  on('#history-all', 'change', (event) => { h.all = event.target.checked; reload(); });
  on('#history-source', 'click', () => { h.source = null; reload(); });
  on('#history-more', 'click', async (event) => { event.target.disabled = true; try { await loadImportHistory({ more: true }); render(); } catch (err) { setFlash('error', err.message); } });
  document.querySelectorAll('[data-run]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { await openRun(b.dataset.run); } catch (err) { setFlash('error', err.message); } }));
}

function runChangesMarkup(changes) {
  const say = (value, label) => escapeHtml(label === 'Role' ? roleLabel(value) : /^\d{4}-\d\d-\d\d$/.test(value) ? formatDate(value) : value);
  const field = (f) => `<li><span class="muted">${escapeHtml(f.label)}:</span> ${f.from ? `<del>${say(f.from, f.label)}</del> → ` : ''}${f.to ? `<strong>${say(f.to, f.label)}</strong>` : '<em>empty</em>'}</li>`;
  const what = { MATCHED: 'Found on the list. Nothing about them changed.', REVIEWED: 'No longer waits for review.', USED_AGAIN: 'Was left out before. Used again since this import.', LEFT_OUT: 'Passed over.', TO_REVIEW: 'Could not be matched for certain.' };
  return changes.map((c) => `<tr><td><strong>${escapeHtml(c.name)}</strong>${ENTITY_NAMES[c.entity] ? `<small>${ENTITY_NAMES[c.entity]}</small>` : ''}</td><td><span class="badge ${RUN_CHANGES[c.change][0]}">${RUN_CHANGES[c.change][1]}</span></td><td>${c.fields.length ? `<ul class="run-fields">${c.fields.map(field).join('')}</ul>` : what[c.change] || ''}${c.outcome ? `<p class="run-outcome"><span class="badge ${OUTCOMES[c.outcome][0]}">${OUTCOMES[c.outcome][1]}</span> ${escapeHtml(c.note)}</p>` : ''}</td></tr>`).join('');
}

function renderRun() {
  const h = state.data.history, d = h.detail, { run, changes, kinds } = d, total = Object.values(kinds).reduce((a, b) => a + b, 0);
  const old = run.changeCount === null, canUndo = total > 0 && run.status !== 'ROLLED_BACK', lost = changes.some((c) => c.entity === 'EMPLOYEE') && run.counts.assigned;
  shell(`<div class="simple-page-head"><div><h2>${escapeHtml(runTitle(run))}</h2><p>${escapeHtml([formatDate(run.at, true), runStarter(run), runCounts(run)].filter(Boolean).join(' · '))}</p></div>
      <div class="page-actions">${total ? '<button class="secondary" type="button" id="run-download">Download</button>' : ''}${canUndo ? '<button class="danger" type="button" id="run-rollback">Roll back</button>' : ''}</div></div>
    ${run.error ? `<div class="alert error">It did not finish. ${escapeHtml(run.error)}</div>` : ''}${run.rolledBackAt ? `<div class="alert info">${escapeHtml(runRollbackNote(run))}${run.rollback.paused ? ` “${escapeHtml(run.source)}” was paused.` : ''}</div>` : ''}
    ${run.problems.length ? `<details class="record-controls run-notes"><summary>${run.problems.length} ${run.problems.length === 1 ? 'note' : 'notes'}</summary><ul class="sync-notes">${run.problems.map((text) => `<li>${escapeHtml(text)}</li>`).join('')}</ul></details>` : ''}
    <section class="panel">${total ? `<div class="panel-head people-tools"><input type="search" id="run-search" value="${escapeHtml(d.q)}" placeholder="Search names and values" aria-label="Search changes" /><div class="run-filter" role="group" aria-label="Show"><button type="button" data-run-change="" aria-pressed="${!d.change}">All ${total}</button>${Object.keys(RUN_CHANGES).filter((c) => kinds[c]).map((c) => `<button type="button" data-run-change="${c}" aria-pressed="${d.change === c}">${RUN_CHANGES[c][1]} ${kinds[c]}</button>`).join('')}</div></div>
      <div id="run-changes"></div>` : `<div class="empty compact"><strong>${old ? 'Only the totals were kept.' : 'Nothing changed.'}</strong><span>${old ? 'This import is from before changes were recorded one by one, so it cannot be rolled back here.' : 'Everything was already up to date.'}</span></div>`}</section>
    ${lost ? '<p class="muted">The training that came with these changes is assigned and taken back automatically.</p>' : ''}`);
  const box = document.querySelector('#run-changes');
  const show = () => {
    if (!box) return;
    box.innerHTML = d.changes.length ? `<div class="table-wrap"><table class="run-changes"><thead><tr><th>Name</th><th>Change</th><th>What changed</th></tr></thead><tbody>${runChangesMarkup(d.changes)}</tbody></table></div>${d.more ? '<button type="button" class="secondary" data-changes-more>Show more</button>' : ''}` : '<div class="empty compact">Nothing matches.</div>';
    box.querySelector('[data-changes-more]')?.addEventListener('click', async (event) => { event.target.disabled = true; try { await loadRun(run.id, { more: true }); show(); } catch (err) { setFlash('error', err.message); } });
  };
  show();
  let turn = 0;
  const filter = async () => { const mine = turn += 1; try { await loadRun(run.id); } catch (err) { return setFlash('error', err.message); } if (mine === turn && state.data.history.detail === d) show(); };
  document.querySelector('#run-back').addEventListener('click', () => { h.detail = null; render(); window.scrollTo(0, 0); });
  let wait;
  document.querySelector('#run-search')?.addEventListener('input', (event) => { d.q = event.target.value.trim(); window.clearTimeout(wait); wait = window.setTimeout(filter, 200); });
  document.querySelectorAll('[data-run-change]').forEach((b) => b.addEventListener('click', () => { d.change = b.dataset.runChange; document.querySelectorAll('[data-run-change]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); filter(); }));
  document.querySelector('#run-download')?.addEventListener('click', (event) => { event.target.disabled = true; downloadApiFile(`/api/import-runs/${encodeURIComponent(run.id)}/changes.csv`, `import-${String(run.at).slice(0, 10)}.csv`).catch((err) => setFlash('error', err.message)).finally(() => { event.target.disabled = false; }); });
  document.querySelector('#run-rollback')?.addEventListener('click', async (event) => {
    event.target.disabled = true;
    try { state.modal = { type: 'training-rollback', run, plan: await api(`/api/import-runs/${encodeURIComponent(run.id)}/rollback`, { method: 'POST', body: JSON.stringify({ dryRun: true }) }) }; render(); }
    catch (err) { setFlash('error', err.message); }
  });
}

function rollbackMarkup({ run, plan }) {
  const n = plan.undone + plan.partly;
  return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><h3>Roll back this ${['SCHEDULE', 'PERSON'].includes(run.startedBy) ? 'sync' : run.startedBy === 'REVIEW' ? 'review' : 'import'}?</h3><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <div class="modal-body"><div id="modal-error"></div>
      <p><strong>${n} ${n === 1 ? 'change goes' : 'changes go'} back to how ${n === 1 ? 'it was' : 'they were'}.</strong>${plan.removed ? ` ${plan.removed} ${plan.removed === 1 ? 'employee it added is' : 'employees it added are'} removed.` : ''} Required training is worked out again.</p>
      ${plan.notes.length ? `<p>Changed or used since then, so this stays as it is now:</p><ul class="sync-notes">${plan.notes.slice(0, 50).map((x) => `<li><strong>${escapeHtml(x.name)}</strong>: ${escapeHtml(x.note)}</li>`).join('')}${plan.notes.length > 50 ? `<li>and ${plan.notes.length - 50} more</li>` : ''}</ul>` : ''}
      ${plan.pauses ? `<div class="alert warning">“${escapeHtml(plan.source)}” is paused, so the next sync does not make the same changes again. Correct the list, then choose Resume under Employee sync.</div>` : ''}
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button type="button" class="danger" data-rollback-go>Roll back</button></div></div></div>`;
}

function bindRollback() {
  const modal = state.modal, { run } = modal;
  document.querySelector('[data-rollback-go]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    Object.assign(button, { disabled: true, textContent: 'Rolling back…' });
    modal.busy = true;
    try {
      const result = await api(`/api/import-runs/${encodeURIComponent(run.id)}/rollback`, { method: 'POST', body: '{}' });
      for (const key of ['people', 'training', 'employeeSync', 'employeeReviews']) delete state.data[key]; // Read again when they are opened.
      state.modal = null;
      await loadImportHistory();
      setFlash('success', `Rolled back: ${rollbackCounts(result)}.${result.pauses ? ` “${result.source}” is paused.` : ''}`);
    } catch (err) { modal.busy = false; Object.assign(button, { disabled: false, textContent: 'Roll back' }); showModalError(err.message); }
  });
}

// --- People who signed in with a code and could not be matched for certain ---
function openPersonMatch(userId) {
  state.modal = { type: 'training-person-match', person: state.data.training.profiles.find((p) => p.userId === userId) };
  render();
}

function personMatchMarkup({ person: p }) {
  const key = (x) => `${x.firstName} ${x.lastName}`.toLowerCase();
  const others = state.data.training.profiles.filter((x) => x.userId !== p.userId).sort((a, b) => Number(key(b) === key(p)) - Number(key(a) === key(p)));
  return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><h3>Who is ${escapeHtml(p.userName)}?</h3><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <form id="person-match-form" data-guard><div class="modal-body"><div id="modal-error"></div>
      <p class="training-section-summary">${p.needsConfirming ? 'Choose the employee who signed in.' : 'Choose the record to keep.'} The training recorded here moves there and this extra entry goes away. This cannot be undone.</p>${signInAnswers(p).length ? `<div class="alert info">They answered: ${escapeHtml(signInAnswers(p).join('. '))}.</div>` : ''}
      <div class="person-choices">${others.map((x) => `<label><input type="radio" name="intoUserId" value="${escapeHtml(x.userId)}" required /><span><strong>${escapeHtml(x.userName)}</strong><small>${escapeHtml([x.jobTypeName, x.primaryFacilityName, x.department, x.managerName ? `Reports to ${x.managerName}` : '', x.employeeId].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div>
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">This is the same person</button></div></form></div></div>`;
}

function bindPersonMatch() {
  const modal = state.modal;
  bindGuardedForm('person-match-form', async (fd) => {
    await api(`/api/training/people/${encodeURIComponent(modal.person.userId)}/merge`, { method: 'POST', body: JSON.stringify({ intoUserId: fd.get('intoUserId') }) });
    modal.typed = {};
    await refreshPeople();
    if (modal.savingToClose) return;
    state.modal = null;
    setFlash('success', 'The training record was moved.');
  });
}

// What they typed when the sign-in code asked who they are.
const signInAnswers = (p) => (p.signInAnswers || []).map(({ label, said }) => `${label}: ${said}`);

// Listed wherever employees are managed, until somebody has settled who they are.
function peopleToConfirmMarkup() {
  const waiting = can('training.manage') ? (state.data.training?.profiles || []).filter((p) => p.needsConfirming) : [];
  if (!waiting.length) return '';
  return `<section class="panel people-confirm"><div class="panel-head"><div><h3>${waiting.length} ${waiting.length === 1 ? 'person needs' : 'people need'} confirming</h3><p class="muted">They signed in for training with a code and were not on the list, or were not sure which entry was theirs. Their training is recorded either way.</p></div></div>
    <ul class="training-rule-list">${waiting.map((p) => `<li><div><strong>${escapeHtml(p.userName)}</strong><small>${escapeHtml([p.employeeId, ...signInAnswers(p)].join(' · '))}</small></div><div class="training-button-row"><button type="button" class="secondary" data-person-confirm="${escapeHtml(p.userId)}">New employee</button><button type="button" class="secondary" data-person-match="${escapeHtml(p.userId)}">Already on the list</button></div></li>`).join('')}</ul></section>`;
}

function bindPeopleToConfirm() {
  document.querySelectorAll('[data-person-match]').forEach((b) => b.addEventListener('click', () => openPersonMatch(b.dataset.personMatch)));
  document.querySelectorAll('[data-person-confirm]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await api(`/api/training/people/${encodeURIComponent(b.dataset.personConfirm)}/confirm`, { method: 'POST', body: '{}' }); await refreshPeople(); render(); await openEmployeeModal(b.dataset.personConfirm, { notice: 'Confirmed as a new employee. Fill in what is missing.' }); }
    catch (err) { setFlash('error', err.message); }
  }));
}

function openTrainingAssignmentCreateModal(courseId = '') {
  state.modal = { type: 'training-assignment-create', courseId };
  render();
}

function trainingAssignmentCreateMarkup({ courseId }) {
  return `<div class="modal-backdrop"><div class="modal task-modal">
    <div class="modal-head"><h3>Assign training by hand</h3><button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div>
    <form id="training-assignment-create-form" data-guard><div class="modal-body"><div id="modal-error"></div>
      <div class="form-grid">
        <div class="field"><label>Employee<select name="employeeUserId" required>${trainingAssigneeOptions()}</select></label></div>
        <div class="field"><label>Training<select name="courseId" required>${trainingCourseOptions(courseId)}</select></label></div>
        <div class="field"><label>Facility<select name="facilityId">${trainingFacilityOptions()}</select></label></div>
        <div class="field"><label>Due date<input name="dueDate" type="date" /></label></div>
      </div>
      <p class="training-section-summary">To assign by job type, location, or equipment instead, open the training and choose who must take it.</p></div>
      <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Assign training</button></div></form>
  </div></div>`;
}

function bindTrainingAssignmentCreateModal() {
  const modal = state.modal;
  bindGuardedForm('training-assignment-create-form', async (fd) => {
    await api('/api/training/assignments', { method: 'POST', body: JSON.stringify({ employeeUserId: fd.get('employeeUserId'), courseId: fd.get('courseId'), facilityId: fd.get('facilityId') || null, dueDate: fd.get('dueDate') || null }) });
    modal.typed = {};
    await finishTrainingForm(modal, 'Training assigned.');
  });
}

const isMyOpenTraining = (a) => a.employeeUserId === state.me.user.id && ['ASSIGNED', 'IN_PROGRESS'].includes(a.status) && can('training.work');

/**
 * Opens a training from a task, a list or a link. Employees go straight into their training. Whoever runs in-person
 * training gets the manager's view of it, with the sign-in code and approval, even when it is assigned to them too.
 */
async function openTrainingAssignment(assignmentId, { push = true } = {}) {
  try {
    const detail = await api(`/api/training/assignments/${encodeURIComponent(assignmentId)}`);
    if (isMyOpenTraining(detail.assignment) && !(can('training.manage') && detail.assignment.inPerson)) return await openTrainingPlayer(assignmentId, { push });
    return await openTrainingRecord(assignmentId, { detail });
  } catch (err) { setFlash('error', err.message); return undefined; }
}

async function openTrainingRecord(assignmentId, { detail = null, typed = null, scrollTop = 0, notice = '', views = null } = {}) {
  detail ||= await api(`/api/training/assignments/${encodeURIComponent(assignmentId)}`);
  state.modal = { type: 'training-assignment', detail, typed: typed || {}, scrollTop, notice, views };
  render();
}

function trainingPathRowMarkup(item, i, { open, manager }) {
  const meta = item.kind === 'QUIZ' ? `Quiz, pass at ${item.passingScore}%${item.bestScore == null ? '' : `, best score ${item.bestScore}%`}` : item.trainerOnly ? 'Only trainers see this' : item.step ? '' : 'Optional';
  const status = !open || !item.step ? '' : item.done ? `<span class="badge green">${item.kind === 'QUIZ' ? 'Passed' : 'Done'}</span>`
    : item.kind === 'QUIZ' && item.attemptsLeft === 0 && !item.inProgress ? '<span class="badge red">Out of attempts</span>' : item.viewedPercent ? `<span class="badge amber">${item.viewedPercent}%</span>` : item.inProgress || item.openedAt ? '<span class="badge amber">Started</span>' : '<span class="badge">Not done</span>';
  const actions = item.kind === 'QUIZ' ? (open && manager && !item.done && item.attemptsLeft === 0 ? `<button type="button" class="secondary" data-quiz-grant="${escapeHtml(item.id)}">Allow one more attempt</button>` : '') : item.url ? fileViewButton(item.id, item.title) : '';
  return `<li class="training-path-row ${item.done && open ? 'done' : ''}"><span class="training-content-number">${i + 1}</span><div class="training-content-text"><strong>${escapeHtml(item.title)}</strong>${meta ? `<small>${meta}</small>` : ''}</div><div class="training-content-actions">${status}${actions}</div>${item.kind === 'MATERIAL' ? fileViewSlot(item.id) : ''}</li>`;
}

function trainingAssignmentMarkup(modal) {
  const detail = modal.detail;
  const a = detail.assignment;
  const path = detail.path || [];
  const evidence = detail.attachments || [];
  const attempts = detail.quizAttempts || [];
  const isSelf = a.employeeUserId === state.me.user.id;
  const manager = can('training.manage');
  const open = ['ASSIGNED', 'IN_PROGRESS'].includes(a.status);
  const next = path.find((item) => item.step && !item.done);
  const hasQuiz = path.some((item) => item.kind === 'QUIZ');
  const docsReady = path.some((item) => item.kind === 'MATERIAL');
  const proofReady = !a.evidenceRequired || evidence.length > 0;
  const certified = a.certificateId && ['VERIFIED', 'EXPIRED'].includes(a.status);
  const signer = a.signature && (`${a.signature.firstName} ${a.signature.lastName}`.trim() || a.employeeName);
  const facts = (a.completedAt && !open
    ? [`Completed ${formatDate(a.completedAt, true)}`, signer ? `signed by ${signer}${a.signature.via === 'LINK' ? ' with the sign-in code' : ''}` : '', a.score == null ? '' : `score ${a.score}%`, a.expiresAt ? `${a.status === 'EXPIRED' ? 'expired' : 'valid until'} ${formatDate(a.expiresAt)}` : '']
    : [a.startedAt ? `Started ${formatDate(a.startedAt, true)}` : 'Not started', a.dueDate ? `due ${formatDate(a.dueDate)}` : '']).filter(Boolean).join(', ');
  const actions = [
    isMyOpenTraining(a) ? `<button class="${a.inPerson ? 'secondary' : 'primary'}" type="button" data-take-training>Take this training</button>` : '',
    manager && open && a.inPerson ? '<button class="primary" type="button" data-show-code>Show sign-in code</button>' : '',
    a.status === 'COMPLETED' && can('training.verify') && !isSelf ? `<button class="primary" type="button" data-training-verify ${docsReady && proofReady ? '' : 'disabled'}>Approve</button>` : '',
    certified ? `<button class="primary" type="button" data-view-certificate="${escapeHtml(a.certificateId)}">View certificate</button>` : ''
  ].join('');
  const blocked = a.status !== 'COMPLETED' ? '' : !docsReady ? 'Add the training material before approving.' : !proofReady ? 'Attach the proof of completion before approving.' : isSelf ? 'Someone else has to approve your training.' : '';
  return `<div class="modal-backdrop"><div class="modal corrective-modal training-assignment-modal">
    <div class="modal-head"><div><h3>${escapeHtml(a.courseTitle || 'Training')}</h3><p class="muted">${escapeHtml(a.employeeName || 'Employee')}</p></div><div class="task-detail-badges">${trainingStatusBadge(a.status, a.overdue, a.withdrawn)}<button class="close-btn" type="button" data-close-modal aria-label="Close">×</button></div></div>
    <div class="modal-body">${modalNotice(modal)}
      <p class="training-facts">${escapeHtml(facts)}</p>
      ${a.status === 'WAIVED' && a.waiverReason ? `<p class="training-facts">${escapeHtml(a.waiverReason)}</p>` : ''}
      ${a.retrainingRequired ? '<div class="alert warning">The material was revised, so this training has to be done again.</div>' : ''}
      ${blocked ? `<div class="alert warning">${blocked}</div>` : ''}
      ${actions ? `<div class="training-button-row">${actions}</div>` : ''}
      ${path.length ? `<ol class="training-path">${path.map((item, i) => trainingPathRowMarkup(item, i, { open, manager })).join('')}</ol>` : '<div class="empty compact"><strong>No training material attached.</strong></div>'}

      ${a.evidenceRequired || evidence.length ? `<section class="task-section"><h4>Proof of completion</h4>
        ${evidence.length ? `<div class="attachment-list">${evidence.map((e) => `<a class="attachment-item" href="${escapeHtml(trainingFileUrl(e.url))}" target="_blank" rel="noopener"><strong>${escapeHtml(e.fileName)}</strong><span>${formatFileSize(e.sizeBytes)} · ${escapeHtml(formatDate(e.uploadedAt, true))}</span></a>`).join('')}</div>` : ''}
        ${can('training.work') && (manager || isSelf) && !['VERIFIED', 'EXPIRED', 'WAIVED'].includes(a.status) ? `<form id="training-evidence-form" class="inline-upload" data-guard><input type="file" name="file" aria-label="Proof of completion" accept="image/jpeg,image/png,image/webp,application/pdf" required /><button class="secondary" type="submit">Upload</button></form>` : ''}</section>` : ''}

      ${manager && open && !isSelf && !(hasQuiz && next) ? `<details class="record-controls"><summary>Record completion for ${escapeHtml(a.employeeName)}</summary><form id="training-completion-form" data-guard><div class="form-grid">
          ${a.passingScore != null ? `<div class="field"><label>Assessment score (%)<input name="score" type="number" min="0" max="100" value="${a.score ?? ''}" required /></label><small>At least ${a.passingScore}% is needed.</small></div>` : ''}
          ${a.inPerson && a.acknowledgmentRequired ? '<div class="field"><label>Employee’s first name<input name="firstName" autocapitalize="words" maxlength="80" required /></label></div><div class="field"><label>Employee’s last name<input name="lastName" autocapitalize="words" maxlength="80" required /></label></div>' : ''}
          ${a.acknowledgmentRequired ? '<div class="span-2"><label class="check-row"><input type="checkbox" name="acknowledged" required /><span>They confirmed they completed this training and understand it</span></label></div>' : ''}
          <div class="field span-2"><label>Notes<textarea name="completionNotes" rows="2" maxlength="5000" placeholder="Optional">${escapeHtml(a.completionNotes || '')}</textarea></label></div>
        </div><button class="primary" type="submit">Record completion</button></form></details>` : ''}

      ${attempts.some((x) => x.status === 'SUBMITTED') ? `<section class="task-section"><h4>Quiz attempts</h4>${attemptListMarkup(attempts, { formatTimestamp })}</section>` : ''}

      ${manager ? `<details class="record-controls"><summary>Change due date or status</summary><form id="training-manager-form" class="form-grid" data-guard><div class="field"><label>Due date<input name="dueDate" type="date" value="${escapeHtml(a.dueDate || '')}" /></label></div><div class="field"><label>Status<select name="status">${Object.keys(TRAINING_STATUS_LABELS).filter((v) => v !== 'VERIFIED' || v === a.status).map((v) => `<option value="${v}" ${v === a.status ? 'selected' : ''}>${escapeHtml(TRAINING_STATUS_LABELS[v])}</option>`).join('')}</select></label></div><div class="field span-2" data-waiver hidden><label>Reason for waiving<textarea name="waiverReason" rows="2" maxlength="5000">${escapeHtml(a.waiverReason || '')}</textarea></label></div><div class="span-2">${a.status === 'VERIFIED' ? '<p class="muted">Changing the status revokes the certificate. Assigned makes the employee start over.</p>' : ''}<button class="secondary" type="submit">Save</button></div></form></details>
      <details class="record-controls"><summary>History</summary>
        <div class="timeline">${(detail.events || []).map((e) => { const extra = trainingEventDetail(e); return `<div class="timeline-item"><span></span><div><strong>${escapeHtml(TRAINING_EVENT_LABELS[e.eventType] || e.eventType.replaceAll('.', ' '))}</strong><p>${extra ? `${escapeHtml(extra)} · ` : ''}${escapeHtml(e.userName || 'System')} · ${escapeHtml(formatDate(e.createdAt, true))}</p></div></div>`; }).join('')}</div></details>` : ''}
    </div>
    <div class="modal-foot">${manager ? `<button class="ghost" type="button" data-open-training-program="${escapeHtml(a.courseId)}">Edit training</button>` : ''}<button type="button" class="secondary" data-close-modal>Close</button></div>
  </div></div>`;
}

function bindTrainingAssignmentModal() {
  const modal = state.modal;
  const { assignment, path } = modal.detail;
  const url = `/api/training/assignments/${encodeURIComponent(assignment.id)}`;
  const refresh = async (notice = '', { top = false } = {}) => {
    state.data.training = await api('/api/training');
    if (modal.savingToClose || state.modal !== modal) return;
    await openTrainingRecord(assignment.id, { typed: modal.typed, notice, views: modal.views, scrollTop: top ? 0 : modal.scrollTop });
  };
  const onClick = (selector, work) => document.querySelectorAll(selector).forEach((button) => button.addEventListener('click', async () => {
    button.disabled = true;
    try { await work(button); } catch (err) { showModalError(err.message); button.disabled = false; }
  }));
  onClick('[data-take-training]', () => openTrainingPlayer(assignment.id));
  onClick('[data-show-code]', () => openTrainingLinkModal({ ...modal.detail.course, id: assignment.courseId }, modal));
  const status = document.querySelector('#training-manager-form [name="status"]');
  const showReason = () => { document.querySelector('[data-waiver]').hidden = status.value !== 'WAIVED'; };
  status?.addEventListener('change', showReason);
  if (status) showReason();
  bindFileViews(modal, (key) => { const item = path.find((x) => x.id === key); return { item, url: trainingFileUrl(item.url) }; });
  onClick('[data-quiz-grant]', async (button) => { await api(`${url}/quizzes/${encodeURIComponent(button.dataset.quizGrant)}/extra-attempt`, { method: 'POST', body: '{}' }); await refresh('One more quiz attempt allowed.'); });
  onClick('[data-quiz-attempt]', (button) => openQuizResult(button.dataset.quizAttempt, modal));
  onClick('[data-view-certificate]', (button) => openCertificationModal(button.dataset.viewCertificate));
  onClick('[data-open-training-program]', (button) => openTrainingCourseModal(button.dataset.openTrainingProgram));
  onClick('[data-training-verify]', async () => { await api(url, { method: 'PATCH', body: JSON.stringify({ status: 'VERIFIED' }) }); await refresh('Training approved.', { top: true }); });
  const clear = (id) => { delete modal.typed[id]; };
  bindGuardedForm('training-completion-form', async (fd) => {
    const body = { status: 'COMPLETED', acknowledged: fd.get('acknowledged') === 'on', firstName: fd.get('firstName') || '', lastName: fd.get('lastName') || '', completionNotes: fd.get('completionNotes'), ...(fd.has('score') ? { score: fd.get('score') } : {}) };
    const { assignment: saved } = await api(url, { method: 'PATCH', body: JSON.stringify(body) });
    clear('training-completion-form');
    await refresh(saved.status === 'VERIFIED' ? 'Completion recorded.' : 'Completion recorded. It now waits for approval.', { top: true });
  });
  bindGuardedForm('training-evidence-form', async (fd) => {
    await api(`${url}/attachments`, { method: 'POST', body: fd });
    clear('training-evidence-form');
    await refresh('Proof of completion uploaded.');
  });
  bindGuardedForm('training-manager-form', async (fd) => {
    await api(url, { method: 'PATCH', body: JSON.stringify({ status: fd.get('status'), dueDate: fd.get('dueDate') || null, waiverReason: fd.get('waiverReason') }) });
    clear('training-manager-form');
    await refresh('Saved.');
  });
}

// --- Sign-in code for in-person training ---
// One code for everybody in the room. It is made the first time it is needed; after someone turned it off, only on request.
async function openTrainingLinkModal(course, parent = null) {
  const url = `/api/training/courses/${encodeURIComponent(course.id)}/link`;
  let data = await api(url);
  if (!data.link && !data.turnedOff && course.active) data = await api(url, { method: 'POST', body: '{}' });
  state.modal = { type: 'training-link', course, parent, ...data };
  render();
}

function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = '';
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (qr.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  return `<svg class="qr-code" viewBox="0 0 ${size + 8} ${size + 8}" role="img" aria-label="QR code for the sign-in page" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

function trainingLinkMarkup({ course, link, waiting, signIns, notice }) {
  return `<div class="modal-backdrop"><div class="modal corrective-modal training-link-modal"><div class="modal-head"><h3>Sign-in code</h3><button class="close-btn" type="button" data-close-modal aria-label="Back to training">×</button></div>
    <div class="modal-body">${modalNotice({ notice })}
      ${link && /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(new URL(link.url).host) ? '<div class="alert warning">This copy of the app runs on your computer, so phones cannot open this code. It will work once the app is deployed to its web address.</div>' : ''}
      ${link ? `<div class="training-poster"><h2>${escapeHtml(course.title)}</h2>${qrSvg(link.url)}<p class="training-poster-how">Scan the code and type your name to start.</p><p class="training-poster-url">${escapeHtml(link.url)}</p></div>
        <div class="training-button-row training-link-actions"><button type="button" class="primary" data-link-screen>Show full screen</button><button type="button" class="secondary" data-link-print>Print</button><button type="button" class="secondary" data-link-copy>Copy link</button></div>
        <details class="record-controls"><summary>Replace or turn off this code</summary><div class="training-details-body"><p class="training-section-summary">Everyone uses the same code. Make a new one after a session if you do not want it used again.</p><div class="training-button-row"><button type="button" class="secondary" data-link-new>Make a new code</button><button type="button" class="ghost" data-link-off>Turn off</button></div></div></details>`
    : `<p>${course.active ? 'The code is turned off.' : 'The code is made once this training is active.'}</p>${course.active ? '<button type="button" class="primary" data-link-new>Make a new code</button>' : ''}`}
      <p class="training-section-summary training-link-note">Only people this training is assigned to can sign in. ${waiting ? `${waiting} ${waiting === 1 ? 'person still has' : 'people still have'} to take it.` : 'Nobody has to take it right now.'} Somebody missing? <button type="button" class="link-button" data-link-assign>Assign it to them</button></p>
      <section class="training-signins"><div class="panel-head"><h4>Signed in during the last 24 hours</h4></div>
      ${signIns.length ? `<ul class="training-rule-list">${signIns.map((s) => `<li><strong>${escapeHtml(s.name)}</strong><span class="muted">${s.completedAt ? `Completed ${escapeHtml(formatDate(s.completedAt, true))}` : `Signed in ${escapeHtml(formatDate(s.signedInAt, true))}`}</span></li>`).join('')}</ul>` : '<p class="training-section-summary">Nobody yet.</p>'}</section>
    </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div></div></div>`;
}

function bindTrainingLinkModal() {
  const modal = state.modal;
  const url = `/api/training/courses/${encodeURIComponent(modal.course.id)}/link`;
  const update = (data, notice = '') => { Object.assign(modal, data, { notice }); render(); };
  const on = (selector, work) => document.querySelector(selector)?.addEventListener('click', async () => { try { await work(); } catch (err) { showModalError(err.message); } });
  on('[data-link-assign]', () => openTrainingAssignmentCreateModal(modal.course.id));
  on('[data-link-print]', () => window.print());
  on('[data-link-copy]', async () => { await navigator.clipboard.writeText(modal.link.url); update({}, 'Link copied.'); });
  on('[data-link-screen]', () => document.querySelector('.training-poster').requestFullscreen());
  // The list fills in by itself while people sign in, but never redraws a code that is up on a screen.
  const timer = window.setInterval(async () => {
    if (state.modal !== modal) { window.clearInterval(timer); return; }
    if (document.fullscreenElement || document.hidden) return;
    const data = await api(url).catch(() => null);
    if (!data || state.modal !== modal || JSON.stringify(data.signIns) === JSON.stringify(modal.signIns)) return;
    window.clearInterval(timer);
    update(data, modal.notice);
  }, 8000);
  on('[data-link-new]', async () => { if (!modal.link || confirm('Make a new code? The current code and link stop working right away.')) update(await api(url, { method: 'POST', body: '{}' }), modal.link ? 'New code ready. The old one no longer works.' : ''); });
  on('[data-link-off]', async () => { if (confirm('Turn off the sign-in code? Anyone partway through will not be able to continue with it.')) update(await api(url, { method: 'DELETE' }), 'The code is turned off.'); });
}

// --- The page behind the sign-in code. No login: a name opens a session for this one training. ---
async function renderPublicTraining(token) {
  const store = `training-session:${token}`, resume = `${store}:resume`; // resume: somebody on this device stopped partway.
  const request = async (path, method = 'GET', body = null) => {
    const headers = { 'x-training-session': sessionStorage.getItem(store) || (path.endsWith('/start') && localStorage.getItem(resume)) || '' };
    if (body) headers['content-type'] = 'application/json';
    const response = await fetch(`/api/public/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: response.status, code: data.code });
    return data;
  };
  const page = (body) => { app.innerHTML = writable(`<div class="public-training"><header class="public-report-header"><div class="logo-row">${productLogoMarkup()}<span>${PRODUCT_NAME}</span></div></header><main>${body}</main></div>`); };
  const card = (body) => page(`<section class="public-card public-training-card">${body}</section>`);
  card('<div class="viewer-loading" role="status"><div class="spinner"></div><span>Loading…</span></div>');
  let training;
  try { ({ training } = await request(`training/${encodeURIComponent(token)}`)); }
  catch (err) { card(`<h1>Training unavailable</h1><p>${escapeHtml(err.status ? err.message : 'Check your connection and scan the code again.')}</p>`); return; }

  // fix: somebody was taken for another person. Their name stays, and the middle name tells them apart.
  const signIn = (message = '', fix = null) => {
    sessionStorage.removeItem(store);
    const text = (name, label, value, extra) => `<div class="field"><label>${label}<input name="${name}" value="${escapeHtml(value || '')}" autocomplete="off" autocapitalize="words" maxlength="80" ${extra} /></label></div>`;
    card(`<p class="public-training-org">${escapeHtml(training.organizationName)}</p><h1>${escapeHtml(training.title)}</h1>${training.description ? `<p>${escapeHtml(training.description)}</p>` : ''}
      <div id="public-error">${message ? `<div class="alert info" role="status">${escapeHtml(message)}</div>` : ''}</div>
      <form id="public-training-form">${text('firstName', 'Your first name', fix?.firstName, 'required')}${fix ? text('middleName', 'Your middle name or initial', '', 'placeholder="Leave blank if you have none"') : ''}${text('lastName', 'Your last name', fix?.lastName, 'required')}
      <button class="primary full" type="submit">Start training</button></form><p class="muted">Use your real name. It goes on your training record.</p>`);
    const form = document.querySelector('#public-training-form'), middle = form.elements.middleName;
    form.addEventListener('submit', (event) => { event.preventDefault(); start({ firstName: form.elements.firstName.value, lastName: form.elements.lastName.value, ...(middle?.value.trim() ? { answers: { middleName: middle.value } } : {}) }, form); });
    middle?.focus();
  };
  const nextPerson = () => { localStorage.removeItem(resume); signIn(); };
  let typed = null; // What was typed, for "Not you?".
  const otherName = 'Add your middle name below so we can find your own record.';
  // Signing out of somebody else's training. When it was finished, only the person here knows who finished it.
  const notMe = async (name, finished, back) => {
    const leave = async (keep) => { const { undone } = await request('training-session/not-me', 'POST', { keep }); localStorage.removeItem(resume); signIn(`${undone ? `${name} no longer has this training as completed.` : keep ? `You are signed out. ${name} keeps the completed training.` : `You are signed out, and nothing was saved for ${name}.`} ${otherName}`, typed || {}); };
    if (!finished) return leave(false);
    card(`<h1>Who took this training?</h1><p>It was just completed as ${escapeHtml(name)}.</p><div id="public-error"></div><div class="public-matches"><button class="primary" type="button" data-took="me">I did, and I am not ${escapeHtml(name)}</button><button class="secondary" type="button" data-took="them">${escapeHtml(name)} did</button><button class="ghost" type="button" data-took="">Go back</button></div><p class="muted">If you took it, it is taken off their record. You then take it under your own name.</p>`);
    document.querySelectorAll('[data-took]').forEach((button) => button.addEventListener('click', async () => {
      if (!button.dataset.took) return back();
      document.querySelectorAll('[data-took]').forEach((b) => { b.disabled = true; });
      try { await leave(button.dataset.took === 'them'); }
      catch (err) { document.querySelector('#public-error').innerHTML = `<div class="alert error" role="alert">${escapeHtml(err.message)}</div>`; document.querySelectorAll('[data-took]').forEach((b) => { b.disabled = false; }); }
      return undefined;
    }));
    return undefined;
  };
  const start = async (body, area) => {
    typed = { firstName: body.firstName, lastName: body.lastName };
    const buttons = area.querySelectorAll('button');
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const result = await request(`training/${encodeURIComponent(token)}/start`, 'POST', body);
      if (result.question) return ask(body, result);
      if (result.alreadyCompleted) return alreadyDone(result);
      sessionStorage.setItem(store, result.session);
      localStorage.setItem(resume, result.session);
      return take();
    } catch (err) {
      const box = document.querySelector('#public-error');
      if (err.code === 'TRAINING_LINK_CLOSED' || !box) { card(`<h1>Training unavailable</h1><p>${escapeHtml(err.message)}</p>`); return undefined; }
      if (['NOT_ON_LIST', 'NOT_IDENTIFIED'].includes(err.code)) { signIn('', typed); document.querySelector('#public-error').innerHTML = `<div class="alert error" role="alert">${escapeHtml(err.message)}</div>`; return undefined; }
      box.innerHTML = `<div class="alert error" role="alert">${escapeHtml(err.status ? err.message : 'Check your connection and try again.')}</div>`;
      buttons.forEach((b) => { b.disabled = false; });
      return undefined;
    }
  };
  const alreadyDone = (result) => {
    card(`<h1>This training is already done</h1><p>${escapeHtml(result.name)} has completed it, so there is nothing left to do.</p><div class="public-matches"><button class="primary" type="button" id="public-next">Next person</button><button class="ghost" type="button" id="public-not-me">Not you?</button></div>`);
    document.querySelector('#public-next').addEventListener('click', () => nextPerson());
    document.querySelector('#public-not-me').addEventListener('click', () => {
      if (!result.here) return signIn(`That was ${result.name}. ${otherName}`, typed);
      sessionStorage.setItem(store, localStorage.getItem(resume)); // It was finished on this device, so it can be taken back here.
      return notMe(result.name, true, () => { sessionStorage.removeItem(store); alreadyDone(result); });
    });
  };
  // More than one person on the list has this name: one question at a time, until it is clear who this is. Lists to pick from are
  // the company's whole lists, so the screen never shows what is on record about anybody.
  const ask = (body, { name, question: { field, text, options } }) => {
    const input = options ? `<select name="answer" aria-label="${escapeHtml(text)}" required><option value="">Choose one</option>${options.map((x) => `<option>${escapeHtml(x)}</option>`).join('')}</select>`
      : `<input name="answer" aria-label="${escapeHtml(text)}" maxlength="120" autocomplete="off" ${field === 'startDate' ? 'type="date" min="1940-01-01"' : field === 'email' ? 'type="email" inputmode="email"' : field === 'employeeId' ? 'spellcheck="false" autocapitalize="off"' : 'autocapitalize="words"'} required />`;
    card(`<p class="public-training-org">${escapeHtml(name)}</p><h1>${escapeHtml(text)}</h1><p class="muted">Someone else on the list has the same name. This makes sure the training goes on your record.</p><div id="public-error"></div>
      <form id="public-question"><div class="field">${input}</div><button class="primary full" type="submit">Continue</button><button class="ghost full" type="button" data-unsure>${field === 'middleName' ? 'I don’t have one' : 'I don’t know'}</button></form>`);
    const form = document.querySelector('#public-question');
    const answer = (value) => start({ ...body, answers: { ...body.answers, [field]: value } }, form);
    form.addEventListener('submit', (event) => { event.preventDefault(); answer(form.elements.answer.value); });
    form.querySelector('[data-unsure]').addEventListener('click', () => answer(''));
    form.elements.answer.focus();
  };
  const take = () => {
    const base = 'training-session';
    const player = createTrainingPlayer({
      load: () => request(base),
      fileUrl: (item) => `/api/public/${base}/files/${encodeURIComponent(item.revisionId)}?session=${encodeURIComponent(sessionStorage.getItem(store) || '')}`,
      track: (id, action, revisionId, seen = {}) => request(`${base}/materials/${encodeURIComponent(id)}`, 'POST', { action, revisionId, ...seen }),
      startQuiz: async (id) => (await request(`${base}/quizzes/${encodeURIComponent(id)}/attempts`, 'POST', {})).attempt,
      saveAnswers: (id, answers) => request(`${base}/quiz-attempts/${encodeURIComponent(id)}`, 'PATCH', { answers }),
      attempt: async (id) => (await request(`${base}/quiz-attempts/${encodeURIComponent(id)}`)).attempt,
      submitQuiz: async (id, answers) => (await request(`${base}/quiz-attempts/${encodeURIComponent(id)}/submit`, 'POST', { answers })).attempt,
      complete: (body) => request(`${base}/complete`, 'POST', body), uploadEvidence: null
    }, {
      formatTimestamp, certificateMarkup, exitLabel: 'Save and leave', doneLabel: 'Next person',
      onNotMe: (name, finished) => notMe(name, finished, take),
      onExit: () => signIn('Your progress is saved. Type your name to pick up where you left off.'), onDone: () => nextPerson(), onSessionEnded: (message) => signIn(message)
    });
    page('');
    document.querySelector('.public-training main').append(player.element);
    return player.start();
  };
  if (sessionStorage.getItem(store)) take(); else signIn();
}

async function openCertificationModal(certificationId = null, notice = '') {
  let detail = null;
  if (certificationId) {
    try { detail = await api(`/api/training/certifications/${encodeURIComponent(certificationId)}`); }
    catch (err) { setFlash('error', err.message); return; }
  }
  state.modal = { type: detail?.certification.issuedByTraining ? 'training-certificate' : 'training-certification', detail, notice };
  render();
}

function bindCertificationForms() {
  const modal = state.modal;
  const certification = modal.detail?.certification || null;
  bindGuardedForm('training-certification-form', async (fd) => {
    const payload = {
      userId: fd.get('userId'), facilityId: fd.get('facilityId') || null, title: fd.get('title'), issuer: fd.get('issuer'), credentialNumber: fd.get('credentialNumber'),
      issuedDate: fd.get('issuedDate') || null, expirationDate: fd.get('expirationDate') || null, renewalRequired: fd.get('renewalRequired') === 'on', notes: fd.get('notes')
    };
    if (certification) payload.status = fd.get('status');
    await api(certification ? `/api/training/certifications/${encodeURIComponent(certification.id)}` : '/api/training/certifications', { method: certification ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
    modal.typed = {};
    await finishTrainingForm(modal, certification ? 'Credential updated.' : 'Credential added with renewal tracking.');
  });
  bindGuardedForm('training-certification-evidence-form', async (fd) => {
    await api(`/api/training/certifications/${encodeURIComponent(certification.id)}/attachments`, { method: 'POST', body: fd });
    delete modal.typed['training-certification-evidence-form'];
    if (!modal.savingToClose) await openCertificationModal(certification.id, 'Credential evidence uploaded.');
  });
}


function documentStatusBadge(status) {
  const cls = status === 'PUBLISHED' ? 'green' : status === 'IN_REVIEW' || status === 'APPROVED' ? 'amber' : status === 'ARCHIVED' ? 'red' : '';
  return `<span class="badge ${cls}">${escapeHtml(DOCUMENT_VERSION_STATUS_LABELS[status] || status || 'Unpublished')}</span>`;
}

function documentTypeLabel(value) {
  return DOCUMENT_TYPE_LABELS[value] || value || 'Document';
}

function documentTableHtml(documents) {
  if (!documents.length) return '<div class="empty">No controlled documents are available in this workspace yet.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Document</th><th>Type</th><th>Facility</th><th>Published version</th><th>Owner</th><th>Next review</th></tr></thead><tbody>
    ${documents.map((d) => `<tr class="clickable-row" data-open-document="${escapeHtml(d.id)}">
      <td><strong>${escapeHtml(d.title)}</strong><div class="muted">${escapeHtml(d.documentNumber || 'No document number')}${d.active ? '' : ' · Retired'}</div></td>
      <td>${escapeHtml(documentTypeLabel(d.documentType))}</td>
      <td>${escapeHtml(d.facilityName || 'Organization-wide')}</td>
      <td>${d.currentVersionNumber ? `v${d.currentVersionNumber} ${documentStatusBadge(d.currentVersionStatus)}` : '<span class="badge">Unpublished</span>'}</td>
      <td>${escapeHtml(d.ownerName || 'Unassigned')}</td>
      <td>${d.nextReviewDate ? `${escapeHtml(formatDate(d.nextReviewDate))}${d.reviewOverdue ? ' <span class="badge red">Overdue</span>' : ''}` : '—'}</td>
    </tr>`).join('')}
  </tbody></table></div>`;
}

function documentAcknowledgmentTableHtml(items) {
  if (!items.length) return '<div class="empty compact">No document acknowledgments are assigned.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Document</th><th>Version</th><th>Employee</th><th>Due</th><th>Status</th></tr></thead><tbody>
    ${items.map((a) => `<tr class="clickable-row" data-open-document="${escapeHtml(a.documentId)}">
      <td><strong>${escapeHtml(a.documentTitle || 'Controlled document')}</strong><div class="muted">${escapeHtml(a.documentNumber || '')}</div></td>
      <td>v${a.versionNumber || '—'}</td><td>${escapeHtml(a.userName || 'Employee')}</td>
      <td>${a.dueDate ? escapeHtml(formatDate(a.dueDate)) : '—'}</td>
      <td><span class="badge ${a.status === 'ACKNOWLEDGED' ? 'green' : a.overdue ? 'red' : a.status === 'WAIVED' ? 'amber' : ''}">${escapeHtml(DOCUMENT_ACK_STATUS_LABELS[a.status] || a.status)}</span></td>
    </tr>`).join('')}
  </tbody></table></div>`;
}

function renderDocuments() {
  const payload = state.data.documents;
  if (!payload) return shell('<div class="loading"><div class="spinner"></div></div>');
  const summary = payload.summary || {};
  const acks = payload.acknowledgments || [];
  const documents = payload.documents || [];
  const myAcks = acks.filter((a) => a.userId === state.me.user.id && a.status === 'ASSIGNED');
  const reviewCount = Number(summary.dueReview || 0) + Number(summary.overdueReview || 0);

  shell(`
    <div class="simple-page-head"><div><span class="workflow-eyebrow">Programs</span><h2>Documents & SOPs</h2><p>Keep the controlled version current and make sure the right people acknowledge it.</p></div>${can('documents.manage') ? '<button class="primary" id="document-new">Create document</button>' : ''}</div>
    ${myAcks.length ? `<section class="panel"><div class="panel-head"><div><h3>Your acknowledgments</h3><p class="muted">Review the published version, then acknowledge it.</p></div><span class="badge amber">${myAcks.length} waiting</span></div>${documentAcknowledgmentTableHtml(myAcks)}</section>` : ''}
    ${reviewCount && can('documents.manage') ? `<section class="compact-callout"><div><strong>${reviewCount} document review${reviewCount===1?'':'s'} need attention</strong><span>${Number(summary.overdueReview||0)} overdue · ${Number(summary.dueReview||0)} due soon.</span></div></section>` : ''}
    <section class="panel"><div class="panel-head"><div><h3>Controlled documents</h3><p class="muted">Open a document to publish a revision, review it, or see acknowledgment history.</p></div></div>${documents.length ? documentTableHtml(documents) : `<div class="empty empty-action"><strong>No controlled documents yet.</strong><span>Create the first policy or SOP when you have something your team needs to follow or acknowledge.</span></div>`}</section>
    ${can('documents.manage') && acks.length ? `<details class="secondary-records"><summary>Acknowledgment history</summary><div class="secondary-records-body">${documentAcknowledgmentTableHtml(acks)}</div></details>` : ''}
  `);
  document.querySelector('#document-new')?.addEventListener('click', openDocumentCreateModal);
  bindDocumentRows();
}

function bindDocumentRows() {
  document.querySelectorAll('[data-open-document]').forEach((row) => row.addEventListener('click', () => openDocumentDetailModal(row.dataset.openDocument)));
}

function documentFacilityOptions(selected = '') {
  return `<option value="">Organization-wide</option>${(state.data.facilities || []).map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === selected ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}`;
}

function documentOwnerOptions(selected = '') {
  const people = state.data.documentAssignees || [];
  return people.map((p) => `<option value="${escapeHtml(p.userId)}" ${p.userId === selected ? 'selected' : ''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('');
}

function documentCourseOptions(selected = '') {
  const courses = state.data.documentTraining?.courses || [];
  return `<option value="">No linked retraining course</option>${courses.filter((c) => c.active !== false).map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === selected ? 'selected' : ''}>${escapeHtml(c.title)}</option>`).join('')}`;
}

function documentRoleCheckboxes(selected = ['EMPLOYEE']) {
  const chosen = new Set(selected || []);
  return Object.entries(ROLE_LABELS).map(([role,label]) => `<label><input type="checkbox" name="acknowledgmentRoles" value="${role}" ${chosen.has(role) ? 'checked' : ''} /> ${escapeHtml(label)}</label>`).join('');
}

async function refreshDocuments(message = null) {
  state.data.documents = await api('/api/documents');
  state.modal = null;
  state.flash = message ? { type: 'success', message } : state.flash;
  render();
}

async function refreshDocumentDetail(documentId, message = null) {
  state.data.documents = await api('/api/documents');
  const detail = await api(`/api/documents/${encodeURIComponent(documentId)}`);
  state.modal = { type: 'document-detail', detail };
  if (message) state.flash = { type: 'success', message };
  render();
  bindDocumentModalActions(documentId);
}

function openDocumentCreateModal() {
  state.modal = { type: 'document-create' };
  render();
  bindDocumentCreateModal();
}

async function openDocumentDetailModal(documentId) {
  try {
    const detail = await api(`/api/documents/${encodeURIComponent(documentId)}`);
    state.modal = { type: 'document-detail', detail };
    render();
    bindDocumentModalActions(documentId);
  } catch (err) { setFlash('error', err.message); }
}

function bindDocumentCreateModal() {
  document.querySelector('#document-create-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    const payload = {
      title: fd.get('title'), documentType: fd.get('documentType'), documentNumber: fd.get('documentNumber'), description: fd.get('description'),
      facilityId: fd.get('facilityId') || null, ownerUserId: fd.get('ownerUserId') || null,
      reviewIntervalMonths: fd.get('reviewIntervalMonths') || null,
      acknowledgmentRequired: fd.get('acknowledgmentRequired') === 'on',
      acknowledgmentRoles: [...form.querySelectorAll('input[name="acknowledgmentRoles"]:checked')].map((el) => el.value),
      acknowledgmentDueDays: Number(fd.get('acknowledgmentDueDays') || 14),
      retrainingOnChange: fd.get('retrainingOnChange') === 'on', linkedTrainingCourseId: fd.get('linkedTrainingCourseId') || null,
      contentText: fd.get('contentText'), changeSummary: fd.get('changeSummary')
    };
    const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try {
      const created = await api('/api/documents', { method: 'POST', body: JSON.stringify(payload) });
      await refreshDocuments(`Controlled document ${created.document.documentNumber || created.document.title} created as draft version 1.`);
    } catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
}

function bindDocumentModalActions(documentId) {
  const detail = state.modal?.detail;
  if (!detail) return;
  document.querySelector('#document-metadata-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget; const fd = new FormData(form);
    const payload = {
      title: fd.get('title'), documentType: fd.get('documentType'), documentNumber: fd.get('documentNumber'), description: fd.get('description'),
      facilityId: fd.get('facilityId') || null, ownerUserId: fd.get('ownerUserId') || null, reviewIntervalMonths: fd.get('reviewIntervalMonths') || null,
      acknowledgmentRequired: fd.get('acknowledgmentRequired') === 'on', acknowledgmentRoles: [...form.querySelectorAll('input[name="acknowledgmentRoles"]:checked')].map((el) => el.value),
      acknowledgmentDueDays: Number(fd.get('acknowledgmentDueDays') || 14), retrainingOnChange: fd.get('retrainingOnChange') === 'on',
      linkedTrainingCourseId: fd.get('linkedTrainingCourseId') || null, active: fd.get('active') === 'on'
    };
    const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try { await api(`/api/documents/${encodeURIComponent(documentId)}`, { method: 'PATCH', body: JSON.stringify(payload) }); await refreshDocumentDetail(documentId, 'Document controls updated.'); }
    catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
  document.querySelector('#document-new-version')?.addEventListener('click', async () => {
    try { await api(`/api/documents/${encodeURIComponent(documentId)}/versions`, { method: 'POST', body: JSON.stringify({ changeSummary: 'Revision started.' }) }); await refreshDocumentDetail(documentId, 'New draft version created.'); }
    catch (err) { setFlash('error', err.message); }
  });
  document.querySelector('#document-version-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget; const fd = new FormData(form); const versionId = form.dataset.versionId;
    const payload = { status: fd.get('status') };
    if (['DRAFT','IN_REVIEW'].includes(form.dataset.currentStatus)) {
      payload.titleSnapshot = fd.get('titleSnapshot'); payload.contentText = fd.get('contentText'); payload.changeSummary = fd.get('changeSummary'); payload.effectiveDate = fd.get('effectiveDate') || null;
    } else if (form.dataset.currentStatus === 'APPROVED' && fd.get('status') === 'PUBLISHED') payload.effectiveDate = fd.get('effectiveDate') || null;
    const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try { const result = await api(`/api/document-versions/${encodeURIComponent(versionId)}`, { method: 'PATCH', body: JSON.stringify(payload) }); await refreshDocumentDetail(documentId, result.version.status === 'PUBLISHED' ? 'Controlled version published and downstream assignments generated.' : 'Document version updated.'); }
    catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
  document.querySelector('#document-attachment-form')?.addEventListener('submit', async (event) => {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try { await api(`/api/document-versions/${encodeURIComponent(form.dataset.versionId)}/attachments`, { method: 'POST', body: new FormData(form) }); await refreshDocumentDetail(documentId, 'Controlled document file attached to this version.'); }
    catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
  document.querySelector('#document-ack-form')?.addEventListener('submit', async (event) => {
    event.preventDefault(); const form = event.currentTarget; const fd = new FormData(form); const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try { await api(`/api/document-acknowledgments/${encodeURIComponent(form.dataset.ackId)}`, { method: 'PATCH', body: JSON.stringify({ status: 'ACKNOWLEDGED', acknowledgmentText: fd.get('acknowledgmentText') }) }); await refreshDocumentDetail(documentId, 'Your exact-version acknowledgment was recorded.'); }
    catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
  document.querySelector('#document-review-form')?.addEventListener('submit', async (event) => {
    event.preventDefault(); const form = event.currentTarget; const fd = new FormData(form); const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try { const r = await api(`/api/documents/${encodeURIComponent(documentId)}/reviews`, { method: 'POST', body: JSON.stringify({ outcome: fd.get('outcome'), notes: fd.get('notes') }) }); await refreshDocumentDetail(documentId, r.outcome === 'REVISION_REQUIRED' ? 'Periodic review recorded and a new draft version was created.' : 'Periodic review recorded.'); }
    catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
}

function correctiveStatusBadge(status, overdue = false) {
  if (overdue) return '<span class="badge red">Overdue</span>';
  const cls = status === 'CLOSED' || status === 'VERIFIED' ? 'green' : status === 'READY_FOR_VERIFICATION' ? 'amber' : status === 'CANCELLED' ? 'red' : '';
  return `<span class="badge ${cls}">${escapeHtml(CORRECTIVE_STATUS_LABELS[status] || status)}</span>`;
}

function correctiveStatusOptions(selected = 'OPEN', includeVerification = can('corrective.verify')) {
  return Object.entries(CORRECTIVE_STATUS_LABELS)
    .filter(([value]) => includeVerification || !['VERIFIED','CLOSED'].includes(value))
    .map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function controlTypeOptions(selected = 'UNSPECIFIED') {
  return Object.entries(CONTROL_TYPE_LABELS).map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function reinspectionOptions(selected = 'NOT_REQUIRED') {
  return Object.entries(REINSPECTION_LABELS).map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function correctiveAssigneeOptions(selected = '') {
  const assignees = state.data.correctiveAssignees || state.data.taskAssignees || state.data.reportAssignees || [];
  return `<option value="">Unassigned</option>${assignees.map((p) => `<option value="${escapeHtml(p.userId)}" ${p.userId === selected ? 'selected' : ''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}`;
}

function correctiveTableHtml(actions) {
  if (!actions.length) return '<div class="empty">No corrective actions match this view.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Action</th><th>Facility</th><th>Owner</th><th>Priority</th><th>Status</th><th>Target</th></tr></thead><tbody>
    ${actions.map((a) => `<tr class="clickable-row" data-open-corrective="${escapeHtml(a.id)}">
      <td><strong>${escapeHtml(a.publicId)}</strong><div class="muted">${escapeHtml(a.title)}</div>${a.reportPublicId ? `<div class="muted">Source: ${escapeHtml(a.reportPublicId)}</div>` : ''}</td>
      <td>${escapeHtml(a.facilityName || 'Organization-wide')}</td>
      <td>${escapeHtml(a.assignedToName || 'Unassigned')}</td>
      <td>${taskPriorityBadge(a.priority)}</td>
      <td>${correctiveStatusBadge(a.status, a.overdue)}</td>
      <td>${a.targetDate ? escapeHtml(formatDate(a.targetDate)) : '—'}</td>
    </tr>`).join('')}
  </tbody></table></div>`;
}

function renderCorrectiveActions() {
  const actions = state.data.correctiveActions || [];
  const open = actions.filter((a) => !['VERIFIED','CLOSED','CANCELLED'].includes(a.status));
  const verify = actions.filter((a) => a.status === 'READY_FOR_VERIFICATION');
  shell(`
    <div class="page-head">
      <div><h2>Corrective action records</h2><p>Use Safety Work for the day-to-day queue. This screen is the full corrective-action register and a place to create an action that did not originate from another safety record.</p></div>
      <div class="page-actions"><button class="secondary" data-go-safety-work>Open Safety Work</button>${can('corrective.create') ? '<button class="primary" id="new-corrective">Create standalone action</button>' : ''}</div>
    </div>
    <div class="simple-workflow">
      <span><b>1</b> Make safe now</span><span><b>2</b> Assign the permanent fix</span><span><b>3</b> Add evidence</span><span><b>4</b> Verify before closure</span>
    </div>
    <div class="work-summary">
      <button type="button" data-corrective-filter="open"><span>Open</span><strong>${open.length}</strong></button>
      <button type="button" data-corrective-filter="verify"><span>Ready to verify</span><strong>${verify.length}</strong></button>
      <button type="button" data-corrective-filter="overdue"><span>Overdue</span><strong>${actions.filter((a)=>a.overdue).length}</strong></button>
    </div>
    <section class="panel">
      <div class="panel-head"><div><h3>Corrective-action register</h3><p class="muted">Open a record to see the source hazard, current owner, next step, evidence, verification, and history.</p></div></div>
      <div class="filters">
        <select id="corrective-status-filter"><option value="">All statuses</option>${Object.entries(CORRECTIVE_STATUS_LABELS).map(([v,l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select>
        <select id="corrective-priority-filter"><option value="">All priorities</option>${Object.entries(TASK_PRIORITY_LABELS).map(([v,l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select>
        <label class="filter-check"><input type="checkbox" id="corrective-mine-filter" /> Assigned to me</label>
      </div>
      <div id="corrective-results">${actions.length ? correctiveTableHtml(actions) : `<div class="empty-action"><strong>No corrective actions yet. They will appear automatically when a report or inspection finding requires a controlled fix, or you can create one manually.</strong>${can('corrective.create')?'<button class="primary" id="new-corrective-empty">Create standalone action</button>':''}</div>`}</div>
    </section>`);
  const applyFilters = (preset = '') => {
    const status = document.querySelector('#corrective-status-filter')?.value || '';
    const priority = document.querySelector('#corrective-priority-filter')?.value || '';
    const mine = document.querySelector('#corrective-mine-filter')?.checked;
    const userId = state.me.user.id;
    const filtered = actions.filter((a) => {
      const presetOk = preset === 'open' ? !['VERIFIED','CLOSED','CANCELLED'].includes(a.status) : preset === 'verify' ? a.status === 'READY_FOR_VERIFICATION' : preset === 'overdue' ? a.overdue : true;
      return presetOk && (!status || a.status === status) && (!priority || a.priority === priority) && (!mine || a.assignedToUserId === userId);
    });
    document.querySelector('#corrective-results').innerHTML = filtered.length ? correctiveTableHtml(filtered) : '<div class="empty">Nothing matches this view.</div>';
    bindCorrectiveOpenButtons();
  };
  document.querySelector('#corrective-status-filter')?.addEventListener('change', () => applyFilters());
  document.querySelector('#corrective-priority-filter')?.addEventListener('change', () => applyFilters());
  document.querySelector('#corrective-mine-filter')?.addEventListener('change', () => applyFilters());
  document.querySelectorAll('[data-corrective-filter]').forEach((button)=>button.addEventListener('click',()=>applyFilters(button.dataset.correctiveFilter)));
  document.querySelector('#new-corrective')?.addEventListener('click', openCorrectiveCreateModal);
  document.querySelector('#new-corrective-empty')?.addEventListener('click', openCorrectiveCreateModal);
  document.querySelector('[data-go-safety-work]')?.addEventListener('click', () => loadPage('safety-work'));
  bindCorrectiveOpenButtons();
}

function bindCorrectiveOpenButtons() {
  document.querySelectorAll('[data-open-corrective]').forEach((el) => el.addEventListener('click', () => openCorrectiveDetailModal(el.dataset.openCorrective)));
}

async function ensureCorrectiveReferenceData() {
  if (!state.data.facilities) state.data.facilities = (await api('/api/facilities')).facilities;
  if ((can('corrective.create') || can('corrective.manage')) && !state.data.correctiveAssignees) {
    state.data.correctiveAssignees = (await api('/api/task-assignees')).assignees;
  }
}

async function openCorrectiveCreateModal() {
  try {
    await ensureCorrectiveReferenceData();
    state.modal = { type: 'corrective-create' };
    render();
    bindCorrectiveModalActions();
  } catch (err) { setFlash('error', err.message); }
}

async function openCorrectiveDetailModal(correctiveActionId) {
  try {
    await ensureCorrectiveReferenceData();
    const detail = await api(`/api/corrective-actions/${encodeURIComponent(correctiveActionId)}`);
    state.modal = { type: 'corrective-detail', detail };
    render();
    bindCorrectiveModalActions(correctiveActionId);
  } catch (err) { setFlash('error', err.message); }
}

function bindCorrectiveModalActions(correctiveActionId = null) {
  document.querySelector('#corrective-create-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const payload = { ...data, facilityId: data.facilityId || null, assignedToUserId: data.assignedToUserId || null };
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await api('/api/corrective-actions', { method: 'POST', body: JSON.stringify(payload) });
      state.modal = null;
      await loadPage('corrective');
      setFlash('success', `Corrective action ${result.correctiveAction.publicId} created.`);
    } catch (err) {
      document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
      button.disabled = false;
    }
  });
  if (!correctiveActionId) return;
  document.querySelector('#corrective-edit-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      interimControls: data.get('interimControls'), controlType: data.get('controlType'), permanentAction: data.get('permanentAction'),
      implementationDate: data.get('implementationDate') || null, status: data.get('status')
    };
    if (can('corrective.manage')) {
      payload.title = data.get('title'); payload.hazardDescription = data.get('hazardDescription'); payload.rootCause = data.get('rootCause');
      payload.priority = data.get('priority'); payload.assignedToUserId = data.get('assignedToUserId') || null;
      payload.targetDate = data.get('targetDate') || null; payload.verificationNotes = data.get('verificationNotes') || '';
      payload.reinspectionRequired = data.get('reinspectionRequired') === 'on'; payload.reinspectionDueDate = data.get('reinspectionDueDate') || null;
      payload.reinspectionResult = data.get('reinspectionResult') || 'NOT_REQUIRED';
      const cost = data.get('costDollars'); payload.costCents = cost === '' ? null : Math.round(Number(cost) * 100);
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api(`/api/corrective-actions/${encodeURIComponent(correctiveActionId)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      const detail = await api(`/api/corrective-actions/${encodeURIComponent(correctiveActionId)}`);
      state.modal = { type: 'corrective-detail', detail };
      render(); bindCorrectiveModalActions(correctiveActionId);
      setFlash('success', 'Corrective action updated.');
    } catch (err) {
      document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
      button.disabled = false;
    }
  });
  document.querySelector('#corrective-evidence-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api(`/api/corrective-actions/${encodeURIComponent(correctiveActionId)}/attachments`, { method: 'POST', body: data });
      const detail = await api(`/api/corrective-actions/${encodeURIComponent(correctiveActionId)}`);
      state.modal = { type: 'corrective-detail', detail };
      render(); bindCorrectiveModalActions(correctiveActionId);
    } catch (err) {
      document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
      button.disabled = false;
    }
  });
  document.querySelector('[data-open-corrective-report]')?.addEventListener('click', async (event) => {
    const reportId = event.currentTarget.dataset.openCorrectiveReport;
    state.modal = null;
    await loadPage('reports');
    await openReportDetailModal(reportId);
  });
  document.querySelectorAll('.corrective-modal [data-open-report]').forEach((button) => button.addEventListener('click', async () => {
    const reportId = button.dataset.openReport;
    state.modal = null;
    await loadPage('reports');
    await openReportDetailModal(reportId);
  }));
}

function correctiveEventLabel(eventType) {
  return {
    'corrective.created': 'Corrective action created',
    'corrective.created_from_report': 'Corrective action created from safety report',
    'corrective.updated': 'Corrective action updated',
    'corrective.evidence_added': 'Evidence added'
  }[eventType] || eventType;
}


function inspectionStatusBadge(status, overdue = false) {
  if (overdue) return '<span class="badge red">Overdue</span>';
  const cls = status === 'VERIFIED' ? 'green' : status === 'SUBMITTED' ? 'amber' : status === 'CANCELLED' ? 'red' : '';
  return `<span class="badge ${cls}">${escapeHtml(INSPECTION_STATUS_LABELS[status] || status)}</span>`;
}

function inspectionResultBadge(result) {
  if (!result) return '<span class="badge">Not answered</span>';
  const cls = result === 'COMPLIANT' ? 'green' : result === 'FINDING' ? 'red' : '';
  return `<span class="badge ${cls}">${escapeHtml(INSPECTION_RESULT_LABELS[result] || result)}</span>`;
}

function inspectionFacilityOptions(selected = '') {
  return `<option value="">Select facility</option>${(state.data.inspections?.facilities || []).map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === selected ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}`;
}

function inspectionAssigneeOptions(selected = '') {
  return `<option value="">Unassigned</option>${(state.data.inspections?.assignees || []).map((p) => `<option value="${escapeHtml(p.userId)}" ${p.userId === selected ? 'selected' : ''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}`;
}

function inspectionTemplateOptions(selected = '') {
  return `<option value="">Select template</option>${(state.data.inspections?.templates || []).filter((t) => t.active).map((t) => `<option value="${escapeHtml(t.id)}" ${t.id === selected ? 'selected' : ''}>${escapeHtml(t.name)}${t.facilityName ? ` · ${escapeHtml(t.facilityName)}` : ''}</option>`).join('')}`;
}

function inspectionRunTable(runs) {
  if (!runs.length) return '<div class="empty">No inspection runs are visible to you.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Inspection</th><th>Facility</th><th>Assigned</th><th>Due</th><th>Findings</th><th>Status</th></tr></thead><tbody>
    ${runs.map((r) => `<tr class="clickable-row" data-open-inspection="${escapeHtml(r.id)}"><td><strong>${escapeHtml(r.templateName)}</strong></td><td>${escapeHtml(r.facilityName || '—')}</td><td>${escapeHtml(r.assignedToName || 'Unassigned')}</td><td>${escapeHtml(formatDate(r.dueDate))}</td><td>${r.findingCount ? `<span class="badge red">${r.findingCount}</span>` : '<span class="badge green">0</span>'}</td><td>${inspectionStatusBadge(r.status,r.overdue)}</td></tr>`).join('')}
  </tbody></table></div>`;
}

function inspectionScheduleTable(schedules) {
  if (!schedules.length) return '<div class="empty">No recurring inspection schedules yet.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Template</th><th>Facility</th><th>Assigned</th><th>Recurrence</th><th>Next generation date</th><th>State</th></tr></thead><tbody>${schedules.map((s) => `<tr><td><strong>${escapeHtml(s.templateName || 'Inspection')}</strong></td><td>${escapeHtml(s.facilityName || '—')}</td><td>${escapeHtml(s.assignedToName || 'Unassigned')}</td><td>${escapeHtml(INSPECTION_RECURRENCE_LABELS[s.recurrenceType] || s.recurrenceType)}${s.recurrenceInterval > 1 ? ` × ${s.recurrenceInterval}` : ''}</td><td>${s.nextDueDate ? escapeHtml(formatDate(s.nextDueDate)) : 'Complete'}</td><td>${s.active ? '<span class="badge green">Active</span>' : '<span class="badge">Inactive</span>'}</td></tr>`).join('')}</tbody></table></div>`;
}

function renderInspections() {
  const data = state.data.inspections;
  if (!data) return shell('<div class="loading"><div class="spinner"></div></div>');
  const runs = data.runs || [];
  const active = runs.filter((run)=>!['VERIFIED','CANCELLED'].includes(run.status))
    .sort((a,b)=>Number(Boolean(b.overdue))-Number(Boolean(a.overdue)) || String(a.dueDate||'9999-12-31').localeCompare(String(b.dueDate||'9999-12-31')));
  shell(`
    <div class="page-head"><div><h2>Inspection setup & history</h2><p>Inspectors work from Safety Work. Use this screen to manage checklists and schedules or review the full inspection history.</p></div>
      <div class="page-actions"><button class="secondary" data-go-safety-work>Open Safety Work</button>${can('inspections.manage') ? '<button class="primary" id="inspection-new-schedule">Schedule inspection</button>' : ''}</div>
    </div>
    <div class="simple-workflow"><span><b>1</b> Schedule</span><span><b>2</b> Complete checklist</span><span><b>3</b> Fix findings</span><span><b>4</b> Verify</span></div>
    <section class="panel"><div class="panel-head"><div><h3>Needs action</h3><p class="muted">Open the next inspection to complete or verify it.</p></div>${active.length?'<button class="primary" id="inspection-start-next">Start next inspection</button>':''}</div>
      ${active.length ? inspectionRunTable(active) : '<div class="empty-action"><strong>No inspections need action right now.</strong></div>'}
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Inspection history</h3><p class="muted">All generated inspection runs, including completed and verified records.</p></div></div>${inspectionRunTable(runs)}</section>
    ${can('inspections.manage') ? `<details class="setup-details"><summary>Checklist & schedule setup</summary><div class="setup-details-body">
      <div class="button-row"><button class="secondary" id="inspection-generate">Generate scheduled runs</button><button class="secondary" id="inspection-new-template">Create checklist</button></div>
      <div class="two-col">
        <section class="panel"><div class="panel-head"><div><h3>Checklists</h3><p class="muted">Reusable inspection questions.</p></div></div>${(data.templates || []).length ? `<div class="task-list">${data.templates.map((t) => `<div class="task-row static-row"><div class="task-row-main"><strong>${escapeHtml(t.name)}</strong><span>${escapeHtml(t.category)} · ${escapeHtml(t.facilityName || 'Any facility')}</span></div><div class="task-row-meta">${t.active ? '<span class="badge green">Active</span>' : '<span class="badge">Inactive</span>'}${t.requiresVerification ? '<span class="badge">Verification</span>' : ''}</div></div>`).join('')}</div>` : '<div class="empty">No checklists yet. Create one before scheduling recurring inspections.</div>'}</section>
        <section class="panel"><div class="panel-head"><div><h3>Schedules</h3><p class="muted">When each checklist should create a field inspection.</p></div></div>${inspectionScheduleTable(data.schedules || [])}</section>
      </div>
    </div></details>` : ''}`);
  document.querySelector('[data-go-safety-work]')?.addEventListener('click', () => loadPage('safety-work'));
  document.querySelector('#inspection-start-next')?.addEventListener('click', startNextInspection);
  document.querySelector('#inspection-new-template')?.addEventListener('click', openInspectionTemplateCreateModal);
  document.querySelector('#inspection-new-schedule')?.addEventListener('click', openInspectionScheduleCreateModal);
  document.querySelector('#inspection-generate')?.addEventListener('click', async () => {
    try { const r=await api('/api/inspections/generate',{method:'POST',body:JSON.stringify({horizonDays:90})}); state.data.inspections=await api('/api/inspections'); render(); setFlash('success',r.created?`${r.created} inspection run${r.created===1?'':'s'} generated.`:'Inspection schedule is current.'); }
    catch(err){ setFlash('error',err.message); }
  });
  bindInspectionRows();
}


function openInspectionTemplateCreateModal() {
  state.modal={type:'inspection-template-create'};
  render();
  const form=document.querySelector('#inspection-template-form');
  form?.addEventListener('submit',async(event)=>{
    event.preventDefault(); const fd=new FormData(form); const lines=String(fd.get('items')||'').split(/\r?\n/).map((x)=>x.trim()).filter(Boolean);
    if(!lines.length){ document.querySelector('#modal-error').innerHTML='<div class="alert error">Enter at least one checklist item.</div>'; return; }
    const button=form.querySelector('button[type="submit"]'); button.disabled=true;
    try {
      await api('/api/inspections/templates',{method:'POST',body:JSON.stringify({name:fd.get('name'),description:fd.get('description'),category:fd.get('category'),facilityId:fd.get('facilityId')||null,requiresVerification:fd.get('requiresVerification')==='on',sections:[{title:fd.get('sectionTitle')||'General',instructions:fd.get('sectionInstructions')||'',items:lines.map((prompt)=>({prompt,defaultPriority:fd.get('defaultPriority')||'MEDIUM'}))}]})});
      state.modal=null; state.data.inspections=await api('/api/inspections'); render(); setFlash('success','Inspection template created.');
    } catch(err){ document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled=false; }
  });
}

function openInspectionScheduleCreateModal() {
  state.modal={type:'inspection-schedule-create'};
  render();
  const form=document.querySelector('#inspection-schedule-form');
  form?.addEventListener('submit',async(event)=>{
    event.preventDefault(); const fd=new FormData(form); const button=form.querySelector('button[type="submit"]'); button.disabled=true;
    try {
      const result=await api('/api/inspections/schedules',{method:'POST',body:JSON.stringify({templateId:fd.get('templateId'),facilityId:fd.get('facilityId'),assignedToUserId:fd.get('assignedToUserId')||null,recurrenceType:fd.get('recurrenceType'),recurrenceInterval:Number(fd.get('recurrenceInterval')||1),nextDueDate:fd.get('nextDueDate')})});
      state.modal=null; state.data.inspections=await api('/api/inspections'); render(); setFlash('success',result.generated?`Inspection schedule created and ${result.generated} run${result.generated===1?'':'s'} generated.`:'Inspection schedule created.');
    } catch(err){ document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled=false; }
  });
}

function bindInspectionRows() {
  document.querySelectorAll('[data-open-inspection]').forEach((row) => row.addEventListener('click', () => openInspectionRunModal(row.dataset.openInspection)));
}

async function openInspectionRunModal(runId) {
  try {
    const detail=await api(`/api/inspections/runs/${encodeURIComponent(runId)}`);
    state.modal={type:'inspection-run',detail};
    render();
    bindInspectionRunActions(runId);
  } catch(err){ setFlash('error',err.message); }
}

function collectInspectionResponses() {
  return [...document.querySelectorAll('[data-inspection-item]')].map((row) => ({
    itemId: row.dataset.inspectionItem,
    result: row.querySelector('[name="result"]')?.value || null,
    notes: row.querySelector('[name="notes"]')?.value || '',
    priority: row.querySelector('[name="priority"]')?.value || 'MEDIUM'
  }));
}

function bindInspectionRunActions(runId) {
  document.querySelectorAll('[data-inspection-save]').forEach((button) => button.addEventListener('click', async () => {
    const status=button.dataset.inspectionSave;
    button.disabled=true;
    try {
      await api(`/api/inspections/runs/${encodeURIComponent(runId)}`,{method:'PATCH',body:JSON.stringify({status,responses:collectInspectionResponses(),notes:document.querySelector('#inspection-run-notes')?.value||''})});
      state.data.inspections=await api('/api/inspections');
      await openInspectionRunModal(runId);
      setFlash('success',status==='SUBMITTED'?'Inspection submitted for verification.':'Inspection progress saved.');
    } catch(err){ document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled=false; }
  }));
  document.querySelector('#inspection-verify-form')?.addEventListener('submit', async (event) => {
    event.preventDefault(); const button=event.currentTarget.querySelector('button[type="submit"]'); button.disabled=true;
    try { const fd=new FormData(event.currentTarget); await api(`/api/inspections/runs/${encodeURIComponent(runId)}`,{method:'PATCH',body:JSON.stringify({status:'VERIFIED',verificationNotes:fd.get('verificationNotes')||''})}); state.data.inspections=await api('/api/inspections'); state.modal=null; render(); setFlash('success','Inspection verified.'); }
    catch(err){ document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled=false; }
  });
  document.querySelectorAll('[data-inspection-upload]').forEach((form) => form.addEventListener('submit', async (event) => {
    event.preventDefault(); const responseId=form.dataset.inspectionUpload; const fd=new FormData(form); const file=fd.get('file'); if(!file?.size)return; const button=form.querySelector('button[type="submit"]'); button.disabled=true;
    try { const upload=new FormData(); upload.set('file',file); await api(`/api/inspection-responses/${encodeURIComponent(responseId)}/attachments`,{method:'POST',body:upload}); await openInspectionRunModal(runId); }
    catch(err){ document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled=false; }
  }));
  document.querySelectorAll('[data-open-inspection-corrective]').forEach((button)=>button.addEventListener('click',async()=>{ const id=button.dataset.openInspectionCorrective; state.modal=null; await loadPage('corrective'); await openCorrectiveDetailModal(id); }));
}

function incidentStatusBadge(status) {
  const cls = status === 'CLOSED' ? 'green' : status === 'RECORDABILITY_REVIEW' ? 'amber' : '';
  return `<span class="badge ${cls}">${escapeHtml(INCIDENT_STATUS_LABELS[status] || status)}</span>`;
}

function recordabilityBadge(status) {
  const cls = status === 'RECORDABLE' ? 'red' : status === 'NOT_RECORDABLE' ? 'green' : 'amber';
  return `<span class="badge ${cls}">${escapeHtml(RECORDABILITY_LABELS[status] || status)}</span>`;
}

function severeReportingBadge(status, deadlinePassed = false) {
  if (status === 'PENDING_REVIEW') return `<span class="badge ${deadlinePassed ? 'red' : 'amber'}">${deadlinePassed ? 'Severe-event deadline passed' : 'Severe-event review'}</span>`;
  const cls = status === 'REPORTED' ? 'green' : status === 'NOT_REPORTABLE' ? '' : '';
  return `<span class="badge ${cls}">${escapeHtml(SEVERE_REPORTING_LABELS[status] || status)}</span>`;
}

function toDateTimeLocal(value) {
  if (!value) return '';
  const d = new Date(value); if (Number.isNaN(d.getTime())) return '';
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0,16);
}

function incidentFacilityOptions(selected='') {
  return `<option value="">Select facility</option>${(state.data.facilities||[]).filter((f)=>f.active!==0).map((f)=>`<option value="${escapeHtml(f.id)}" ${f.id===selected?'selected':''}>${escapeHtml(f.name)}</option>`).join('')}`;
}

function incidentAssigneeOptions(selected='') {
  return `<option value="">Unassigned</option>${(state.data.incidentAssignees||[]).map((p)=>`<option value="${escapeHtml(p.userId)}" ${p.userId===selected?'selected':''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}`;
}

function assetStatusBadge(status) {
  const cls = status === 'ACTIVE' ? 'green' : status === 'OUT_OF_SERVICE' ? 'red' : '';
  return `<span class="badge ${cls}">${escapeHtml(ASSET_STATUS_LABELS[status] || status)}</span>`;
}

function assetTypeOptions(selected='OTHER') {
  return Object.entries(ASSET_TYPE_LABELS).map(([v,l])=>`<option value="${v}" ${v===selected?'selected':''}>${escapeHtml(l)}</option>`).join('');
}
function assetStatusOptions(selected='ACTIVE') {
  return Object.entries(ASSET_STATUS_LABELS).map(([v,l])=>`<option value="${v}" ${v===selected?'selected':''}>${escapeHtml(l)}</option>`).join('');
}
function assetFacilityOptions(selected='') {
  return (state.data.facilities||[]).map((f)=>`<option value="${escapeHtml(f.id)}" ${f.id===selected?'selected':''}>${escapeHtml(f.name)}</option>`).join('');
}
function assetPersonOptions(selected='', includeBlank=true) {
  return `${includeBlank?'<option value="">Unassigned</option>':''}${(state.data.assetPeople||[]).map((p)=>`<option value="${escapeHtml(p.userId)}" ${p.userId===selected?'selected':''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}`;
}

function chemicalReviewBadge(status) {
  const cls = status === 'APPROVED' ? 'green' : status === 'NEEDS_ACTION' ? 'red' : 'amber';
  return `<span class="badge ${cls}">${escapeHtml(CHEMICAL_REVIEW_LABELS[status] || status)}</span>`;
}
function chemicalSignalBadge(signal) {
  const cls = signal === 'DANGER' ? 'red' : signal === 'WARNING' ? 'amber' : '';
  return `<span class="badge ${cls}">${escapeHtml(CHEMICAL_SIGNAL_LABELS[signal] || signal)}</span>`;
}
function chemicalFacilityOptions(selected='') {
  return (state.data.facilities||[]).map((f)=>`<option value="${escapeHtml(f.id)}" ${f.id===selected?'selected':''}>${escapeHtml(f.name)}</option>`).join('');
}
function chemicalCourseOptions(selected='') {
  const courses=state.data.chemicalTraining?.courses||[];
  return `<option value="">No linked course</option>${courses.filter((c)=>c.active!==false).map((c)=>`<option value="${escapeHtml(c.id)}" ${c.id===selected?'selected':''}>${escapeHtml(c.title)}</option>`).join('')}`;
}
function chemicalPersonCheckboxes(selectedIds=[]) {
  const selected=new Set(selectedIds||[]);
  return (state.data.chemicalPeople||[]).map((p)=>`<label><input type="checkbox" name="trainingTarget" value="${escapeHtml(p.userId)}" ${selected.has(p.userId)?'checked':''}/> ${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</label>`).join('');
}
function chemicalTableHtml(rows) {
  if(!rows.length) return '<div class="empty">No chemicals match this view.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Product</th><th>Facility</th><th>Signal word</th><th>SDS</th><th>HazCom review</th><th>Training</th></tr></thead><tbody>${rows.map((c)=>`<tr class="clickable-row" data-open-chemical="${escapeHtml(c.id)}"><td><strong>${escapeHtml(c.productName)}</strong><div class="muted">${escapeHtml(c.manufacturer||c.productCode||c.publicId)}</div></td><td>${escapeHtml(c.facilityName||'—')}</td><td>${chemicalSignalBadge(c.signalWord)}</td><td>${c.missingSds?'<span class="badge red">Missing</span>':`<span class="badge green">${escapeHtml(c.currentSdsRevisionLabel||'Current')}</span>`}</td><td>${chemicalReviewBadge(c.reviewStatus)}</td><td>${c.trainingRequired?`<span class="badge">${escapeHtml(c.trainingCourseTitle||'Course needed')}</span>`:'—'}</td></tr>`).join('')}</tbody></table></div>`;
}
function bindChemicalRows(){document.querySelectorAll('[data-open-chemical]').forEach((r)=>r.addEventListener('click',()=>openChemicalDetailModal(r.dataset.openChemical)));}

function jsaTemplateStatusBadge(status) {
  const cls = status === 'APPROVED' ? 'green' : status === 'ARCHIVED' ? '' : 'amber';
  return `<span class="badge ${cls}">${escapeHtml(JSA_TEMPLATE_STATUS_LABELS[status] || status)}</span>`;
}

function jsaRunStatusBadge(status) {
  const cls = status === 'COMPLETED' ? 'green' : status === 'CANCELLED' ? 'red' : status === 'ACTIVE' ? 'amber' : '';
  return `<span class="badge ${cls}">${escapeHtml(JSA_RUN_STATUS_LABELS[status] || status)}</span>`;
}

function permitStatusBadge(status, expired = false) {
  if (expired && !['CLOSED','CANCELLED'].includes(status)) return '<span class="badge red">Permit window expired</span>';
  const cls = status === 'CLOSED' ? 'green' : status === 'CANCELLED' ? 'red' : ['ACTIVE','SUSPENDED'].includes(status) ? 'amber' : '';
  return `<span class="badge ${cls}">${escapeHtml(PERMIT_STATUS_LABELS[status] || status)}</span>`;
}

function workRiskBadge(level, score = null) {
  const cls = level === 'CRITICAL' ? 'red' : level === 'HIGH' ? 'amber' : level === 'LOW' ? 'green' : '';
  return `<span class="badge ${cls}">${escapeHtml(level || 'Unrated')}${score == null ? '' : ` · ${Number(score)}`}</span>`;
}

function workFacilityOptions(selected = '', includeBlank = false) {
  return `${includeBlank ? '<option value="">Select facility</option>' : ''}${(state.data.facilities || []).filter((f) => f.active !== 0).map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === selected ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}`;
}

function workPersonOptions(selected = '', includeBlank = true) {
  return `${includeBlank ? '<option value="">Unassigned</option>' : ''}${(state.data.workPeople || []).map((p) => `<option value="${escapeHtml(p.userId)}" ${p.userId === selected ? 'selected' : ''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}`;
}

function workPeopleChecks(selectedIds = [], name = 'workerUserId') {
  const selected = new Set(selectedIds || []);
  const people = state.data.workPeople || [];
  if (!people.length) return '<div class="muted">No assignable people are available in your accessible facilities.</div>';
  return `<div class="checkbox-stack">${people.map((p) => `<label><input type="checkbox" name="${escapeHtml(name)}" value="${escapeHtml(p.userId)}" ${selected.has(p.userId) ? 'checked' : ''}/> ${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</label>`).join('')}</div>`;
}

function permitTypeOptions(selected = 'HOT_WORK') {
  return Object.entries(PERMIT_TYPE_LABELS).map(([v,l]) => `<option value="${v}" ${v === selected ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('');
}

function permitJsaRunOptions(selected = '') {
  const runs = state.data.jsas?.runs || [];
  return `<option value="">No linked JSA/JHA</option>${runs.filter((r) => !['CANCELLED'].includes(r.status)).map((r) => `<option value="${escapeHtml(r.id)}" ${r.id === selected ? 'selected' : ''}>${escapeHtml(r.publicId)} · ${escapeHtml(r.title)} · ${escapeHtml(r.facilityName || 'Facility')} · ${escapeHtml(JSA_RUN_STATUS_LABELS[r.status] || r.status)}</option>`).join('')}`;
}

function jsaTemplateTableHtml(rows) {
  if (!rows.length) return '<div class="empty">No JSA/JHA templates are visible to you.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>JSA/JHA</th><th>Facility / area</th><th>Status</th><th>Steps</th><th>Owner</th></tr></thead><tbody>${rows.map((j) => `<tr class="clickable-row" data-open-jsa-template="${escapeHtml(j.id)}"><td><strong>${escapeHtml(j.publicId)} · ${escapeHtml(j.title)}</strong><div class="muted">Version ${j.versionNumber}</div></td><td>${escapeHtml(j.facilityName || '—')}<div class="muted">${escapeHtml(j.workArea || '')}</div></td><td>${jsaTemplateStatusBadge(j.status)}</td><td>${j.stepCount}</td><td>${escapeHtml(j.ownerName || 'Unassigned')}</td></tr>`).join('')}</tbody></table></div>`;
}

function jsaRunTableHtml(rows) {
  if (!rows.length) return '<div class="empty">No JSA/JHA work records are visible to you.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Work record</th><th>Facility / location</th><th>Scheduled</th><th>Workers</th><th>Status</th></tr></thead><tbody>${rows.map((r) => `<tr class="clickable-row" data-open-jsa-run="${escapeHtml(r.id)}"><td><strong>${escapeHtml(r.publicId)} · ${escapeHtml(r.title)}</strong><div class="muted">Template ${escapeHtml(r.templatePublicId || '')} v${r.templateVersion}</div></td><td>${escapeHtml(r.facilityName || '—')}<div class="muted">${escapeHtml(r.workLocation || '')}</div></td><td>${r.scheduledDate ? escapeHtml(formatDate(r.scheduledDate)) : '—'}</td><td>${r.workerCount}${r.unacknowledgedCount ? ` <span class="badge amber">${r.unacknowledgedCount} awaiting acknowledgment</span>` : ''}</td><td>${jsaRunStatusBadge(r.status)}</td></tr>`).join('')}</tbody></table></div>`;
}

function permitTableHtml(rows) {
  if (!rows.length) return '<div class="empty">No work permits are visible to you.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Permit</th><th>Type</th><th>Facility / location</th><th>Window</th><th>Workers</th><th>Status</th></tr></thead><tbody>${rows.map((p) => `<tr class="clickable-row" data-open-permit="${escapeHtml(p.id)}"><td><strong>${escapeHtml(p.publicId)} · ${escapeHtml(p.title)}</strong><div class="muted">${escapeHtml(p.responsibleName || 'Unassigned')}</div></td><td>${escapeHtml(p.permitType === 'OTHER' ? p.customType : (PERMIT_TYPE_LABELS[p.permitType] || p.permitType))}</td><td>${escapeHtml(p.facilityName || '—')}<div class="muted">${escapeHtml(p.workLocation || '')}</div></td><td>${p.plannedStart ? escapeHtml(formatDate(p.plannedStart,true)) : '—'}${p.plannedEnd ? `<div class="muted">to ${escapeHtml(formatDate(p.plannedEnd,true))}</div>` : ''}</td><td>${p.workerCount}${p.unacknowledgedCount ? ` <span class="badge amber">${p.unacknowledgedCount} unacknowledged</span>` : ''}</td><td>${permitStatusBadge(p.status,p.expired)}</td></tr>`).join('')}</tbody></table></div>`;
}

function bindWorkPlanningRows() {
  document.querySelectorAll('[data-open-jsa-template]').forEach((row) => row.addEventListener('click', () => openJsaTemplateDetailModal(row.dataset.openJsaTemplate)));
  document.querySelectorAll('[data-open-jsa-run]').forEach((row) => row.addEventListener('click', () => openJsaRunDetailModal(row.dataset.openJsaRun)));
  document.querySelectorAll('[data-open-permit]').forEach((row) => row.addEventListener('click', () => openPermitDetailModal(row.dataset.openPermit)));
}

async function refreshWorkPlanningData() {
  const requests = [];
  if (can('jsa.view')) requests.push(api('/api/jsas').then((v) => { state.data.jsas = v; }));
  if (can('permits.view')) requests.push(api('/api/permits').then((v) => { state.data.permits = v.permits || []; }));
  await Promise.all(requests);
}

function renderWorkPlanning() {
  const templates = state.data.jsas?.templates || [];
  const runs = state.data.jsas?.runs || [];
  const permits = state.data.permits || [];
  const activeRuns = runs.filter((r)=>!['COMPLETED','CANCELLED'].includes(r.status));
  const activePermits = permits.filter((p)=>!['CLOSED','CANCELLED','REJECTED'].includes(p.status));
  shell(`
    <div class="page-head"><div><h2>High-risk work setup & history</h2><p>JSA/JHA and permit work is processed from Safety Work. Use this screen to create planning templates and review the complete record history.</p></div><div class="page-actions"><button class="secondary" data-go-safety-work>Open Safety Work</button>${can('permits.request') ? '<button class="primary" id="new-work-permit">Plan high-risk work</button>' : ''}</div></div>
    <div class="simple-workflow"><span><b>1</b> Identify hazards</span><span><b>2</b> Choose controls</span><span><b>3</b> Authorize work</span><span><b>4</b> Close the record</span></div>
    ${can('jsa.view') ? `<section class="panel"><div class="panel-head"><div><h3>JSA/JHA work needing action</h3><p class="muted">Open plans that are still being prepared, acknowledged, or performed.</p></div></div>${activeRuns.length?jsaRunTableHtml(activeRuns):'<div class="empty-action"><strong>No JSA/JHA work needs action.</strong></div>'}</section>` : ''}
    ${can('permits.view') ? `<section class="panel"><div class="panel-head"><div><h3>Permits needing action</h3><p class="muted">Review, authorize, activate, or close permits from their source record.</p></div></div>${activePermits.length?permitTableHtml(activePermits):'<div class="empty-action"><strong>No work permits need action.</strong></div>'}</section>` : ''}
    <details class="setup-details"><summary>Templates & complete history</summary><div class="setup-details-body">
      ${can('jsa.manage')?'<div class="button-row"><button class="secondary" id="new-jsa-template">Create JSA/JHA template</button></div>':''}
      ${can('jsa.view') ? `<section class="panel"><div class="panel-head"><h3>JSA/JHA templates</h3></div>${jsaTemplateTableHtml(templates)}</section><section class="panel"><div class="panel-head"><h3>All JSA/JHA work records</h3></div>${jsaRunTableHtml(runs)}</section>` : ''}
      ${can('permits.view') ? `<section class="panel"><div class="panel-head"><h3>All work permits</h3></div>${permitTableHtml(permits)}</section>` : ''}
    </div></details>`);
  document.querySelector('[data-go-safety-work]')?.addEventListener('click',()=>loadPage('safety-work'));
  document.querySelector('#new-jsa-template')?.addEventListener('click',openJsaTemplateCreateModal);
  document.querySelector('#new-work-permit')?.addEventListener('click',openPermitCreateModal);
  bindWorkPlanningRows();
}

function openJsaTemplateCreateModal() {
  state.modal = { type: 'jsa-template-create' };
  render();
  document.querySelector('#jsa-template-create-form')?.addEventListener('submit', async (event) => {
    event.preventDefault(); const fd = new FormData(event.currentTarget); const button = event.currentTarget.querySelector('button[type="submit"]'); button.disabled = true;
    try {
      const result = await api('/api/jsas/templates',{method:'POST',body:JSON.stringify({facilityId:fd.get('facilityId'),title:fd.get('title'),workArea:fd.get('workArea'),description:fd.get('description'),ownerUserId:fd.get('ownerUserId')||null})});
      await refreshWorkPlanningData(); await openJsaTemplateDetailModal(result.template.id); setFlash('success','JSA/JHA template created. Add the work steps, hazards, and controls before approval.');
    } catch (err) { document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; button.disabled = false; }
  });
}

async function openJsaTemplateDetailModal(id) {
  try { const detail = await api(`/api/jsas/templates/${encodeURIComponent(id)}`); state.modal = {type:'jsa-template-detail',detail}; render(); bindJsaTemplateDetailActions(id); }
  catch (err) { setFlash('error',err.message); }
}

function bindJsaTemplateDetailActions(id) {
  document.querySelector('#jsa-step-form')?.addEventListener('submit',async(event)=>{
    event.preventDefault(); const fd=new FormData(event.currentTarget),button=event.currentTarget.querySelector('button[type="submit"]'); button.disabled=true;
    try { await api(`/api/jsas/templates/${encodeURIComponent(id)}/steps`,{method:'POST',body:JSON.stringify({taskStep:fd.get('taskStep'),hazard:fd.get('hazard'),severity:Number(fd.get('severity')),likelihood:Number(fd.get('likelihood')),exposure:Number(fd.get('exposure')),controls:fd.get('controls'),ppe:fd.get('ppe')})}); await refreshWorkPlanningData(); await openJsaTemplateDetailModal(id); }
    catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}
  });
  document.querySelector('#approve-jsa-template')?.addEventListener('click',async(e)=>{e.currentTarget.disabled=true;try{await api(`/api/jsas/templates/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'APPROVED'})});await refreshWorkPlanningData();await openJsaTemplateDetailModal(id);setFlash('success','JSA/JHA template approved and locked.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;e.currentTarget.disabled=false;}});
  document.querySelector('#jsa-run-create-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget),button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;try{const result=await api(`/api/jsas/templates/${encodeURIComponent(id)}/runs`,{method:'POST',body:JSON.stringify({scheduledDate:fd.get('scheduledDate'),workLocation:fd.get('workLocation'),workDescription:fd.get('workDescription'),supervisorUserId:fd.get('supervisorUserId')||null,workerUserIds:fd.getAll('workerUserId')})});await refreshWorkPlanningData();await openJsaRunDetailModal(result.run.id);setFlash('success','JSA/JHA work record created. Assigned workers must acknowledge it before it can be marked Ready.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}});
}

async function openJsaRunDetailModal(id) {
  try { const detail=await api(`/api/jsas/runs/${encodeURIComponent(id)}`);state.modal={type:'jsa-run-detail',detail};render();bindJsaRunDetailActions(id); }
  catch(err){setFlash('error',err.message);}
}

function bindJsaRunDetailActions(id) {
  document.querySelector('#jsa-run-edit-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget),button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;try{await api(`/api/jsas/runs/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({scheduledDate:fd.get('scheduledDate'),workLocation:fd.get('workLocation'),workDescription:fd.get('workDescription'),supervisorUserId:fd.get('supervisorUserId')||null})});await refreshWorkPlanningData();await openJsaRunDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}});
  document.querySelector('#jsa-workers-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget),button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;try{await api(`/api/jsas/runs/${encodeURIComponent(id)}/workers`,{method:'PUT',body:JSON.stringify({userIds:fd.getAll('workerUserId')})});await refreshWorkPlanningData();await openJsaRunDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}});
  document.querySelector('#ack-jsa-run')?.addEventListener('click',async(e)=>{e.currentTarget.disabled=true;try{await api(`/api/jsas/runs/${encodeURIComponent(id)}/acknowledge`,{method:'POST',body:JSON.stringify({})});await refreshWorkPlanningData();await openJsaRunDetailModal(id);setFlash('success','JSA/JHA acknowledgment recorded.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;e.currentTarget.disabled=false;}});
  document.querySelectorAll('[data-jsa-run-status]').forEach((button)=>button.addEventListener('click',async()=>{button.disabled=true;try{await api(`/api/jsas/runs/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:button.dataset.jsaRunStatus})});await refreshWorkPlanningData();await openJsaRunDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}}));
}

function openPermitCreateModal() {
  state.modal={type:'permit-create'};render();
  document.querySelector('#permit-create-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget),button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;try{const result=await api('/api/permits',{method:'POST',body:JSON.stringify({facilityId:fd.get('facilityId'),permitType:fd.get('permitType'),customType:fd.get('customType'),title:fd.get('title'),description:fd.get('description'),workLocation:fd.get('workLocation'),hazards:fd.get('hazards'),controls:fd.get('controls'),ppe:fd.get('ppe'),responsibleUserId:fd.get('responsibleUserId')||null,plannedStart:fd.get('plannedStart')||null,plannedEnd:fd.get('plannedEnd')||null,jsaRequired:fd.get('jsaRequired')==='on',jsaRunId:fd.get('jsaRunId')||null})});await refreshWorkPlanningData();await openPermitDetailModal(result.permit.id);setFlash('success','Work permit requested. Complete the pre-work controls before authorization.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}});
}

async function openPermitDetailModal(id) {
  try { const detail=await api(`/api/permits/${encodeURIComponent(id)}`);state.modal={type:'permit-detail',detail};render();bindPermitDetailActions(id); }
  catch(err){setFlash('error',err.message);}
}

function bindPermitDetailActions(id) {
  document.querySelector('#permit-checklist-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget),items=(state.modal?.detail?.checklist||[]).map((c)=>({id:c.id,response:fd.get(`response-${c.id}`)||'PENDING',notes:fd.get(`notes-${c.id}`)||''}));const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;try{await api(`/api/permits/${encodeURIComponent(id)}/checklist`,{method:'PUT',body:JSON.stringify({items})});await refreshWorkPlanningData();await openPermitDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}});
  document.querySelector('#permit-workers-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget),workers=fd.getAll('permitWorker').map((userId)=>({userId,workerRole:'WORKER'}));const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;try{await api(`/api/permits/${encodeURIComponent(id)}/workers`,{method:'PUT',body:JSON.stringify({workers})});await refreshWorkPlanningData();await openPermitDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}});
  document.querySelector('#ack-work-permit')?.addEventListener('click',async(e)=>{e.currentTarget.disabled=true;try{await api(`/api/permits/${encodeURIComponent(id)}/acknowledge`,{method:'POST',body:JSON.stringify({})});await refreshWorkPlanningData();await openPermitDetailModal(id);setFlash('success','Permit acknowledgment recorded.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;e.currentTarget.disabled=false;}});
  document.querySelectorAll('[data-permit-status]').forEach((button)=>button.addEventListener('click',async()=>{button.disabled=true;try{await api(`/api/permits/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:button.dataset.permitStatus})});await refreshWorkPlanningData();await openPermitDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}}));
  document.querySelector('#permit-close-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget),button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;try{await api(`/api/permits/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'CLOSED',closeoutNotes:fd.get('closeoutNotes')})});await refreshWorkPlanningData();await openPermitDetailModal(id);setFlash('success','Work permit closed.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}});
  document.querySelector('#permit-measurement-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget),button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;try{await api(`/api/permits/${encodeURIComponent(id)}/measurements`,{method:'POST',body:JSON.stringify({metric:fd.get('metric'),value:Number(fd.get('value')),unit:fd.get('unit'),readingAt:fd.get('readingAt')||null,location:fd.get('location'),notes:fd.get('notes')})});await openPermitDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}});
  document.querySelector('#permit-attachment-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget),button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;try{await api(`/api/permits/${encodeURIComponent(id)}/attachments`,{method:'POST',body:fd});await openPermitDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;button.disabled=false;}});
}

function jsaTemplateCreateModalHtml() {
  return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>New JSA/JHA template</h3><p class="muted">Create a controlled job-safety analysis template for one facility.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="jsa-template-create-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid"><div class="field"><label>Facility</label><select name="facilityId" required><option value="">Select facility</option>${workFacilityOptions()}</select></div><div class="field"><label>Owner</label><select name="ownerUserId">${workPersonOptions(state.me?.user?.id || '',true)}</select></div><div class="field span-2"><label>Title</label><input name="title" maxlength="180" required placeholder="Example: Replace conveyor drive motor" /></div><div class="field span-2"><label>Work area</label><input name="workArea" maxlength="300" placeholder="Line 2 / mechanical room / roof" /></div><div class="field span-2"><label>Description / scope</label><textarea name="description" rows="4" maxlength="10000"></textarea></div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button type="submit" class="primary">Create template</button></div></form></div></div>`;
}

function jsaTemplateDetailModalHtml() {
  const d=state.modal.detail,t=d.template,steps=d.steps||[];
  return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>${escapeHtml(t.publicId)} · ${escapeHtml(t.title)}</h3><p class="muted">${escapeHtml(t.facilityName || 'Facility')} · ${escapeHtml(t.workArea || 'No work area')} · version ${t.versionNumber}</p><div class="task-detail-badges">${jsaTemplateStatusBadge(t.status)}</div></div><button class="close-btn" data-close-modal>×</button></div><div class="modal-body"><div id="modal-error"></div><section class="task-section"><div class="task-summary-grid"><div><span>Owner</span><strong>${escapeHtml(t.ownerName || 'Unassigned')}</strong></div><div><span>Approved by</span><strong>${escapeHtml(t.approvedByName || 'Not approved')}</strong></div><div><span>Steps</span><strong>${steps.length}</strong></div><div><span>Work area</span><strong>${escapeHtml(t.workArea || '—')}</strong></div></div>${t.description?`<div class="task-description">${escapeHtml(t.description)}</div>`:''}</section><section class="task-section"><h4>Task / hazard / control steps</h4>${steps.length?`<div class="table-wrap"><table><thead><tr><th>#</th><th>Task step</th><th>Hazard</th><th>Risk</th><th>Controls / PPE</th></tr></thead><tbody>${steps.map((s)=>`<tr><td>${s.sequenceNumber}</td><td>${escapeHtml(s.taskStep)}</td><td>${escapeHtml(s.hazard)}</td><td>${workRiskBadge(s.riskLevel,s.riskScore)}<div class="muted">S${s.severity} × L${s.likelihood} × E${s.exposure}</div></td><td>${escapeHtml(s.controls)}${s.ppe?`<div class="muted">PPE: ${escapeHtml(s.ppe)}</div>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty compact">No steps yet.</div>'}${t.status==='DRAFT'&&can('jsa.manage')?`<form id="jsa-step-form"><div class="form-grid"><div class="field"><label>Task step</label><textarea name="taskStep" rows="2" required></textarea></div><div class="field"><label>Hazard</label><textarea name="hazard" rows="2" required></textarea></div><div class="field"><label>Severity (1–5)</label><input name="severity" type="number" min="1" max="5" value="3" required /></div><div class="field"><label>Likelihood (1–5)</label><input name="likelihood" type="number" min="1" max="5" value="3" required /></div><div class="field"><label>Exposure (1–5)</label><input name="exposure" type="number" min="1" max="5" value="2" required /></div><div class="field span-2"><label>Controls</label><textarea name="controls" rows="3" required></textarea></div><div class="field span-2"><label>PPE</label><input name="ppe" maxlength="2000" /></div></div><button class="secondary" type="submit">Add JSA step</button></form>`:''}</section>${t.status==='DRAFT'&&can('jsa.approve')?`<section class="task-section"><h4>Template approval</h4><p class="muted">Approval locks the template and its current steps. Use a new draft for later revisions.</p><button type="button" class="primary" id="approve-jsa-template" ${steps.length?'':'disabled'}>Approve and lock template</button></section>`:''}${t.status==='APPROVED'&&can('jsa.manage')?`<section class="task-section"><h4>Create a work record from this template</h4><form id="jsa-run-create-form"><div class="form-grid"><div class="field"><label>Scheduled date</label><input name="scheduledDate" type="date" required /></div><div class="field"><label>Supervisor / lead</label><select name="supervisorUserId">${workPersonOptions(state.me?.user?.id || '',true)}</select></div><div class="field span-2"><label>Work location</label><input name="workLocation" value="${escapeHtml(t.workArea || '')}" maxlength="500" /></div><div class="field span-2"><label>Work-specific description</label><textarea name="workDescription" rows="3" maxlength="10000"></textarea></div><div class="field span-2"><label>Workers who must acknowledge before work is Ready</label>${workPeopleChecks([],'workerUserId')}</div></div><button class="primary" type="submit">Create JSA/JHA work record</button></form></section>`:''}<section class="task-section"><h4>History</h4>${(d.events||[]).length?`<div class="timeline">${d.events.map((e)=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.',' · '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt,true))}</p></div></div>`).join('')}</div>`:'<div class="empty compact">No history yet.</div>'}</section></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div></div></div>`;
}

function jsaRunDetailModalHtml() {
  const d=state.modal.detail,r=d.run,workers=d.workers||[],me=workers.find((w)=>w.userId===state.me?.user?.id),selected=workers.map((w)=>w.userId); const next={DRAFT:['READY','CANCELLED'],READY:['ACTIVE','CANCELLED'],ACTIVE:['COMPLETED','CANCELLED'],COMPLETED:[],CANCELLED:[]}[r.status]||[];
  return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>${escapeHtml(r.publicId)} · ${escapeHtml(r.title)}</h3><p class="muted">${escapeHtml(r.facilityName||'Facility')} · ${escapeHtml(r.workLocation||'No location')} · template ${escapeHtml(r.templatePublicId||'')}</p><div class="task-detail-badges">${jsaRunStatusBadge(r.status)}${r.unacknowledgedCount?`<span class="badge amber">${r.unacknowledgedCount} acknowledgment(s) pending</span>`:''}</div></div><button class="close-btn" data-close-modal>×</button></div><div class="modal-body"><div id="modal-error"></div><section class="task-section"><div class="task-summary-grid"><div><span>Scheduled</span><strong>${r.scheduledDate?escapeHtml(formatDate(r.scheduledDate)):'—'}</strong></div><div><span>Supervisor</span><strong>${escapeHtml(r.supervisorName||'Unassigned')}</strong></div><div><span>Workers</span><strong>${r.workerCount}</strong></div><div><span>Template version</span><strong>${r.templateVersion}</strong></div></div>${r.workDescription?`<div class="task-description">${escapeHtml(r.workDescription)}</div>`:''}${r.status==='DRAFT'&&can('jsa.manage')?`<form id="jsa-run-edit-form"><div class="form-grid"><div class="field"><label>Scheduled date</label><input name="scheduledDate" type="date" value="${escapeHtml(r.scheduledDate||'')}" required /></div><div class="field"><label>Supervisor</label><select name="supervisorUserId">${workPersonOptions(r.supervisorUserId||'',true)}</select></div><div class="field span-2"><label>Work location</label><input name="workLocation" maxlength="500" value="${escapeHtml(r.workLocation||'')}" /></div><div class="field span-2"><label>Work description</label><textarea name="workDescription" rows="3">${escapeHtml(r.workDescription||'')}</textarea></div></div><button class="secondary" type="submit">Save work details</button></form>`:''}</section><section class="task-section"><h4>Hazard briefing</h4><div class="table-wrap"><table><thead><tr><th>#</th><th>Task / hazard</th><th>Risk</th><th>Controls</th></tr></thead><tbody>${(d.steps||[]).map((s)=>`<tr><td>${s.sequenceNumber}</td><td><strong>${escapeHtml(s.taskStep)}</strong><div class="muted">${escapeHtml(s.hazard)}</div></td><td>${workRiskBadge(s.riskLevel,s.riskScore)}</td><td>${escapeHtml(s.controls)}${s.ppe?`<div class="muted">PPE: ${escapeHtml(s.ppe)}</div>`:''}</td></tr>`).join('')}</tbody></table></div></section><section class="task-section"><h4>Assigned workers</h4>${workers.length?`<div class="table-wrap"><table><thead><tr><th>Person</th><th>Role</th><th>Acknowledgment</th></tr></thead><tbody>${workers.map((w)=>`<tr><td>${escapeHtml(w.userName)}<div class="muted">${escapeHtml(w.userEmail)}</div></td><td>${escapeHtml(w.roleLabel||'WORKER')}</td><td>${w.acknowledgedAt?`<span class="badge green">Acknowledged ${escapeHtml(formatDate(w.acknowledgedAt,true))}</span>`:'<span class="badge amber">Pending</span>'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty compact">No workers assigned.</div>'}${r.status==='DRAFT'&&can('jsa.manage')?`<form id="jsa-workers-form"><div class="field"><label>Worker assignments</label>${workPeopleChecks(selected,'workerUserId')}</div><button class="secondary" type="submit">Save assigned workers</button></form>`:''}${me&&!me.acknowledgedAt&&can('jsa.acknowledge')&&!['COMPLETED','CANCELLED'].includes(r.status)?`<div class="alert info">You are assigned to this JSA/JHA. Confirm only after reviewing the work scope, hazards, and controls.</div><button class="primary" id="ack-jsa-run">Acknowledge JSA/JHA</button>`:''}</section>${can('jsa.manage')&&next.length?`<section class="task-section"><h4>Work lifecycle</h4><div class="button-row">${next.map((st)=>`<button type="button" class="${st==='CANCELLED'?'secondary':'primary'}" data-jsa-run-status="${st}">${st==='READY'?'Mark Ready':st==='ACTIVE'?'Start work':st==='COMPLETED'?'Complete work':'Cancel work record'}</button>`).join('')}</div></section>`:''}<section class="task-section"><h4>History</h4>${(d.events||[]).length?`<div class="timeline">${d.events.map((e)=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.',' · '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt,true))}</p></div></div>`).join('')}</div>`:'<div class="empty compact">No history yet.</div>'}</section></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div></div></div>`;
}

function permitCreateModalHtml() {
  const tomorrow=new Date(Date.now()+86400000);const local=new Date(tomorrow.getTime()-tomorrow.getTimezoneOffset()*60000).toISOString().slice(0,16);const end=new Date(tomorrow.getTime()+2*3600000-tomorrow.getTimezoneOffset()*60000).toISOString().slice(0,16);
  return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>Request work permit</h3><p class="muted">Create a controlled permit request. Approval and activation are separate steps.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="permit-create-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid"><div class="field"><label>Facility</label><select name="facilityId" required><option value="">Select facility</option>${workFacilityOptions()}</select></div><div class="field"><label>Permit type</label><select name="permitType">${permitTypeOptions()}</select></div><div class="field"><label>Other permit type</label><input name="customType" maxlength="120" placeholder="Required only when Other is selected" /></div><div class="field"><label>Responsible person</label><select name="responsibleUserId">${workPersonOptions(state.me?.user?.id||'',true)}</select></div><div class="field span-2"><label>Permit title</label><input name="title" maxlength="180" required /></div><div class="field span-2"><label>Work location</label><input name="workLocation" maxlength="500" /></div><div class="field span-2"><label>Description / scope</label><textarea name="description" rows="3"></textarea></div><div class="field"><label>Planned start</label><input name="plannedStart" type="datetime-local" value="${local}" /></div><div class="field"><label>Planned end</label><input name="plannedEnd" type="datetime-local" value="${end}" /></div><div class="field span-2"><label>Linked JSA/JHA work record</label><select name="jsaRunId">${permitJsaRunOptions()}</select></div><div class="field span-2 checkbox-stack"><label><input type="checkbox" name="jsaRequired" checked /> Require a linked JSA/JHA that is Ready, Active, or Completed before permit authorization</label></div><div class="field span-2"><label>Hazards</label><textarea name="hazards" rows="3"></textarea></div><div class="field span-2"><label>Controls</label><textarea name="controls" rows="3"></textarea></div><div class="field span-2"><label>PPE</label><textarea name="ppe" rows="2"></textarea></div></div><div class="alert info">The built-in checklist is a starting workflow only. The organization is responsible for tailoring permit conditions, legal thresholds, qualified-person requirements, and site-specific controls.</div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button type="submit" class="primary">Request permit</button></div></form></div></div>`;
}

function permitDetailModalHtml() {
  const d=state.modal.detail,p=d.permit,workers=d.workers||[],checks=d.checklist||[],me=workers.find((w)=>w.userId===state.me?.user?.id),editable=['REQUESTED','UNDER_REVIEW'].includes(p.status),workAllowed=can('permits.work')&&(can('permits.manage')||Boolean(me))&&!['CLOSED','CANCELLED'].includes(p.status);const selected=workers.map((w)=>w.userId);
  const statusButtons=[]; if(can('permits.manage')){if(p.status==='REQUESTED')statusButtons.push(['UNDER_REVIEW','Submit for review','primary'],['CANCELLED','Cancel permit','secondary']);if(p.status==='UNDER_REVIEW'){if(can('permits.approve'))statusButtons.push(['APPROVED','Approve permit','primary']);statusButtons.push(['CANCELLED','Cancel permit','secondary']);}if(p.status==='APPROVED')statusButtons.push(['ACTIVE','Activate permit','primary'],['CANCELLED','Cancel permit','secondary']);if(p.status==='ACTIVE')statusButtons.push(['SUSPENDED','Suspend permit','secondary']);if(p.status==='SUSPENDED')statusButtons.push(['ACTIVE','Reactivate permit','primary'],['CANCELLED','Cancel permit','secondary']);}
  return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>${escapeHtml(p.publicId)} · ${escapeHtml(p.title)}</h3><p class="muted">${escapeHtml(p.facilityName||'Facility')} · ${escapeHtml(p.permitType==='OTHER'?p.customType:(PERMIT_TYPE_LABELS[p.permitType]||p.permitType))} · ${escapeHtml(p.workLocation||'No location')}</p><div class="task-detail-badges">${permitStatusBadge(p.status,p.expired)}${p.blockedChecklistCount?`<span class="badge red">${p.blockedChecklistCount} blocking checklist item(s)</span>`:''}${p.unacknowledgedCount?`<span class="badge amber">${p.unacknowledgedCount} acknowledgment(s) pending</span>`:''}</div></div><button class="close-btn" data-close-modal>×</button></div><div class="modal-body"><div id="modal-error"></div><section class="task-section"><div class="task-summary-grid"><div><span>Responsible person</span><strong>${escapeHtml(p.responsibleName||'Unassigned')}</strong></div><div><span>Requested by</span><strong>${escapeHtml(p.requestedByName||'—')}</strong></div><div><span>Planned start</span><strong>${p.plannedStart?escapeHtml(formatDate(p.plannedStart,true)):'—'}</strong></div><div><span>Planned end</span><strong>${p.plannedEnd?escapeHtml(formatDate(p.plannedEnd,true)):'—'}</strong></div><div><span>Linked JSA/JHA</span><strong>${escapeHtml(p.jsaRunPublicId||'None')}</strong></div><div><span>JSA/JHA state</span><strong>${escapeHtml(p.jsaRunStatus?JSA_RUN_STATUS_LABELS[p.jsaRunStatus]||p.jsaRunStatus:(p.jsaRequired?'Required':'Not required'))}</strong></div></div>${p.description?`<div class="task-description">${escapeHtml(p.description)}</div>`:''}<div class="two-col"><div><h4>Hazards</h4><p>${escapeHtml(p.hazards||'Not recorded')}</p><h4>Controls</h4><p>${escapeHtml(p.controls||'Not recorded')}</p></div><div><h4>PPE</h4><p>${escapeHtml(p.ppe||'Not recorded')}</p><h4>Authorization</h4><p class="muted">${p.reviewedByName?`Reviewed by ${escapeHtml(p.reviewedByName)}${p.reviewedAt?` · ${escapeHtml(formatDate(p.reviewedAt,true))}`:''}`:'Not yet reviewed'}<br/>${p.approvedByName?`Approved by ${escapeHtml(p.approvedByName)}${p.approvedAt?` · ${escapeHtml(formatDate(p.approvedAt,true))}`:''}`:'Not yet approved'}</p></div></div></section><section class="task-section"><h4>Pre-work checklist</h4>${checks.length?`<form id="permit-checklist-form"><div class="table-wrap"><table><thead><tr><th>Requirement</th><th>Response</th><th>Notes</th></tr></thead><tbody>${checks.map((c)=>`<tr><td>${escapeHtml(c.prompt)}${c.required?' <span class="badge">Required</span>':''}</td><td>${editable&&can('permits.manage')?`<select name="response-${escapeHtml(c.id)}"><option value="PENDING" ${c.response==='PENDING'?'selected':''}>Pending</option><option value="YES" ${c.response==='YES'?'selected':''}>Yes</option><option value="NO" ${c.response==='NO'?'selected':''}>No</option><option value="NA" ${c.response==='NA'?'selected':''}>N/A</option></select>`:`<span class="badge ${c.response==='NO'?'red':c.response==='YES'?'green':'amber'}">${escapeHtml(c.response)}</span>`}</td><td>${editable&&can('permits.manage')?`<input name="notes-${escapeHtml(c.id)}" maxlength="3000" value="${escapeHtml(c.notes||'')}" />`:escapeHtml(c.notes||'—')}</td></tr>`).join('')}</tbody></table></div>${editable&&can('permits.manage')?'<button class="secondary" type="submit">Save checklist</button>':''}</form>`:'<div class="empty compact">No checklist items.</div>'}</section><section class="task-section"><h4>Workers and acknowledgment</h4>${workers.length?`<div class="table-wrap"><table><thead><tr><th>Person</th><th>Permit role</th><th>Acknowledgment</th></tr></thead><tbody>${workers.map((w)=>`<tr><td>${escapeHtml(w.userName)}</td><td>${escapeHtml(PERMIT_WORKER_ROLE_LABELS[w.workerRole]||w.workerRole)}</td><td>${w.acknowledgedAt?`<span class="badge green">Acknowledged ${escapeHtml(formatDate(w.acknowledgedAt,true))}</span>`:'<span class="badge amber">Pending</span>'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty compact">No workers assigned.</div>'}${editable&&can('permits.manage')?`<form id="permit-workers-form"><div class="field"><label>Assigned workers</label>${workPeopleChecks(selected,'permitWorker')}</div><p class="muted">The responsible person is always retained automatically. Specialized permit roles can be stored through the API and are displayed above.</p><button class="secondary" type="submit">Save workers</button></form>`:''}${me&&!me.acknowledgedAt&&can('permits.acknowledge')&&!['CLOSED','CANCELLED'].includes(p.status)?`<div class="alert info">Acknowledge only after reviewing the permit scope, hazards, controls, checklist, and your responsibilities.</div><button class="primary" id="ack-work-permit">Acknowledge work permit</button>`:''}</section>${statusButtons.length?`<section class="task-section"><h4>Authorization / permit state</h4><div class="button-row">${statusButtons.map(([st,label,cls])=>`<button type="button" class="${cls}" data-permit-status="${st}">${escapeHtml(label)}</button>`).join('')}</div><p class="muted">Approval checks the completed pre-work checklist and required JSA/JHA state. Activation additionally requires all assigned workers to acknowledge the permit.</p></section>`:''}${['ACTIVE','SUSPENDED'].includes(p.status)&&can('permits.manage')?`<section class="task-section"><h4>Permit closeout</h4><form id="permit-close-form"><div class="field"><label>Closeout notes</label><textarea name="closeoutNotes" rows="3" maxlength="5000" required>${escapeHtml(p.closeoutNotes||'')}</textarea></div><button class="primary" type="submit">Close permit</button></form></section>`:''}${workAllowed?`<section class="task-section"><h4>Field measurements</h4><p class="muted">Measurements are recorded as evidence only. The platform does not decide whether a reading meets a legal or technical threshold.</p><form id="permit-measurement-form"><div class="form-grid"><div class="field"><label>Measurement</label><input name="metric" required placeholder="Oxygen / LEL / voltage / pressure" /></div><div class="field"><label>Value</label><input name="value" type="number" step="any" required /></div><div class="field"><label>Unit</label><input name="unit" required placeholder="% / ppm / V / psi" /></div><div class="field"><label>Reading time</label><input name="readingAt" type="datetime-local" /></div><div class="field"><label>Location</label><input name="location" maxlength="300" /></div><div class="field span-2"><label>Notes</label><input name="notes" maxlength="2000" /></div></div><button class="secondary" type="submit">Record measurement</button></form></section><section class="task-section"><h4>Permit evidence</h4><form id="permit-attachment-form" class="inline-upload"><select name="attachmentType">${Object.entries(PERMIT_ATTACHMENT_TYPE_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select><input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp,text/plain" required/><button class="secondary" type="submit">Upload file</button></form></section>`:''}<section class="task-section"><h4>Recorded measurements</h4>${(d.measurements||[]).length?`<div class="table-wrap"><table><thead><tr><th>Metric</th><th>Reading</th><th>Location</th><th>By / time</th></tr></thead><tbody>${d.measurements.map((m)=>`<tr><td>${escapeHtml(m.metric)}</td><td><strong>${escapeHtml(m.value)} ${escapeHtml(m.unit)}</strong></td><td>${escapeHtml(m.location||'—')}<div class="muted">${escapeHtml(m.notes||'')}</div></td><td>${escapeHtml(m.recordedByName)}<div class="muted">${escapeHtml(formatDate(m.readingAt,true))}</div></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty compact">No field measurements recorded.</div>'}</section><section class="task-section"><h4>Attachments</h4>${(d.attachments||[]).length?`<div class="attachment-list">${d.attachments.map((a)=>`<a class="attachment-item" href="${escapeHtml(a.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(a.fileName)}</strong><span>${escapeHtml(PERMIT_ATTACHMENT_TYPE_LABELS[a.attachmentType]||a.attachmentType)} · ${Math.max(1,Math.round(a.sizeBytes/1024))} KB</span></a>`).join('')}</div>`:'<div class="empty compact">No permit files uploaded.</div>'}</section><section class="task-section"><h4>History</h4>${(d.events||[]).length?`<div class="timeline">${d.events.map((e)=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.',' · '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt,true))}</p></div></div>`).join('')}</div>`:'<div class="empty compact">No history yet.</div>'}</section></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div></div></div>`;
}

function renderChemicals() {
  const chemicals=state.data.chemicals||[];
  const active=chemicals.filter(c=>c.status==='ACTIVE').length;
  const review=chemicals.filter(c=>c.status==='ACTIVE'&&c.reviewStatus!=='APPROVED').length;
  const missing=chemicals.filter(c=>c.status==='ACTIVE'&&c.missingSds).length;
  const training=chemicals.filter(c=>c.status==='ACTIVE'&&c.trainingRequired).length;
  shell(`
    <div class="page-head"><div><h2>Chemicals & SDS</h2><p>Maintain facility chemical inventories, controlled SDS revisions, storage locations, hazard information, employee access, and review/training workflows.</p></div>${can('chemicals.manage')?'<button class="primary" id="new-chemical">Add chemical</button>':''}</div>
    <div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Active chemicals</div><div class="value">${active}</div><div class="sub">Visible facility inventory</div></div>
      <div class="stat-card"><div class="label">Reviews needed</div><div class="value ${review?'danger-text':''}">${review}</div><div class="sub">Pending review or action</div></div>
      <div class="stat-card"><div class="label">Missing SDS</div><div class="value ${missing?'danger-text':''}">${missing}</div><div class="sub">Active records without a current SDS</div></div>
      <div class="stat-card"><div class="label">Training configured</div><div class="value">${training}</div><div class="sub">Flagged for employee training</div></div>
    </div>
    <section class="panel"><div class="panel-head"><h3>Chemical inventory</h3><div class="filters"><select id="chemical-filter-status"><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="ARCHIVED">Archived</option></select><select id="chemical-filter-review"><option value="">All review states</option>${Object.entries(CHEMICAL_REVIEW_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div></div><div id="chemical-results">${chemicalTableHtml(chemicals)}</div></section>`);
  const apply=()=>{const st=document.querySelector('#chemical-filter-status')?.value||'';const rv=document.querySelector('#chemical-filter-review')?.value||'';document.querySelector('#chemical-results').innerHTML=chemicalTableHtml(chemicals.filter(c=>(!st||c.status===st)&&(!rv||c.reviewStatus===rv)));bindChemicalRows();};
  document.querySelector('#chemical-filter-status')?.addEventListener('change',apply); document.querySelector('#chemical-filter-review')?.addEventListener('change',apply); document.querySelector('#new-chemical')?.addEventListener('click',openChemicalCreateModal); bindChemicalRows();
}

function openChemicalCreateModal(){state.modal={type:'chemical-create'};render();document.querySelector('#chemical-create-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api('/api/chemicals',{method:'POST',body:JSON.stringify({facilityId:fd.get('facilityId'),productName:fd.get('productName'),manufacturer:fd.get('manufacturer'),productCode:fd.get('productCode'),casNumber:fd.get('casNumber'),physicalForm:fd.get('physicalForm'),signalWord:fd.get('signalWord'),hazardSummary:fd.get('hazardSummary'),ppeGuidance:fd.get('ppeGuidance'),storageGuidance:fd.get('storageGuidance'),firstAidGuidance:fd.get('firstAidGuidance'),spillGuidance:fd.get('spillGuidance'),trainingRequired:fd.get('trainingRequired')==='on',trainingCourseId:fd.get('trainingCourseId')||null,locationName:fd.get('locationName'),quantity:fd.get('quantity')||null,quantityUnit:fd.get('quantityUnit'),locationNotes:fd.get('locationNotes')})});state.modal=null;await loadPage('chemicals');setFlash('success','Chemical record created. Upload the current SDS and complete the HazCom review.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});}

async function openChemicalDetailModal(id){try{const detail=await api(`/api/chemicals/${encodeURIComponent(id)}`);state.modal={type:'chemical-detail',detail};render();bindChemicalDetailActions(id);window.setTimeout(()=>{const el=document.querySelector('#chemical-qr');if(el&&window.QRCode){el.innerHTML='';new QRCode(el,{text:detail.qrUrl,width:160,height:160});}},0);}catch(err){setFlash('error',err.message);}}

function bindChemicalDetailActions(id){
  document.querySelector('#chemical-edit-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/chemicals/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({facilityId:fd.get('facilityId'),productName:fd.get('productName'),manufacturer:fd.get('manufacturer'),productCode:fd.get('productCode'),casNumber:fd.get('casNumber'),physicalForm:fd.get('physicalForm'),status:fd.get('status'),signalWord:fd.get('signalWord'),hazardSummary:fd.get('hazardSummary'),ppeGuidance:fd.get('ppeGuidance'),storageGuidance:fd.get('storageGuidance'),firstAidGuidance:fd.get('firstAidGuidance'),spillGuidance:fd.get('spillGuidance'),trainingRequired:fd.get('trainingRequired')==='on',trainingCourseId:fd.get('trainingCourseId')||null})});state.data.chemicals=(await api('/api/chemicals')).chemicals;await openChemicalDetailModal(id);setFlash('success','Chemical record updated.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#chemical-review-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/chemicals/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({reviewStatus:fd.get('reviewStatus'),reviewNotes:fd.get('reviewNotes')})});state.data.chemicals=(await api('/api/chemicals')).chemicals;await openChemicalDetailModal(id);setFlash('success','HazCom review updated.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#chemical-sds-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/chemicals/${encodeURIComponent(id)}/sds`,{method:'POST',body:fd});state.data.chemicals=(await api('/api/chemicals')).chemicals;await openChemicalDetailModal(id);setFlash('success','SDS revision uploaded. HazCom review reset to Needs review.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#chemical-location-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/chemicals/${encodeURIComponent(id)}/locations`,{method:'POST',body:JSON.stringify({locationName:fd.get('locationName'),quantity:fd.get('quantity')||null,quantityUnit:fd.get('quantityUnit'),notes:fd.get('notes')})});await openChemicalDetailModal(id);setFlash('success','Chemical location added.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#chemical-hazard-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/chemicals/${encodeURIComponent(id)}/hazards`,{method:'POST',body:JSON.stringify({category:fd.get('category'),hazardCode:fd.get('hazardCode'),hazardText:fd.get('hazardText')})});await openChemicalDetailModal(id);setFlash('success','Hazard classification added.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#chemical-targets-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const ids=[...e.currentTarget.querySelectorAll('[name="trainingTarget"]:checked')].map(x=>x.value);const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/chemicals/${encodeURIComponent(id)}/training-targets`,{method:'PUT',body:JSON.stringify({userIds:ids})});await openChemicalDetailModal(id);setFlash('success','Affected employee list updated.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#chemical-training-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const r=await api(`/api/chemicals/${encodeURIComponent(id)}/training-trigger`,{method:'POST',body:JSON.stringify({dueDate:fd.get('dueDate')||null,force:fd.get('force')==='on'})});await openChemicalDetailModal(id);setFlash('success',`${r.created} training assignment${r.created===1?'':'s'} created${r.skipped?`; ${r.skipped} already-current target${r.skipped===1?'':'s'} skipped`:''}.`);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#copy-chemical-qr')?.addEventListener('click',async(e)=>{try{await navigator.clipboard.writeText(state.modal.detail.qrUrl);e.currentTarget.textContent='Copied';}catch{window.prompt('Copy chemical QR URL:',state.modal.detail.qrUrl);}});
}

function renderAssets() {
  const assets = state.data.assets || [];
  const active = assets.filter((a)=>a.status==='ACTIVE').length;
  const out = assets.filter((a)=>a.status==='OUT_OF_SERVICE').length;
  const insp = assets.filter((a)=>a.inspectionOverdue).length;
  const maint = assets.filter((a)=>a.maintenanceOverdue).length;
  shell(`
    <div class="page-head"><div><h2>Assets & equipment</h2><p>Track safety-critical equipment, operator authorization, inspection and maintenance history, QR access, and linked safety records.</p></div>${can('assets.manage')?'<button class="primary" id="new-asset">Add asset</button>':''}</div>
    <div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Active assets</div><div class="value">${active}</div><div class="sub">Currently in service</div></div>
      <div class="stat-card"><div class="label">Out of service</div><div class="value ${out?'danger-text':''}">${out}</div><div class="sub">Blocked from normal use</div></div>
      <div class="stat-card"><div class="label">Inspection overdue</div><div class="value ${insp?'danger-text':''}">${insp}</div><div class="sub">Past next inspection date</div></div>
      <div class="stat-card"><div class="label">Maintenance overdue</div><div class="value ${maint?'danger-text':''}">${maint}</div><div class="sub">Past next service date</div></div>
    </div>
    <section class="panel">
      <div class="panel-head"><h3>Equipment registry</h3><div class="filters"><select id="asset-filter-status"><option value="">All statuses</option>${Object.entries(ASSET_STATUS_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select><select id="asset-filter-type"><option value="">All asset types</option>${Object.entries(ASSET_TYPE_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div></div>
      <div id="asset-results">${assetTableHtml(assets)}</div>
    </section>`);
  const apply=()=>{const st=document.querySelector('#asset-filter-status')?.value||'';const ty=document.querySelector('#asset-filter-type')?.value||'';document.querySelector('#asset-results').innerHTML=assetTableHtml(assets.filter((a)=>(!st||a.status===st)&&(!ty||a.assetType===ty)));bindAssetRows();};
  document.querySelector('#asset-filter-status')?.addEventListener('change',apply); document.querySelector('#asset-filter-type')?.addEventListener('change',apply); document.querySelector('#new-asset')?.addEventListener('click',openAssetCreateModal); bindAssetRows();
}

function assetTableHtml(assets) {
  if (!assets.length) return '<div class="empty">No safety assets match this view.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Asset</th><th>Facility / location</th><th>Status</th><th>Next inspection</th><th>Next maintenance</th></tr></thead><tbody>${assets.map((a)=>`<tr class="clickable-row" data-open-asset="${escapeHtml(a.id)}"><td><strong>${escapeHtml(a.assetTag)} · ${escapeHtml(a.name)}</strong><div class="muted">${escapeHtml(ASSET_TYPE_LABELS[a.assetType]||a.assetType)}</div></td><td>${escapeHtml(a.facilityName||'—')}<div class="muted">${escapeHtml(a.locationText||'')}</div></td><td>${assetStatusBadge(a.status)}</td><td>${a.nextInspectionDate?`${escapeHtml(formatDate(a.nextInspectionDate))}${a.inspectionOverdue?' · <span class="danger-text">Overdue</span>':''}`:'—'}</td><td>${a.nextMaintenanceDate?`${escapeHtml(formatDate(a.nextMaintenanceDate))}${a.maintenanceOverdue?' · <span class="danger-text">Overdue</span>':''}`:'—'}</td></tr>`).join('')}</tbody></table></div>`;
}
function bindAssetRows(){document.querySelectorAll('[data-open-asset]').forEach((r)=>r.addEventListener('click',()=>openAssetDetailModal(r.dataset.openAsset)));}

function openAssetCreateModal(){state.modal={type:'asset-create'};render();document.querySelector('#asset-create-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const f=e.currentTarget,fd=new FormData(f),b=f.querySelector('button[type="submit"]');b.disabled=true;try{const payload={facilityId:fd.get('facilityId'),assetTag:fd.get('assetTag'),assetType:fd.get('assetType'),name:fd.get('name'),manufacturer:fd.get('manufacturer'),model:fd.get('model'),serialNumber:fd.get('serialNumber'),locationText:fd.get('locationText'),status:fd.get('status'),requiresAuthorization:fd.get('requiresAuthorization')==='on',inspectionIntervalDays:fd.get('inspectionIntervalDays')||null,maintenanceIntervalDays:fd.get('maintenanceIntervalDays')||null,nextInspectionDate:fd.get('nextInspectionDate')||null,nextMaintenanceDate:fd.get('nextMaintenanceDate')||null,safetyNotes:fd.get('safetyNotes')};await api('/api/assets',{method:'POST',body:JSON.stringify(payload)});state.modal=null;await loadPage('assets');setFlash('success','Safety asset created.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});}

async function openAssetDetailModal(id){try{const detail=await api(`/api/assets/${encodeURIComponent(id)}`);state.modal={type:'asset-detail',detail};render();bindAssetDetailActions(id);window.setTimeout(()=>{const el=document.querySelector('#asset-qr');if(el&&window.QRCode){el.innerHTML='';new QRCode(el,{text:detail.qrUrl,width:160,height:160});}},0);}catch(err){setFlash('error',err.message);}}

function bindAssetDetailActions(id){
  document.querySelector('#asset-edit-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/assets/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({facilityId:fd.get('facilityId'),assetTag:fd.get('assetTag'),assetType:fd.get('assetType'),name:fd.get('name'),manufacturer:fd.get('manufacturer'),model:fd.get('model'),serialNumber:fd.get('serialNumber'),locationText:fd.get('locationText'),status:fd.get('status'),requiresAuthorization:fd.get('requiresAuthorization')==='on',inspectionIntervalDays:fd.get('inspectionIntervalDays')||null,maintenanceIntervalDays:fd.get('maintenanceIntervalDays')||null,nextInspectionDate:fd.get('nextInspectionDate')||null,nextMaintenanceDate:fd.get('nextMaintenanceDate')||null,safetyNotes:fd.get('safetyNotes')})});state.data.assets=(await api('/api/assets')).assets;await openAssetDetailModal(id);setFlash('success','Asset updated.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#asset-inspection-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const r=await api(`/api/assets/${encodeURIComponent(id)}/inspections`,{method:'POST',body:JSON.stringify({inspectionDate:fd.get('inspectionDate'),result:fd.get('result'),priority:fd.get('priority'),notes:fd.get('notes'),nextDueDate:fd.get('nextDueDate')||null,assignedToUserId:fd.get('assignedToUserId')||null})});state.data.assets=(await api('/api/assets')).assets;await openAssetDetailModal(id);setFlash('success',r.inspection.correctiveActionId?'Inspection recorded and corrective action opened.':'Inspection recorded.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#asset-maintenance-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/assets/${encodeURIComponent(id)}/maintenance`,{method:'POST',body:JSON.stringify({performedOn:fd.get('performedOn'),serviceType:fd.get('serviceType'),description:fd.get('description'),result:fd.get('result'),workOrderRef:fd.get('workOrderRef'),costCents:fd.get('costDollars')?Math.round(Number(fd.get('costDollars'))*100):null,nextDueDate:fd.get('nextDueDate')||null})});state.data.assets=(await api('/api/assets')).assets;await openAssetDetailModal(id);setFlash('success','Maintenance record added.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#asset-authorization-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/assets/${encodeURIComponent(id)}/authorizations`,{method:'PUT',body:JSON.stringify({userId:fd.get('userId'),authorizationType:fd.get('authorizationType'),qualification:fd.get('qualification'),expiresOn:fd.get('expiresOn')||null,status:fd.get('status')})});await openAssetDetailModal(id);setFlash('success','Authorization updated.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#asset-link-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/assets/${encodeURIComponent(id)}/links`,{method:'POST',body:JSON.stringify({recordType:fd.get('recordType'),recordRef:fd.get('recordRef')})});await openAssetDetailModal(id);setFlash('success','Safety record linked to asset.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#asset-file-form')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget),b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/assets/${encodeURIComponent(id)}/attachments`,{method:'POST',body:fd});await openAssetDetailModal(id);setFlash('success','Asset file uploaded.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#copy-asset-qr')?.addEventListener('click',async(e)=>{try{await navigator.clipboard.writeText(state.modal.detail.qrUrl);e.currentTarget.textContent='Copied';}catch{window.prompt('Copy asset QR URL:',state.modal.detail.qrUrl);}});
  document.querySelectorAll('[data-open-asset-corrective]').forEach((b)=>b.addEventListener('click',async()=>{const ca=b.dataset.openAssetCorrective;state.modal=null;await loadPage('corrective');await openCorrectiveDetailModal(ca);}));
  document.querySelectorAll('[data-open-asset-link-record]').forEach((b)=>b.addEventListener('click',async()=>{const type=b.dataset.assetLinkType,id2=b.dataset.assetLinkRecord;state.modal=null;if(type==='SAFETY_REPORT'){await loadPage('reports');await openReportDetailModal(id2);}else if(type==='INCIDENT'){await loadPage('incidents');await openIncidentDetailModal(id2);}else if(type==='CORRECTIVE_ACTION'){await loadPage('corrective');await openCorrectiveDetailModal(id2);}else if(type==='INSPECTION_RUN'){await loadPage('inspections');await openInspectionRunModal(id2);}}));
}


function renderIncidents() {
  const incidents = state.data.incidents || [];
  const needsAction = incidents.filter((i)=>i.status!=='CLOSED');
  const urgent = incidents.filter((i)=>i.severeReportingStatus==='PENDING_REVIEW' || i.severeDeadlinePassed);
  shell(`
    <div class="page-head"><div><h2>Incident records & OSHA</h2><p>Daily investigation work appears in Safety Work. This screen is the incident register and OSHA recordkeeping area.</p></div>
      <div class="page-actions"><button class="secondary" data-go-safety-work>Open Safety Work</button><button class="secondary" id="osha-summary-open">OSHA records</button>${can('incidents.create')?'<button class="primary" id="incident-create">Record incident</button>':''}</div>
    </div>
    <div class="simple-workflow"><span><b>1</b> Record what happened</span><span><b>2</b> Investigate causes</span><span><b>3</b> Decide recordkeeping</span><span><b>4</b> Close follow-up</span></div>
    ${urgent.length?`<div class="alert warning"><strong>${urgent.length} incident${urgent.length===1?'':'s'} need immediate severe-event reporting review.</strong> Open the incident record and have the designated employer representative review the facts and deadline.</div>`:''}
    <div class="work-summary"><button type="button"><span>Open investigations</span><strong>${needsAction.length}</strong></button><button type="button"><span>Recordability review</span><strong>${incidents.filter((i)=>i.recordabilityStatus==='PENDING').length}</strong></button></div>
    <section class="panel">
      <div class="panel-head"><div><h3>Incident register</h3><p class="muted">Open a case to see the next required step, investigation, evidence, recordkeeping review, corrective actions, and history.</p></div></div>
      ${incidents.length?`<div class="table-wrap"><table><thead><tr><th>Case</th><th>Incident</th><th>Facility</th><th>Occurred</th><th>Recordability</th><th>Status</th></tr></thead><tbody>${incidents.map((i)=>`<tr class="clickable-row" data-open-incident="${escapeHtml(i.id)}"><td><strong>${escapeHtml(i.publicId)}</strong>${i.privacyCase?'<div class="muted">Privacy case</div>':''}</td><td><strong>${escapeHtml(i.title)}</strong><div class="muted">${escapeHtml(INCIDENT_TYPE_LABELS[i.incidentType]||i.incidentType)}</div></td><td>${escapeHtml(i.facilityName||'—')}</td><td>${escapeHtml(formatDate(i.occurredAt,true))}</td><td>${recordabilityBadge(i.recordabilityStatus)}${i.severeReportingStatus==='PENDING_REVIEW'?` ${severeReportingBadge(i.severeReportingStatus,i.severeDeadlinePassed)}`:''}</td><td>${incidentStatusBadge(i.status)}</td></tr>`).join('')}</tbody></table></div>`:`<div class="empty-action"><strong>No incidents recorded. When an incident occurs, create the case once; investigation and follow-up will stay connected to it.</strong>${can('incidents.create')?'<button class="primary" id="incident-create-empty">Record incident</button>':''}</div>`}
    </section>`);
  document.querySelector('[data-go-safety-work]')?.addEventListener('click',()=>loadPage('safety-work'));
  document.querySelector('#incident-create')?.addEventListener('click', openIncidentCreateModal);
  document.querySelector('#incident-create-empty')?.addEventListener('click', openIncidentCreateModal);
  document.querySelector('#osha-summary-open')?.addEventListener('click', openOshaSummaryModal);
  document.querySelectorAll('[data-open-incident]').forEach((r)=>r.addEventListener('click',()=>openIncidentDetailModal(r.dataset.openIncident)));
}

function openIncidentCreateModal() {
  state.modal={type:'incident-create'}; render();
  document.querySelector('#incident-create-form')?.addEventListener('submit',async(event)=>{
    event.preventDefault(); const fd=new FormData(event.currentTarget); const b=event.currentTarget.querySelector('button[type="submit"]'); b.disabled=true;
    const payload={facilityId:fd.get('facilityId'),incidentType:fd.get('incidentType'),title:fd.get('title'),description:fd.get('description'),locationText:fd.get('locationText'),occurredAt:fd.get('occurredAt'),employerLearnedAt:fd.get('employerLearnedAt'),affectedPersonName:fd.get('affectedPersonName'),affectedPersonJobTitle:fd.get('affectedPersonJobTitle'),injuryIllnessDescription:fd.get('injuryIllnessDescription'),bodyPart:fd.get('bodyPart'),treatmentDescription:fd.get('treatmentDescription'),privacyCase:fd.get('privacyCase')==='on',fatality:fd.get('fatality')==='on',inpatientHospitalization:fd.get('inpatientHospitalization')==='on',amputation:fd.get('amputation')==='on',lossOfEye:fd.get('lossOfEye')==='on',assignedToUserId:fd.get('assignedToUserId')||null};
    try { const out=await api('/api/incidents',{method:'POST',body:JSON.stringify(payload)}); state.data.incidents=(await api('/api/incidents')).incidents; state.modal=null; render(); setFlash('success',`Incident ${out.incident.publicId} created.`); }
    catch(err){ document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`; b.disabled=false; }
  });
}

async function openIncidentDetailModal(id) {
  try { const detail=await api(`/api/incidents/${encodeURIComponent(id)}`); state.modal={type:'incident-detail',detail}; render(); bindIncidentDetailActions(id); }
  catch(err){ setFlash('error',err.message); }
}

function bindIncidentDetailActions(id) {
  document.querySelector('#incident-detail-form')?.addEventListener('submit',async(event)=>{
    event.preventDefault(); const fd=new FormData(event.currentTarget); const b=event.currentTarget.querySelector('button[type="submit"]'); b.disabled=true;
    const payload={status:fd.get('status'),incidentType:fd.get('incidentType'),title:fd.get('title'),description:fd.get('description'),locationText:fd.get('locationText'),occurredAt:fd.get('occurredAt'),employerLearnedAt:fd.get('employerLearnedAt'),affectedPersonName:fd.get('affectedPersonName'),affectedPersonJobTitle:fd.get('affectedPersonJobTitle'),injuryIllnessDescription:fd.get('injuryIllnessDescription'),bodyPart:fd.get('bodyPart'),treatmentDescription:fd.get('treatmentDescription'),privacyCase:fd.get('privacyCase')==='on',fatality:fd.get('fatality')==='on',inpatientHospitalization:fd.get('inpatientHospitalization')==='on',amputation:fd.get('amputation')==='on',lossOfEye:fd.get('lossOfEye')==='on',assignedToUserId:fd.get('assignedToUserId')||null,severeReportingNotes:fd.get('severeReportingNotes')||'',investigation:{immediateCauses:fd.get('immediateCauses')||'',rootCauses:fd.get('rootCauses')||'',contributingFactors:fd.get('contributingFactors')||'',correctiveSummary:fd.get('correctiveSummary')||'',completed:fd.get('investigationCompleted')==='on'}};
    if(can('incidents.recordkeeping')) Object.assign(payload,{severeReportingStatus:fd.get('severeReportingStatus'),recordabilityStatus:fd.get('recordabilityStatus'),recordabilityRationale:fd.get('recordabilityRationale')||'',caseClassification:fd.get('caseClassification'),daysAway:Number(fd.get('daysAway')||0),daysRestricted:Number(fd.get('daysRestricted')||0),healthOutcomeType:fd.get('healthOutcomeType')});
    try { await api(`/api/incidents/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify(payload)}); state.data.incidents=(await api('/api/incidents')).incidents; await openIncidentDetailModal(id); setFlash('success','Incident updated.'); }
    catch(err){ document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`; b.disabled=false; }
  });
  document.querySelector('#incident-witness-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget);const b=event.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/incidents/${encodeURIComponent(id)}/witnesses`,{method:'POST',body:JSON.stringify({name:fd.get('name'),contact:fd.get('contact'),statement:fd.get('statement')})});await openIncidentDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#incident-evidence-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget);const b=event.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{await api(`/api/incidents/${encodeURIComponent(id)}/attachments`,{method:'POST',body:fd});await openIncidentDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}});
  document.querySelector('#osha-301-download')?.addEventListener('click',()=>downloadApiFile(`/api/incidents/osha-301.csv?incidentId=${encodeURIComponent(id)}`,`osha-301-data.csv`));
}

function openOshaSummaryModal() {
  state.modal={type:'osha-summary',summary:null}; render(); bindOshaSummaryActions();
}

function bindOshaSummaryActions() {
  document.querySelector('#osha-summary-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget);try{const facilityId=fd.get('facilityId');const year=fd.get('year');const summary=await api(`/api/incidents/osha-summary?facilityId=${encodeURIComponent(facilityId)}&year=${encodeURIComponent(year)}`);state.modal={type:'osha-summary',summary,facilityId,year};render();bindOshaSummaryActions();}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;}});
  document.querySelector('#osha-annual-form')?.addEventListener('submit',async(event)=>{event.preventDefault();const fd=new FormData(event.currentTarget);try{await api('/api/incidents/osha-annual',{method:'PUT',body:JSON.stringify({facilityId:state.modal.facilityId,year:Number(state.modal.year),annualAverageEmployees:fd.get('annualAverageEmployees'),totalHoursWorked:fd.get('totalHoursWorked'),certify:fd.get('certify')==='on',certificationTitle:fd.get('certificationTitle')})});const summary=await api(`/api/incidents/osha-summary?facilityId=${encodeURIComponent(state.modal.facilityId)}&year=${encodeURIComponent(state.modal.year)}`);state.modal.summary=summary;render();bindOshaSummaryActions();setFlash('success','Annual establishment data saved.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;}});
  document.querySelector('#osha-300-download')?.addEventListener('click',()=>downloadApiFile(`/api/incidents/osha-300.csv?facilityId=${encodeURIComponent(state.modal.facilityId)}&year=${encodeURIComponent(state.modal.year)}`,`osha-300-data-${state.modal.year}.csv`));
  document.querySelector('#osha-300a-download')?.addEventListener('click',()=>downloadApiFile(`/api/incidents/osha-300a.csv?facilityId=${encodeURIComponent(state.modal.facilityId)}&year=${encodeURIComponent(state.modal.year)}`,`osha-300a-data-${state.modal.year}.csv`));
}


function renderFacilities() {
  const facilities = state.data.facilities || [];
  shell(`
    <div class="page-head">
      <div><h2>Facilities</h2><p>Locations are organization-isolated. Limited users can only receive access to facilities explicitly assigned to them.</p></div>
      ${can('facilities.manage') ? '<div class="page-actions"><button class="primary" id="add-facility">Add facility</button></div>' : ''}
    </div>
    <section class="panel">
      ${facilities.length ? `<div class="facility-list">${facilities.map((f) => `
        <div class="facility-card">
          <h4>${escapeHtml(f.name)}</h4>
          <p>${escapeHtml([f.address_line1, f.city, f.state, f.postal_code].filter(Boolean).join(', ') || 'Address not entered')}</p>
          <div class="facility-meta"><span class="badge ${f.active ? 'green' : 'red'}">${f.active ? 'Active' : 'Inactive'}</span>${can('facilities.manage') ? `<button class="secondary" data-edit-facility="${escapeHtml(f.id)}">Edit</button>` : ''}</div>
        </div>`).join('')}</div>` : '<div class="empty">No facilities yet.</div>'}
    </section>`);
  document.querySelector('#add-facility')?.addEventListener('click', () => openFacilityModal());
  document.querySelectorAll('[data-edit-facility]').forEach((button) => {
    button.addEventListener('click', () => openFacilityModal(facilities.find((f) => f.id === button.dataset.editFacility)));
  });
}

function openFacilityModal(facility = null) {
  state.modal = { type: 'facility', facility };
  render();
  document.querySelector('#facility-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    values.active = event.currentTarget.querySelector('[name="active"]')?.checked ?? true;
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api(facility ? `/api/facilities/${facility.id}` : '/api/facilities', {
        method: facility ? 'PATCH' : 'POST',
        body: JSON.stringify(values)
      });
      state.modal = null;
      await loadPage('facilities');
      setFlash('success', facility ? 'Facility updated.' : 'Facility created.');
    } catch (err) {
      document.querySelector('#modal-error').innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`;
      button.disabled = false;
    }
  });
}

const PEOPLE_STATUS = { ACTIVE: ['green', 'Can sign in'], NEW_LOGIN: ['amber', 'Has not signed in yet'], INVITED: ['amber', 'Invited'], NO_LOGIN: ['', 'No login'], REMOVED: ['', 'Left'] };

function renderPeople() {
  const all = state.data.people || [];
  const view = state.peopleView ||= { chart: false, removed: false, search: '' };
  const current = all.filter((p) => p.status !== 'REMOVED');
  const removed = all.length - current.length;
  const canLogin = can('members.manage') ? current.filter((p) => p.status === 'NO_LOGIN' && p.email) : [];
  shell(`
    <div class="page-head">
      <div><h2>People & access</h2></div>
      <div class="page-actions">${can('integrations.manage') ? '<button class="secondary" type="button" id="people-import">Import a file</button><button class="secondary" data-page="employee-sync">Employee sync</button><button class="secondary" data-page="import-history">Import history</button>' : ''}${can('members.manage') ? '<button class="secondary" data-page="role-rules">Role rules</button>' : ''}${can('training.settings') ? '<button class="secondary" data-page="training-settings">Lists</button>' : ''}<button class="primary" id="invite-person">Add employee</button></div>
    </div>
    ${reviewBannerMarkup()}
    <section class="panel">
      <div class="panel-head people-tools"><div class="segmented" role="group" aria-label="Show as"><button type="button" data-people-chart="" aria-pressed="${!view.chart}">List</button><button type="button" data-people-chart="1" aria-pressed="${view.chart}">Team chart</button></div>
        ${view.chart ? '' : `<input type="search" id="people-search" value="${escapeHtml(view.search)}" placeholder="Search name, ID, job, or email" aria-label="Search people" />${removed ? `<label class="filter-check"><input type="checkbox" id="people-removed" ${view.removed ? 'checked' : ''} /> Show people who left (${removed})</label>` : ''}`}
        ${canLogin.length ? `<button type="button" class="secondary" id="people-logins">Create ${canLogin.length} login${canLogin.length === 1 ? '' : 's'}</button>` : ''}<span class="badge">${current.length} ${current.length === 1 ? 'person' : 'people'}</span></div>
      <div id="people-results"></div>
    </section>`);
  const results = document.querySelector('#people-results');
  const show = () => {
    if (view.chart) { results.innerHTML = teamChartMarkup(current); return; }
    const words = view.search.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = (view.removed ? all : current).filter((p) => { const text = [p.name, p.employeeId, p.email, p.jobTypeName, p.locationName, p.department, p.managerName].join(' ').toLowerCase(); return words.every((w) => text.includes(w)); });
    results.innerHTML = rows.length ? peopleTableMarkup(rows) : `<div class="empty">${all.length ? 'Nobody matches this search.' : 'No people yet.'}</div>`;
    bindPeopleRows(results, all);
  };
  show();
  document.querySelector('#invite-person')?.addEventListener('click', () => openEmployeeModal().catch((err) => setFlash('error', err.message)));
  document.querySelector('#people-import')?.addEventListener('click', () => openImport('employees'));
  document.querySelector('#people-logins')?.addEventListener('click', () => createLogins(canLogin).catch((err) => setFlash('error', err.message)));
  document.querySelector('#people-search')?.addEventListener('input', (event) => { view.search = event.target.value; show(); });
  document.querySelector('#people-removed')?.addEventListener('change', (event) => { view.removed = event.target.checked; show(); });
  document.querySelectorAll('[data-people-chart]').forEach((b) => b.addEventListener('click', () => { view.chart = Boolean(b.dataset.peopleChart); render(); }));
}

function peopleTableMarkup(rows) {
  const self = state.me.user.id;
  return `<div class="table-wrap"><table class="people-table"><thead><tr><th>Employee</th><th>Job</th><th>Manager</th><th>App access</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${rows.map((p) => {
      const [color, label] = PEOPLE_STATUS[p.status], key = escapeHtml(p.userId), removed = p.status === 'REMOVED';
      const canAccess = can('members.manage');
      const others = p.userId !== self && p.role !== 'OWNER';
      const actions = removed ? (canAccess || !p.memberId ? `<button type="button" class="secondary" data-person-restore="${key}">Bring back</button>` : '') : [
        can('training.manage') ? `<button type="button" class="secondary" data-person-edit="${key}">Edit</button>` : '',
        canAccess && p.invitation ? `<button type="button" class="ghost" data-person-link="${key}">Invitation link</button>` : '',
        canAccess && p.memberId && others ? `<button type="button" class="ghost" data-person-password="${key}" aria-label="New password for ${escapeHtml(p.name)}">New password</button>` : '',
        canAccess && p.userId !== self ? `<button type="button" class="ghost" data-person-view="${key}" aria-label="View the app as ${escapeHtml(p.name)}">View as</button>` : '',
        others && (p.status === 'NO_LOGIN' ? can('training.manage') : canAccess) ? `<button type="button" class="ghost danger-text" data-person-remove="${key}" aria-label="Remove ${escapeHtml(p.name)}">Remove</button>` : ''].join('');
      return `<tr class="${removed ? 'is-removed' : ''}"><td><strong>${escapeHtml(p.name)}</strong><div class="muted">${escapeHtml(p.employeeId)}</div>${p.startDate > dayFromNow(0) && !removed ? `<span class="badge amber">Starts ${escapeHtml(formatDate(p.startDate))}</span>` : ''}${p.lastDay ? `<span class="badge amber">Last day ${escapeHtml(formatDate(p.lastDay))}</span>` : ''}</td>
        <td data-label="Job">${escapeHtml(p.jobTypeName || 'Not set')}<div class="muted">${escapeHtml([p.locationName, p.department].filter(Boolean).join(' · '))}</div></td>
        <td data-label="Manager">${escapeHtml(p.managerName || 'None')}</td>
        <td><span class="badge ${p.invitation?.expired ? 'red' : color}">${p.invitation?.expired ? 'Invitation expired' : label}</span>${p.role && p.status !== 'NO_LOGIN' ? `<div class="muted">${escapeHtml(roleLabel(p.role))}</div>` : p.status === 'NO_LOGIN' && p.plannedRole !== 'EMPLOYEE' ? `<div class="muted">${escapeHtml(roleLabel(p.plannedRole))} once they have a login</div>` : ''}${p.email && p.name !== p.email ? `<div class="muted">${escapeHtml(p.email)}</div>` : ''}</td>
        <td><div class="people-actions">${actions}</div></td></tr>`;
    }).join('')}
  </tbody></table></div>`;
}

function bindPeopleRows(box, people) {
  const find = (key) => people.find((p) => p.userId === key);
  const on = (name, work) => box.querySelectorAll(`[data-person-${name}]`).forEach((button) => button.addEventListener('click', async () => {
    button.disabled = true;
    try { await work(find(button.dataset[`person${name[0].toUpperCase()}${name.slice(1)}`])); }
    catch (err) { setFlash('error', err.message); window.scrollTo(0, 0); }
    button.disabled = false;
  }));
  const done = async (message) => { await refreshPeople(); setFlash('success', message); };
  on('edit', (p) => openEmployeeModal(p.userId));
  on('password', async (p) => {
    if (!confirm(`Make a new temporary password for ${p.name}? Their current password stops working.`)) return;
    const { logins: [login] } = await api('/api/people/logins', { method: 'POST', body: JSON.stringify({ userIds: [p.userId] }) });
    if (login.problem) throw new Error(login.problem);
    await refreshPeople();
    state.modal = { type: 'training-invited', name: p.name, email: login.email, password: login.temporaryPassword };
    render();
  });
  on('view', (p) => startViewAs(p.userId));
  on('link', async (p) => {
    if (!confirm(`Make an invitation link for ${p.name}? A link you sent before stops working.`)) return;
    const { inviteUrl } = await api(`/api/invitations/${encodeURIComponent(p.invitation.id)}/link`, { method: 'POST', body: '{}' });
    await refreshPeople();
    state.modal = { type: 'training-invited', name: p.name, email: p.email, inviteUrl };
    render();
  });
  on('remove', async (p) => {
    const reports = people.filter((x) => x.managerUserId === p.userId && x.status !== 'REMOVED').length;
    const effect = { INVITED: 'Their invitation link stops working.', NO_LOGIN: 'They come off the employee list.' }[p.status] || 'They can no longer sign in.';
    if (!confirm(`Remove ${p.name}? ${effect} Unfinished training is closed; finished training and certificates are kept.${reports ? ` ${reports} ${reports === 1 ? 'person who reports' : 'people who report'} to them will report to ${p.managerName || 'nobody'} instead.` : ''}`)) return;
    await api(`/api/people/${encodeURIComponent(p.userId)}`, { method: 'DELETE' });
    await done(`${p.name} was removed.`);
  });
  on('restore', async (p) => { await api(`/api/people/${encodeURIComponent(p.userId)}/restore`, { method: 'POST', body: '{}' }); await done(`${p.name} is back on the list.`); });
}

// Logins for everyone who has a work email but no login, a few at a time, as a file to hand out from.
async function createLogins(people) {
  if (!confirm(`Create a login for ${people.length} ${people.length === 1 ? 'person' : 'people'}? You get a file with a temporary password for each. They choose their own when they first sign in.`)) return;
  const button = document.querySelector('#people-logins'), logins = [];
  button.disabled = true;
  try {
    for (let i = 0; i < people.length; i += 10) {
      button.textContent = `${i} of ${people.length} done…`;
      logins.push(...(await api('/api/people/logins', { method: 'POST', body: JSON.stringify({ userIds: people.slice(i, i + 10).map((p) => p.userId) }) })).logins);
    }
  } finally {
    const made = logins.filter((l) => l.temporaryPassword), failed = logins.filter((l) => l.problem);
    if (made.length) {
      // A leading apostrophe keeps a spreadsheet from running a name that starts like a formula.
      const cell = (value) => `"${String(value).replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`;
      saveTextFile('new-logins.csv', [['Name', 'Email', 'Temporary password', 'Sign in at'], ...made.map((l) => [l.name, l.email, l.temporaryPassword, location.origin])].map((row) => row.map(cell).join(',')).join('\r\n'));
    }
    await refreshPeople();
    setFlash(failed.length ? 'info' : 'success', `${made.length ? `${made.length} login${made.length === 1 ? '' : 's'} created. The passwords are in new-logins.csv in your downloads.` : 'No logins were created.'}${failed.length ? ` Not created: ${failed.map((l) => `${l.name} (${l.problem})`).join(' ')}` : ''}`);
  }
}

function teamChartMarkup(people) {
  const ids = new Set(people.map((p) => p.userId));
  const team = (id) => people.filter((p) => (ids.has(p.managerUserId) ? p.managerUserId : null) === id);
  const branch = (p) => {
    const reports = team(p.userId);
    return `<li><div class="team-card"><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml([p.jobTypeName || (p.role ? roleLabel(p.role) : ''), p.locationName].filter(Boolean).join(' · ') || 'Job not set')}</small>${reports.length ? `<span class="badge">${reports.length} report${reports.length === 1 ? '' : 's'}</span>` : ''}</div>${reports.length ? `<ul>${reports.map(branch).join('')}</ul>` : ''}</li>`;
  };
  const top = team(null);
  return `${top.length > 1 ? '<p class="training-section-summary">People without a manager are at the top. Edit someone to choose who they report to.</p>' : ''}<ul class="team-chart">${top.map(branch).join('')}</ul>`;
}

function roleOptions(selected = 'EMPLOYEE') {
  return ['ADMIN','EHS_ADMIN','SAFETY_MANAGER','SUPERVISOR','EMPLOYEE','AUDITOR','OCC_HEALTH','EXECUTIVE']
    .map((role) => `<option value="${role}" ${role === selected ? 'selected' : ''}>${escapeHtml(roleLabel(role))}</option>`).join('');
}

function facilityChecks(selected = []) {
  const facilities = state.data.facilities || [];
  if (!facilities.length) return '<div class="muted">Add a facility before using limited access.</div>';
  return `<div class="check-list">${facilities.map((f) => `<label><input type="checkbox" name="facilityId" value="${escapeHtml(f.id)}" ${selected.includes(f.id) ? 'checked' : ''}/> ${escapeHtml(f.name)}</label>`).join('')}</div>`;
}

// Phase 14 — Contractor & Visitor Safety UI
const CONTRACTOR_COMPANY_STATUS_LABELS = { PENDING:'Pending approval', APPROVED:'Approved', REJECTED:'Rejected', SUSPENDED:'Suspended', INACTIVE:'Inactive' };
const CONTRACTOR_WORKER_STATUS_LABELS = { ACTIVE:'Active', INACTIVE:'Inactive', SUSPENDED:'Suspended' };
const CONTRACTOR_DOCUMENT_TYPE_LABELS = { INSURANCE:'Insurance', CERTIFICATION:'Certification', LICENSE:'License', TRAINING:'Training record', OTHER:'Other' };
const CONTRACTOR_ACCESS_STATUS_LABELS = { PENDING:'Pending approval', APPROVED:'Approved', DENIED:'Denied', REVOKED:'Revoked', EXPIRED:'Expired', CANCELLED:'Cancelled' };
const CONTRACTOR_EVENT_TYPE_LABELS = { HAZARD_REPORT:'Hazard report', INCIDENT:'Incident', CORRECTIVE_ACTION:'Corrective action', NEAR_MISS:'Near miss', POSITIVE:'Positive safety action', OTHER:'Other' };
const VISITOR_STATUS_LABELS = { PRE_REGISTERED:'Pre-registered', CHECKED_IN:'Checked in', CHECKED_OUT:'Checked out', DENIED:'Denied', CANCELLED:'Cancelled' };

function contractorCompanyBadge(status){const cls=status==='APPROVED'?'green':status==='PENDING'?'amber':(['REJECTED','SUSPENDED'].includes(status)?'red':'');return `<span class="badge ${cls}">${escapeHtml(CONTRACTOR_COMPANY_STATUS_LABELS[status]||status)}</span>`;}
function contractorAccessBadge(status){const cls=status==='APPROVED'?'green':status==='PENDING'?'amber':(['DENIED','REVOKED','EXPIRED'].includes(status)?'red':'');return `<span class="badge ${cls}">${escapeHtml(CONTRACTOR_ACCESS_STATUS_LABELS[status]||status)}</span>`;}
function visitorBadge(status){const cls=status==='CHECKED_IN'?'green':status==='PRE_REGISTERED'?'amber':status==='DENIED'?'red':'';return `<span class="badge ${cls}">${escapeHtml(VISITOR_STATUS_LABELS[status]||status)}</span>`;}
function contractorFacilityChecks(selected=[]){const set=new Set(selected);return `<div class="checkbox-stack">${(state.data.contractors?.facilities||state.data.facilities||[]).map(f=>`<label><input type="checkbox" name="facilityId" value="${escapeHtml(f.id)}" ${set.has(f.id)?'checked':''}/> ${escapeHtml(f.name)}</label>`).join('')}</div>`;}
function contractorFacilityOptions(selected=''){return (state.data.contractors?.facilities||state.data.facilities||[]).map(f=>`<option value="${escapeHtml(f.id)}" ${f.id===selected?'selected':''}>${escapeHtml(f.name)}</option>`).join('');}
function contractorPersonOptions(selected='',blank='Unassigned'){return `<option value="">${escapeHtml(blank)}</option>${(state.data.contractorPeople||[]).map(p=>`<option value="${escapeHtml(p.userId)}" ${p.userId===selected?'selected':''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}`;}
function contractorWorkerOptions(selected=''){return (state.data.contractors?.workers||[]).filter(w=>w.status==='ACTIVE').map(w=>`<option value="${escapeHtml(w.id)}" ${w.id===selected?'selected':''}>${escapeHtml(w.name)} · ${escapeHtml(w.companyName||'Contractor')}</option>`).join('');}

function environmentalApplicabilityBadge(status){const cls=status==='APPLICABLE'?'green':status==='NOT_APPLICABLE'?'':'amber';return `<span class="badge ${cls}">${escapeHtml(ENV_APPLICABILITY_LABELS[status]||status)}</span>`;}
function environmentalInstanceBadge(status,overdue=false){if(overdue)return '<span class="badge red">Overdue</span>';const cls=status==='VERIFIED'?'green':status==='COMPLETED'?'amber':status==='SKIPPED'?'':'';return `<span class="badge ${cls}">${escapeHtml(ENV_INSTANCE_STATUS_LABELS[status]||status)}</span>`;}
function environmentalFacilityOptions(selected=''){return (state.data.facilities||[]).map(f=>`<option value="${escapeHtml(f.id)}" ${f.id===selected?'selected':''}>${escapeHtml(f.name)}</option>`).join('');}
function environmentalPersonOptions(selected=''){return `<option value="">Unassigned</option>${(state.data.environmentalPeople||[]).map(p=>`<option value="${escapeHtml(p.userId)}" ${p.userId===selected?'selected':''}>${escapeHtml(p.name)} · ${escapeHtml(ROLE_LABELS[p.role]||p.role)}</option>`).join('')}`;}
function environmentalProgramOptions(selected=''){return (state.data.environmental?.programs||[]).filter(p=>p.status==='ACTIVE').map(p=>`<option value="${escapeHtml(p.id)}" ${p.id===selected?'selected':''}>${escapeHtml(p.facilityName||'Facility')} · ${escapeHtml(ENV_PROGRAM_TYPE_LABELS[p.programType]||p.programType)} · ${escapeHtml(p.title)}</option>`).join('');}
function environmentalRecurrenceOptions(selected='ANNUAL'){return Object.entries(RECURRENCE_LABELS).map(([v,l])=>`<option value="${v}" ${v===selected?'selected':''}>${escapeHtml(l)}</option>`).join('');}

function renderEnvironmental(){
  const d=state.data.environmental||{programs:[],obligations:[],instances:[],records:[],counts:{}}; const c=d.counts||{};
  const programs=d.programs||[], obligations=d.obligations||[], instances=d.instances||[], records=d.records||[];
  shell(`
    <div class="page-head"><div><h2>Environmental & DOT compliance</h2><p>Track facility environmental/DOT programs, recurring obligations, evidence, inspections, filings, sampling, waste/shipping records, emissions, water, and VOC data.</p></div><div class="page-actions">${can('environmental.manage')?'<button class="secondary" id="environmental-starters">Add starter programs</button><button class="primary" id="new-environmental-program">Add program</button><button class="secondary" id="new-environmental-obligation">Add obligation</button>':''}${can('environmental.work')?'<button class="secondary" id="new-environmental-record">Add record</button>':''}</div></div>
    <div class="alert info">Program applicability, permit scope, filing dates, sampling requirements, transportation rules, and legal thresholds must be reviewed by the organization/EHS team. The platform records the decision and schedules the work; it does not make the legal applicability determination.</div>
    <div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Applicable programs</div><div class="value">${c.applicablePrograms||0}</div><div class="sub">Marked applicable after human review</div></div>
      <div class="stat-card"><div class="label">Needs applicability review</div><div class="value ${(c.pendingReview||0)?'danger-text':''}">${c.pendingReview||0}</div><div class="sub">Programs awaiting review</div></div>
      <div class="stat-card"><div class="label">Open environmental work</div><div class="value">${c.openInstances||0}</div><div class="sub">Generated recurring obligations</div></div>
      <div class="stat-card"><div class="label">Overdue</div><div class="value ${(c.overdue||0)?'danger-text':''}">${c.overdue||0}</div><div class="sub">Past due environmental/DOT work</div></div>
    </div>
    ${can('environmental.manage')?`<section class="panel"><div class="panel-head"><h3>Generate recurring work</h3><button class="secondary" id="generate-environmental-work">Generate next 12 months</button></div><p class="muted">Only active obligations under programs explicitly marked Applicable are generated. Existing due dates are de-duplicated.</p></section>`:''}
    <section class="panel"><div class="panel-head"><h3>Programs</h3><span class="muted">${programs.length} visible</span></div>${programs.length?`<div class="table-wrap"><table><thead><tr><th>Program</th><th>Facility</th><th>Applicability</th><th>Owner</th><th>Review due</th><th>Open work</th></tr></thead><tbody>${programs.map(p=>`<tr class="clickable-row" data-edit-environmental-program="${escapeHtml(p.id)}"><td><strong>${escapeHtml(ENV_PROGRAM_TYPE_LABELS[p.programType]||p.programType)}</strong><div class="muted">${escapeHtml(p.title)}${p.permitNumber?` · ${escapeHtml(p.permitNumber)}`:''}</div></td><td>${escapeHtml(p.facilityName||'—')}</td><td>${environmentalApplicabilityBadge(p.applicabilityStatus)}${p.status==='INACTIVE'?'<span class="badge">Inactive</span>':''}</td><td>${escapeHtml(p.ownerName||'Unassigned')}</td><td>${escapeHtml(formatDate(p.reviewDueDate))}${p.reviewOverdue?'<div><span class="badge red">Overdue</span></div>':''}</td><td>${p.openInstanceCount}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No environmental/DOT programs yet.</div>'}</section>
    <section class="panel"><div class="panel-head"><h3>Obligations & schedules</h3><span class="muted">${obligations.length} configured</span></div>${obligations.length?`<div class="table-wrap"><table><thead><tr><th>Obligation</th><th>Program</th><th>Type</th><th>Recurrence</th><th>First due</th><th>Assigned</th></tr></thead><tbody>${obligations.map(o=>`<tr class="clickable-row" data-edit-environmental-obligation="${escapeHtml(o.id)}"><td><strong>${escapeHtml(o.title)}</strong><div class="muted">${escapeHtml(o.citation||o.publicId)}</div></td><td>${escapeHtml(ENV_PROGRAM_TYPE_LABELS[o.programType]||o.programType)}</td><td>${escapeHtml(ENV_OBLIGATION_TYPE_LABELS[o.obligationType]||o.obligationType)}</td><td>${escapeHtml(RECURRENCE_LABELS[o.recurrenceType]||o.recurrenceType)}</td><td>${escapeHtml(formatDate(o.firstDueDate))}</td><td>${escapeHtml(o.assignedToName||'Unassigned')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No environmental/DOT obligations configured.</div>'}</section>
    <section class="panel"><div class="panel-head"><h3>Generated work</h3><span class="muted">${instances.filter(i=>!['VERIFIED','SKIPPED'].includes(i.status)).length} open</span></div>${instances.length?`<div class="table-wrap"><table><thead><tr><th>Work item</th><th>Facility</th><th>Due</th><th>Assigned</th><th>Evidence</th><th>Status</th></tr></thead><tbody>${instances.map(i=>`<tr class="clickable-row" data-open-environmental-instance="${escapeHtml(i.id)}"><td><strong>${escapeHtml(i.title)}</strong><div class="muted">${escapeHtml(ENV_PROGRAM_TYPE_LABELS[i.programType]||i.programType)} · ${escapeHtml(i.programTitle)}</div></td><td>${escapeHtml(i.facilityName||'—')}</td><td>${escapeHtml(formatDate(i.dueDate))}</td><td>${escapeHtml(i.assignedToName||'Unassigned')}</td><td>${i.evidenceCount}${i.evidenceRequired?' required':''}</td><td>${environmentalInstanceBadge(i.status,i.overdue)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No recurring work has been generated yet.</div>'}</section>
    <section class="panel"><div class="panel-head"><h3>Operational records</h3><span class="muted">${records.length} records</span></div>${records.length?`<div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Program</th><th>Reference / parameter</th><th>Value / quantity</th><th>Evidence</th></tr></thead><tbody>${records.map(r=>`<tr class="clickable-row" data-open-environmental-record="${escapeHtml(r.id)}"><td>${escapeHtml(formatDate(r.recordDate))}</td><td>${escapeHtml(ENV_RECORD_TYPE_LABELS[r.recordType]||r.recordType)}</td><td>${escapeHtml(ENV_PROGRAM_TYPE_LABELS[r.programType]||r.programType)}</td><td><strong>${escapeHtml(r.referenceNumber||r.parameter||'—')}</strong><div class="muted">${escapeHtml(r.counterparty||r.resultStatus||'')}</div></td><td>${r.numericValue==null?(r.quantity==null?'—':`${escapeHtml(r.quantity)} ${escapeHtml(r.quantityUnit)}`):`${escapeHtml(r.numericValue)} ${escapeHtml(r.unit)}`}</td><td>${r.attachmentCount}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No samples, manifests, submissions, readings, or shipment records yet.</div>'}</section>
  `);
  document.querySelector('#environmental-starters')?.addEventListener('click',()=>{state.modal={type:'environmental-starters'};render();bindEnvironmentalModalActions();});
  document.querySelector('#new-environmental-program')?.addEventListener('click',()=>{state.modal={type:'environmental-program',program:null};render();bindEnvironmentalModalActions();});
  document.querySelector('#new-environmental-obligation')?.addEventListener('click',()=>{state.modal={type:'environmental-obligation',obligation:null};render();bindEnvironmentalModalActions();});
  document.querySelector('#new-environmental-record')?.addEventListener('click',()=>{state.modal={type:'environmental-record-create'};render();bindEnvironmentalModalActions();});
  document.querySelector('#generate-environmental-work')?.addEventListener('click',async(e)=>{e.currentTarget.disabled=true;try{const d=new Date();d.setFullYear(d.getFullYear()+1);const r=await api('/api/environmental/generate',{method:'POST',body:JSON.stringify({throughDate:d.toISOString().slice(0,10)})});await loadPage('environmental');setFlash('success',`${r.created} environmental/DOT work item${r.created===1?'':'s'} generated.`);}catch(err){setFlash('error',err.message);}});
  document.querySelectorAll('[data-edit-environmental-program]').forEach(r=>r.addEventListener('click',()=>{const p=programs.find(x=>x.id===r.dataset.editEnvironmentalProgram);state.modal={type:'environmental-program',program:p};render();bindEnvironmentalModalActions();}));
  document.querySelectorAll('[data-edit-environmental-obligation]').forEach(r=>r.addEventListener('click',()=>{const o=obligations.find(x=>x.id===r.dataset.editEnvironmentalObligation);state.modal={type:'environmental-obligation',obligation:o};render();bindEnvironmentalModalActions();}));
  document.querySelectorAll('[data-open-environmental-instance]').forEach(r=>r.addEventListener('click',()=>openEnvironmentalInstanceModal(r.dataset.openEnvironmentalInstance)));
  document.querySelectorAll('[data-open-environmental-record]').forEach(r=>r.addEventListener('click',()=>openEnvironmentalRecordModal(r.dataset.openEnvironmentalRecord)));
}

async function openEnvironmentalInstanceModal(id){try{const detail=await api(`/api/environmental/instances/${encodeURIComponent(id)}`);state.modal={type:'environmental-instance',detail};render();bindEnvironmentalModalActions();}catch(err){setFlash('error',err.message);}}
async function openEnvironmentalRecordModal(id){try{const detail=await api(`/api/environmental/records/${encodeURIComponent(id)}`);state.modal={type:'environmental-record-detail',detail};render();bindEnvironmentalModalActions();}catch(err){setFlash('error',err.message);}}

function environmentalStarterModalHtml(){return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><div><h3>Add environmental/DOT starter programs</h3><p class="muted">Creates program shells only. Every program starts as Needs review; no legal applicability or filing deadline is inferred.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="environmental-starters-form"><div class="modal-body"><div id="modal-error"></div><div class="field"><label>Facility</label><select name="facilityId" required><option value="">Select facility</option>${environmentalFacilityOptions()}</select></div><div class="alert info">Adds Tier II, TRI, SPCC, SWPPP/stormwater, RCRA, air emissions, water/wastewater, VOC, and DOT program records when they do not already exist for the facility.</div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Create starter programs</button></div></form></div></div>`;}
function environmentalProgramModalHtml(){const p=state.modal.program||{};const editing=Boolean(p.id);return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>${editing?'Review environmental/DOT program':'Add environmental/DOT program'}</h3><p class="muted">Applicability is an explicit human decision.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="environmental-program-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid">${editing?`<div class="field"><label>Facility</label><input value="${escapeHtml(p.facilityName||'')}" disabled /></div>`:`<div class="field"><label>Facility</label><select name="facilityId" required><option value="">Select facility</option>${environmentalFacilityOptions()}</select></div>`}<div class="field"><label>Program type</label><select name="programType">${Object.entries(ENV_PROGRAM_TYPE_LABELS).map(([v,l])=>`<option value="${v}" ${p.programType===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field span-2"><label>Program title</label><input name="title" required maxlength="180" value="${escapeHtml(p.title||'')}" /></div><div class="field"><label>Authority</label><input name="authority" value="${escapeHtml(p.authority||'')}" /></div><div class="field"><label>Permit / account / EPA ID</label><input name="permitNumber" spellcheck="false" value="${escapeHtml(p.permitNumber||'')}" /></div><div class="field"><label>Applicability</label><select name="applicabilityStatus">${Object.entries(ENV_APPLICABILITY_LABELS).map(([v,l])=>`<option value="${v}" ${p.applicabilityStatus===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Status</label><select name="status"><option value="ACTIVE" ${p.status!=='INACTIVE'?'selected':''}>Active</option><option value="INACTIVE" ${p.status==='INACTIVE'?'selected':''}>Inactive</option></select></div><div class="field"><label>Program owner</label><select name="ownerUserId">${environmentalPersonOptions(p.ownerUserId||'')}</select></div><div class="field"><label>Program review due</label><input type="date" name="reviewDueDate" value="${escapeHtml(p.reviewDueDate||'')}" /></div><div class="field span-2"><label>Applicability / permit notes</label><textarea name="notes" rows="5">${escapeHtml(p.notes||'')}</textarea></div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">${editing?'Save program review':'Create program'}</button></div></form></div></div>`;}
function environmentalObligationModalHtml(){const o=state.modal.obligation||{};const editing=Boolean(o.id);return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>${editing?'Edit environmental/DOT obligation':'Add environmental/DOT obligation'}</h3><p class="muted">Configure the exact due date and recurrence reviewed for this facility/program.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="environmental-obligation-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid"><div class="field span-2"><label>Program</label><select name="programId" required ${editing?'disabled':''}><option value="">Select program</option>${environmentalProgramOptions(o.programId||'')}</select></div><div class="field span-2"><label>Obligation title</label><input name="title" required value="${escapeHtml(o.title||'')}" /></div><div class="field"><label>Type</label><select name="obligationType">${Object.entries(ENV_OBLIGATION_TYPE_LABELS).map(([v,l])=>`<option value="${v}" ${o.obligationType===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Priority</label><select name="priority">${taskPriorityOptions(o.priority||'MEDIUM')}</select></div><div class="field"><label>Citation / permit condition</label><input name="citation" value="${escapeHtml(o.citation||'')}" /></div><div class="field"><label>Authority</label><input name="authority" value="${escapeHtml(o.authority||'')}" /></div><div class="field"><label>Recurrence</label><select name="recurrenceType">${environmentalRecurrenceOptions(o.recurrenceType||'ANNUAL')}</select></div><div class="field"><label>Custom days</label><input name="customDays" type="number" min="1" max="3650" value="${o.customDays??''}" /></div><div class="field"><label>First due date</label><input name="firstDueDate" type="date" required value="${escapeHtml(o.firstDueDate||'')}" /></div><div class="field"><label>Assigned to</label><select name="assignedToUserId">${environmentalPersonOptions(o.assignedToUserId||'')}</select></div><div class="field span-2 checkbox-stack"><label><input type="checkbox" name="evidenceRequired" ${o.evidenceRequired!==false?'checked':''}/> Evidence required before completion</label><label><input type="checkbox" name="active" ${o.active!==false?'checked':''}/> Active obligation</label></div><div class="field span-2"><label>Instructions / evidence expected</label><textarea name="instructions" rows="5">${escapeHtml(o.instructions||'')}</textarea></div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">${editing?'Save obligation':'Create obligation'}</button></div></form></div></div>`;}
function environmentalRecordCreateModalHtml(){const today=new Date().toISOString().slice(0,10);return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>Add environmental/DOT record</h3><p class="muted">Use this for samples, submissions, manifests, waste shipments, emissions/water/VOC readings, DOT shipments, or related records.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="environmental-record-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid"><div class="field span-2"><label>Program</label><select name="programId" required><option value="">Select program</option>${environmentalProgramOptions()}</select></div><div class="field"><label>Record type</label><select name="recordType">${Object.entries(ENV_RECORD_TYPE_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Date</label><input type="date" name="recordDate" value="${today}" required /></div><div class="field"><label>Parameter / analyte / metric</label><input name="parameter" /></div><div class="field"><label>Numeric value</label><input name="numericValue" type="number" step="any" /></div><div class="field"><label>Unit</label><input name="unit" placeholder="ppm / mg/L / tons" /></div><div class="field"><label>Quantity</label><input name="quantity" type="number" step="any" /></div><div class="field"><label>Quantity unit</label><input name="quantityUnit" placeholder="lb / gal / drums" /></div><div class="field"><label>Reference / manifest / BOL</label><input name="referenceNumber" spellcheck="false" /></div><div class="field"><label>Carrier / lab / receiver</label><input name="counterparty" /></div><div class="field"><label>Result / disposition</label><input name="resultStatus" /></div><div class="field span-2"><label>Notes</label><textarea name="notes" rows="4"></textarea></div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Create record</button></div></form></div></div>`;}
function environmentalInstanceModalHtml(){const d=state.modal.detail,i=d.instance,e=d.evidence||[];const work=can('environmental.work');const verify=can('environmental.verify');const statuses=Object.entries(ENV_INSTANCE_STATUS_LABELS).filter(([v])=>v!=='VERIFIED'||verify).filter(([v])=>v!=='SKIPPED'||can('environmental.manage'));return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>${escapeHtml(i.programTitle)} · ${escapeHtml(i.title)}</h3><p class="muted">${escapeHtml(i.facilityName||'Facility')} · due ${escapeHtml(formatDate(i.dueDate))}</p><div class="task-detail-badges">${taskPriorityBadge(i.priority)}${environmentalInstanceBadge(i.status,i.overdue)}</div></div><button class="close-btn" data-close-modal>×</button></div><div class="modal-body"><div id="modal-error"></div><div class="task-summary-grid"><div><span>Program</span><strong>${escapeHtml(ENV_PROGRAM_TYPE_LABELS[i.programType]||i.programType)}</strong></div><div><span>Type</span><strong>${escapeHtml(ENV_OBLIGATION_TYPE_LABELS[i.obligationType]||i.obligationType)}</strong></div><div><span>Citation / condition</span><strong>${escapeHtml(i.citation||'Not recorded')}</strong></div><div><span>Assigned</span><strong>${escapeHtml(i.assignedToName||'Unassigned')}</strong></div><div><span>Evidence</span><strong>${i.evidenceCount}${i.evidenceRequired?' required':''}</strong></div><div><span>Completed by</span><strong>${escapeHtml(i.completedByName||'—')}</strong></div></div>${work?`<section class="task-section"><h4>Work state</h4><form id="environmental-instance-form"><div class="form-grid"><div class="field"><label>Status</label><select name="status">${statuses.map(([v,l])=>`<option value="${v}" ${v===i.status?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field span-2"><label>Completion / verification notes</label><textarea name="completionNotes" rows="4">${escapeHtml(i.completionNotes||'')}</textarea></div></div><button class="primary" type="submit">Save work state</button></form></section>`:`<div class="task-description">${escapeHtml(i.completionNotes||'No completion notes recorded.')}</div>`}<section class="task-section"><h4>Evidence</h4>${e.length?`<div class="attachment-list">${e.map(a=>`<a class="attachment-item" href="${escapeHtml(a.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(a.fileName)}</strong><span>${Math.max(1,Math.round(a.sizeBytes/1024))} KB · ${escapeHtml(a.uploadedByName||'')}</span></a>`).join('')}</div>`:'<div class="empty compact">No evidence uploaded.</div>'}${work&&i.status!=='VERIFIED'?`<form id="environmental-evidence-form" class="inline-upload"><input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp,text/plain,text/csv,.xlsx,.xls" required /><button class="secondary" type="submit">Upload evidence</button></form>`:''}</section><section class="task-section"><h4>History</h4><div class="timeline">${(d.events||[]).map(x=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(x.eventType.replaceAll('.',' '))}</strong><p>${escapeHtml(x.userName)} · ${escapeHtml(formatDate(x.createdAt,true))}</p></div></div>`).join('')}</div></section></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div></div></div>`;}
function environmentalRecordDetailModalHtml(){const d=state.modal.detail,r=d.record,a=d.attachments||[];return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>${escapeHtml(r.publicId)} · ${escapeHtml(ENV_RECORD_TYPE_LABELS[r.recordType]||r.recordType)}</h3><p class="muted">${escapeHtml(r.programTitle||'Program')} · ${escapeHtml(r.facilityName||'Facility')} · ${escapeHtml(formatDate(r.recordDate))}</p></div><button class="close-btn" data-close-modal>×</button></div><div class="modal-body"><div id="modal-error"></div><div class="task-summary-grid"><div><span>Reference</span><strong>${escapeHtml(r.referenceNumber||'—')}</strong></div><div><span>Parameter</span><strong>${escapeHtml(r.parameter||'—')}</strong></div><div><span>Value</span><strong>${r.numericValue==null?'—':`${escapeHtml(r.numericValue)} ${escapeHtml(r.unit)}`}</strong></div><div><span>Quantity</span><strong>${r.quantity==null?'—':`${escapeHtml(r.quantity)} ${escapeHtml(r.quantityUnit)}`}</strong></div><div><span>Counterparty</span><strong>${escapeHtml(r.counterparty||'—')}</strong></div><div><span>Result / disposition</span><strong>${escapeHtml(r.resultStatus||'—')}</strong></div></div>${r.notes?`<div class="task-description">${escapeHtml(r.notes)}</div>`:''}<section class="task-section"><h4>Supporting files</h4>${a.length?`<div class="attachment-list">${a.map(x=>`<a class="attachment-item" href="${escapeHtml(x.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(x.fileName)}</strong><span>${Math.max(1,Math.round(x.sizeBytes/1024))} KB</span></a>`).join('')}</div>`:'<div class="empty compact">No supporting files uploaded.</div>'}${can('environmental.work')?`<form id="environmental-record-attachment-form" class="inline-upload"><input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp,text/plain,text/csv,.xlsx,.xls" required /><button class="secondary" type="submit">Add supporting file</button></form>`:''}</section></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div></div></div>`;}

function bindEnvironmentalModalActions(){
  document.querySelector('#environmental-starters-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const r=await api('/api/environmental/starter-programs',{method:'POST',body:JSON.stringify({facilityId:fd.get('facilityId')})});state.modal=null;await loadPage('environmental');setFlash('success',`${r.created} starter program${r.created===1?'':'s'} added for review.`);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#environmental-program-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),p=state.modal.program,btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;const payload={facilityId:p?.facilityId||fd.get('facilityId'),programType:fd.get('programType'),title:fd.get('title'),authority:fd.get('authority'),permitNumber:fd.get('permitNumber'),applicabilityStatus:fd.get('applicabilityStatus'),status:fd.get('status'),ownerUserId:fd.get('ownerUserId')||null,reviewDueDate:fd.get('reviewDueDate')||null,notes:fd.get('notes')};try{await api(p?`/api/environmental/programs/${encodeURIComponent(p.id)}`:'/api/environmental/programs',{method:p?'PATCH':'POST',body:JSON.stringify(payload)});state.modal=null;await loadPage('environmental');setFlash('success',p?'Program review saved.':'Environmental/DOT program created.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#environmental-obligation-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),o=state.modal.obligation,btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;const payload={programId:o?.programId||fd.get('programId'),title:fd.get('title'),obligationType:fd.get('obligationType'),citation:fd.get('citation'),authority:fd.get('authority'),recurrenceType:fd.get('recurrenceType'),customDays:fd.get('customDays')||null,firstDueDate:fd.get('firstDueDate'),evidenceRequired:fd.get('evidenceRequired')==='on',assignedToUserId:fd.get('assignedToUserId')||null,priority:fd.get('priority'),instructions:fd.get('instructions'),active:fd.get('active')==='on'};try{await api(o?`/api/environmental/obligations/${encodeURIComponent(o.id)}`:'/api/environmental/obligations',{method:o?'PATCH':'POST',body:JSON.stringify(payload)});state.modal=null;await loadPage('environmental');setFlash('success',o?'Obligation updated.':'Environmental/DOT obligation created.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#environmental-record-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const r=await api('/api/environmental/records',{method:'POST',body:JSON.stringify({programId:fd.get('programId'),recordType:fd.get('recordType'),recordDate:fd.get('recordDate'),parameter:fd.get('parameter'),numericValue:fd.get('numericValue')||null,unit:fd.get('unit'),quantity:fd.get('quantity')||null,quantityUnit:fd.get('quantityUnit'),referenceNumber:fd.get('referenceNumber'),counterparty:fd.get('counterparty'),resultStatus:fd.get('resultStatus'),notes:fd.get('notes')})});state.modal=null;await loadPage('environmental');await openEnvironmentalRecordModal(r.record.id);setFlash('success','Environmental/DOT record created.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#environmental-instance-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),id=state.modal.detail.instance.id,btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const d=await api(`/api/environmental/instances/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:fd.get('status'),completionNotes:fd.get('completionNotes')})});state.modal={type:'environmental-instance',detail:d};await loadPage('environmental');await openEnvironmentalInstanceModal(id);setFlash('success','Environmental/DOT work state saved.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#environmental-evidence-form')?.addEventListener('submit',async e=>{e.preventDefault();const id=state.modal.detail.instance.id,btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api(`/api/environmental/instances/${encodeURIComponent(id)}/evidence`,{method:'POST',body:new FormData(e.currentTarget)});await openEnvironmentalInstanceModal(id);setFlash('success','Evidence uploaded.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#environmental-record-attachment-form')?.addEventListener('submit',async e=>{e.preventDefault();const id=state.modal.detail.record.id,btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api(`/api/environmental/records/${encodeURIComponent(id)}/attachments`,{method:'POST',body:new FormData(e.currentTarget)});await openEnvironmentalRecordModal(id);setFlash('success','Supporting file uploaded.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
}

function renderContractors(){
  const d=state.data.contractors;if(!d)return shell('<div class="loading"><div class="spinner"></div></div>');const c=d.counts||{};
  shell(`<div class="page-head"><div><h2>Contractors & visitors</h2><p>Control contractor approval, insurance and credentials, site orientation, temporary facility access, visitor check-in, and linked safety history.</p></div><div class="page-actions">${can('contractors.manage')?'<button class="secondary" id="new-contractor-company">Add contractor</button>':''}${can('contractors.access')?'<button class="secondary" id="new-contractor-access">Request access</button>':''}${can('visitors.manage')?'<button class="primary" id="new-visitor">Pre-register visitor</button>':''}</div></div>
    <div class="alert info">Approving a contractor or access pass records an internal authorization decision. Organizations remain responsible for determining required insurance, qualifications, training, host-employer coordination, site rules, and regulatory obligations for the work being performed.</div>
    <div class="cards task-stats report-stats"><div class="stat-card"><div class="label">Contractor companies</div><div class="value">${c.companies||0}</div><div class="sub">${c.pendingCompanies||0} pending approval</div></div><div class="stat-card"><div class="label">Active workers</div><div class="value">${c.activeWorkers||0}</div><div class="sub">Contractor personnel in registry</div></div><div class="stat-card"><div class="label">Credential attention</div><div class="value ${(c.expiredDocuments||c.expiringDocuments)?'danger-text':''}">${c.expiredDocuments||0} / ${c.expiringDocuments||0}</div><div class="sub">Expired / expiring within 30 days</div></div><div class="stat-card"><div class="label">Visitors on site</div><div class="value">${c.visitorsOnSite||0}</div><div class="sub">Currently checked in</div></div></div>
    <section class="panel"><div class="panel-head"><h3>Contractor companies</h3></div>${d.companies?.length?`<div class="table-wrap"><table><thead><tr><th>Company</th><th>Scope</th><th>Workers</th><th>Credentials</th><th>Access</th><th>Status</th></tr></thead><tbody>${d.companies.map(x=>`<tr class="clickable" data-open-contractor-company="${escapeHtml(x.id)}"><td><strong>${escapeHtml(x.name)}</strong><div class="muted">${escapeHtml(x.publicId)}${x.contactName?` · ${escapeHtml(x.contactName)}`:''}</div></td><td>${escapeHtml(x.scopeOfWork||'—')}</td><td>${x.workerCount}</td><td>${x.expiredDocumentCount?`<span class="badge red">${x.expiredDocumentCount} expired</span>`:`${x.documentCount} file${x.documentCount===1?'':'s'}`}</td><td>${x.pendingAccessCount?`<span class="badge amber">${x.pendingAccessCount} pending</span>`:'—'}</td><td>${contractorCompanyBadge(x.status)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No contractor companies have been added.</div>'}</section>
    <section class="panel"><div class="panel-head"><h3>Temporary contractor access</h3></div>${d.accessPasses?.length?`<div class="table-wrap"><table><thead><tr><th>Worker</th><th>Facility</th><th>Access window</th><th>Purpose</th><th>Status</th></tr></thead><tbody>${d.accessPasses.map(x=>`<tr class="clickable" data-open-contractor-access="${escapeHtml(x.id)}"><td><strong>${escapeHtml(x.workerName||'—')}</strong><div class="muted">${escapeHtml(x.companyName||'')}</div></td><td>${escapeHtml(x.facilityName||'—')}</td><td>${escapeHtml(formatDate(x.startDate))} – ${escapeHtml(formatDate(x.endDate))}</td><td>${escapeHtml(x.purpose)}</td><td>${contractorAccessBadge(x.status)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No contractor access requests.</div>'}</section>
    <section class="panel"><div class="panel-head"><h3>Visitors</h3></div>${d.visitors?.length?`<div class="table-wrap"><table><thead><tr><th>Visitor</th><th>Facility</th><th>Host</th><th>Purpose</th><th>Status</th></tr></thead><tbody>${d.visitors.map(v=>`<tr class="clickable" data-open-visitor="${escapeHtml(v.id)}"><td><strong>${escapeHtml(v.visitorName)}</strong><div class="muted">${escapeHtml(v.visitorCompany||v.publicId)}</div></td><td>${escapeHtml(v.facilityName||'—')}</td><td>${escapeHtml(v.hostName||'Unassigned')}</td><td>${escapeHtml(v.purpose)}</td><td>${visitorBadge(v.status)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No visitor records.</div>'}</section>
    <div class="two-col"><section class="panel"><div class="panel-head"><h3>Credential expirations</h3></div>${d.documents?.filter(x=>x.expired||x.expiringSoon).length?`<div class="task-list">${d.documents.filter(x=>x.expired||x.expiringSoon).slice(0,20).map(x=>`<a class="task-row" href="${escapeHtml(x.url)}" target="_blank" rel="noopener"><div class="task-row-main"><strong>${escapeHtml(x.title)}</strong><span>${escapeHtml(CONTRACTOR_DOCUMENT_TYPE_LABELS[x.documentType]||x.documentType)}${x.workerName?` · ${escapeHtml(x.workerName)}`:''}</span></div><div class="task-row-meta"><span class="badge ${x.expired?'red':'amber'}">${x.expired?'Expired':'Expires'} ${escapeHtml(formatDate(x.expirationDate))}</span></div></a>`).join('')}</div>`:'<div class="empty">No expired or near-expiration contractor documents.</div>'}</section><section class="panel"><div class="panel-head"><h3>Safety history</h3></div>${d.safetyEvents?.length?`<div class="activity">${d.safetyEvents.slice(0,20).map(e=>`<div class="activity-item"><span class="activity-dot"></span><div><strong>${escapeHtml(CONTRACTOR_EVENT_TYPE_LABELS[e.eventType]||e.eventType)} · ${escapeHtml(e.companyName||'Contractor')}</strong><p>${escapeHtml(e.summary)}${e.workerName?` · ${escapeHtml(e.workerName)}`:''}</p></div><time>${escapeHtml(formatDate(e.eventDate))}</time></div>`).join('')}</div>`:'<div class="empty">No linked contractor safety events.</div>'}</section></div>`);
  document.querySelector('#new-contractor-company')?.addEventListener('click',()=>{state.modal={type:'contractor-company-create'};render();bindContractorModalActions();});
  document.querySelector('#new-contractor-access')?.addEventListener('click',()=>{state.modal={type:'contractor-access-create'};render();bindContractorModalActions();});
  document.querySelector('#new-visitor')?.addEventListener('click',()=>{state.modal={type:'visitor-create'};render();bindContractorModalActions();});
  document.querySelectorAll('[data-open-contractor-company]').forEach(r=>r.addEventListener('click',()=>openContractorCompanyModal(r.dataset.openContractorCompany)));
  document.querySelectorAll('[data-open-contractor-access]').forEach(r=>r.addEventListener('click',()=>openContractorAccessModal(r.dataset.openContractorAccess)));
  document.querySelectorAll('[data-open-visitor]').forEach(r=>r.addEventListener('click',()=>openVisitorModal(r.dataset.openVisitor)));
}
async function refreshContractorData(){state.data.contractors=await api('/api/contractors');state.data.facilities=state.data.contractors.facilities||[];}

function contractorCompanyCreateModalHtml(){return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>Add contractor company</h3><p class="muted">Create the vendor record and define the facilities it may support.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="contractor-company-create-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid"><div class="field span-2"><label>Company name</label><input name="name" required /></div><div class="field"><label>Trade name</label><input name="tradeName" /></div><div class="field"><label>Vendor number</label><input name="vendorNumber" spellcheck="false" /></div><div class="field"><label>Primary contact</label><input name="contactName" /></div><div class="field"><label>Contact email</label><input name="contactEmail" type="email" /></div><div class="field"><label>Contact phone</label><input name="contactPhone" spellcheck="false" /></div><div class="field span-2"><label>Scope of work</label><textarea name="scopeOfWork" rows="3"></textarea></div><div class="field span-2"><label>Authorized facility scope</label>${contractorFacilityChecks()}</div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Create contractor</button></div></form></div></div>`;}
function contractorAccessCreateModalHtml(workerId=''){return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><div><h3>Request contractor access</h3><p class="muted">Approval checks company status, insurance, site orientation, and credential expiration.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="contractor-access-create-form"><div class="modal-body"><div id="modal-error"></div><div class="field"><label>Contractor worker</label><select name="workerId" required><option value="">Select worker</option>${contractorWorkerOptions(workerId)}</select></div><div class="field"><label>Facility</label><select name="facilityId" required>${contractorFacilityOptions()}</select></div><div class="form-grid"><div class="field"><label>Start date</label><input type="date" name="startDate" required /></div><div class="field"><label>End date</label><input type="date" name="endDate" required /></div></div><div class="field"><label>Host / sponsor</label><select name="hostUserId">${contractorPersonOptions('','No host assigned')}</select></div><div class="field"><label>Work area</label><input name="workArea" /></div><div class="field"><label>Purpose / work scope</label><textarea name="purpose" rows="3" required></textarea></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Create access request</button></div></form></div></div>`;}
function visitorCreateModalHtml(){return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><div><h3>Pre-register visitor</h3><p class="muted">Visitor check-in will require a recorded site-safety briefing acknowledgment.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="visitor-create-form"><div class="modal-body"><div id="modal-error"></div><div class="field"><label>Visitor name</label><input name="visitorName" autocapitalize="words" required /></div><div class="field"><label>Company</label><input name="visitorCompany" autocapitalize="words" /></div><div class="field"><label>Facility</label><select name="facilityId" required>${contractorFacilityOptions()}</select></div><div class="field"><label>Host</label><select name="hostUserId">${contractorPersonOptions('','No host assigned')}</select></div><div class="field"><label>Purpose</label><textarea name="purpose" rows="3" required></textarea></div><div class="form-grid"><div class="field"><label>Planned arrival</label><input type="datetime-local" name="plannedArrival" /></div><div class="field"><label>Planned departure</label><input type="datetime-local" name="plannedDeparture" /></div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Pre-register</button></div></form></div></div>`;}
function contractorOrientationModalHtml(){const w=state.modal.worker;return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><div><h3>Record site orientation</h3><p class="muted">${escapeHtml(w.name)} · ${escapeHtml(w.companyName||'Contractor')}</p></div><button class="close-btn" data-close-modal>×</button></div><form id="contractor-orientation-form"><div class="modal-body"><div id="modal-error"></div><div class="field"><label>Facility</label><select name="facilityId" required>${contractorFacilityOptions()}</select></div><div class="field"><label>Orientation</label><input name="orientationName" value="Site contractor safety orientation" required /></div><div class="form-grid"><div class="field"><label>Orientation version</label><input name="orientationVersion" /></div><div class="field"><label>Safety rules version</label><input name="safetyRulesVersion" /></div><div class="field"><label>Completed date</label><input type="date" name="completedDate" value="${new Date().toISOString().slice(0,10)}" required /></div><div class="field"><label>Expiration date</label><input type="date" name="expirationDate" /></div></div><label><input type="checkbox" name="safetyRulesAcknowledged" /> Worker acknowledged the current site safety rules</label><div class="field"><label>Notes</label><textarea name="notes" rows="3"></textarea></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Record orientation</button></div></form></div></div>`;}
function contractorDocumentModalHtml(){const t=state.modal.target;return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><div><h3>Upload contractor document</h3><p class="muted">${escapeHtml(t.name||'Contractor record')}</p></div><button class="close-btn" data-close-modal>×</button></div><form id="contractor-document-form"><div class="modal-body"><div id="modal-error"></div><div class="field"><label>Document type</label><select name="documentType">${Object.entries(CONTRACTOR_DOCUMENT_TYPE_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Title</label><input name="title" required /></div><div class="field"><label>Issuer</label><input name="issuer" /></div><div class="field"><label>Document number</label><input name="documentNumber" spellcheck="false" /></div><div class="form-grid"><div class="field"><label>Issue date</label><input type="date" name="issueDate" /></div><div class="field"><label>Expiration date</label><input type="date" name="expirationDate" /></div></div><div class="field"><label>File</label><input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp" required /></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Upload</button></div></form></div></div>`;}
function contractorSafetyEventModalHtml(){const c=state.modal.company;return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><div><h3>Add contractor safety history</h3><p class="muted">${escapeHtml(c.name)}</p></div><button class="close-btn" data-close-modal>×</button></div><form id="contractor-safety-event-form"><div class="modal-body"><div id="modal-error"></div><div class="field"><label>Worker</label><select name="workerId"><option value="">Company-level event</option>${(state.modal.detail?.workers||[]).map(w=>`<option value="${escapeHtml(w.id)}">${escapeHtml(w.name)}</option>`).join('')}</select></div><div class="field"><label>Facility</label><select name="facilityId"><option value="">Not specified</option>${contractorFacilityOptions()}</select></div><div class="field"><label>Event type</label><select name="eventType">${Object.entries(CONTRACTOR_EVENT_TYPE_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Event date</label><input type="date" name="eventDate" value="${new Date().toISOString().slice(0,10)}" required /></div><div class="field"><label>Summary</label><textarea name="summary" rows="3" required></textarea></div><div class="field"><label>Notes</label><textarea name="notes" rows="3"></textarea></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Add event</button></div></form></div></div>`;}

function contractorCompanyDetailModalHtml(){const d=state.modal.detail,c=d.company;return `<div class="modal-backdrop"><div class="modal corrective-modal document-modal"><div class="modal-head"><div><h3>${escapeHtml(c.publicId)} · ${escapeHtml(c.name)}</h3><p class="muted">${escapeHtml(c.scopeOfWork||'No scope recorded')}</p><div class="task-detail-badges">${contractorCompanyBadge(c.status)}${c.expiredDocumentCount?`<span class="badge red">${c.expiredDocumentCount} expired document${c.expiredDocumentCount===1?'':'s'}</span>`:''}</div></div><button class="close-btn" data-close-modal>×</button></div><div class="modal-body"><div id="modal-error"></div>
    <section class="task-section"><div class="task-summary-grid"><div><span>Contact</span><strong>${escapeHtml(c.contactName||'Not recorded')}</strong></div><div><span>Email / phone</span><strong>${escapeHtml([c.contactEmail,c.contactPhone].filter(Boolean).join(' · ')||'Not recorded')}</strong></div><div><span>Facilities</span><strong>${d.facilities.map(f=>escapeHtml(f.name)).join(', ')||'None'}</strong></div><div><span>Approved by</span><strong>${escapeHtml(c.approvedByName||'Not approved')}</strong></div></div>${can('contractors.approve')&&c.status==='PENDING'?'<div class="button-row"><button class="primary" id="approve-contractor-company">Approve contractor</button><button class="secondary" id="reject-contractor-company">Reject</button></div>':''}</section>
    <section class="task-section"><div class="panel-head"><h4>Workers</h4>${can('contractors.manage')?'<button class="secondary" id="add-contractor-worker">Add worker</button>':''}</div>${d.workers.length?`<div class="table-wrap"><table><thead><tr><th>Worker</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>${d.workers.map(w=>`<tr><td><strong>${escapeHtml(w.name)}</strong><div class="muted">${escapeHtml(w.email||w.publicId)}</div></td><td>${escapeHtml(w.jobTitle||'—')}</td><td><span class="badge ${w.status==='ACTIVE'?'green':w.status==='SUSPENDED'?'red':''}">${escapeHtml(CONTRACTOR_WORKER_STATUS_LABELS[w.status]||w.status)}</span></td><td>${can('contractors.access')?`<button class="ghost" data-orient-contractor-worker="${escapeHtml(w.id)}">Orientation</button> <button class="ghost" data-access-contractor-worker="${escapeHtml(w.id)}">Access</button>`:''}${can('contractors.manage')?` <button class="ghost" data-upload-worker-document="${escapeHtml(w.id)}">Credential</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty compact">No contractor workers.</div>'}</section>
    <section class="task-section"><div class="panel-head"><h4>Insurance & credentials</h4>${can('contractors.manage')?'<button class="secondary" id="upload-company-document">Upload company document</button>':''}</div>${d.documents.length?`<div class="attachment-list">${d.documents.map(x=>`<a class="attachment-item" href="${escapeHtml(x.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(x.title)}</strong><span>${escapeHtml(CONTRACTOR_DOCUMENT_TYPE_LABELS[x.documentType]||x.documentType)}${x.workerName?` · ${escapeHtml(x.workerName)}`:''}${x.expirationDate?` · ${x.expired?'Expired':'Expires'} ${escapeHtml(formatDate(x.expirationDate))}`:''}</span></a>`).join('')}</div>`:'<div class="empty compact">No contractor documents uploaded.</div>'}</section>
    <section class="task-section"><h4>Site orientations</h4>${d.orientations.length?`<div class="table-wrap"><table><thead><tr><th>Worker</th><th>Facility</th><th>Orientation</th><th>Completed</th><th>Rules</th></tr></thead><tbody>${d.orientations.map(o=>`<tr><td>${escapeHtml(o.workerName||'—')}</td><td>${escapeHtml(o.facilityName||'—')}</td><td>${escapeHtml(o.orientationName)}</td><td>${escapeHtml(formatDate(o.completedDate))}${o.expirationDate?`<div class="muted">Expires ${escapeHtml(formatDate(o.expirationDate))}</div>`:''}</td><td>${o.safetyRulesAcknowledged?'<span class="badge green">Acknowledged</span>':'<span class="badge red">Not acknowledged</span>'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty compact">No site orientations recorded.</div>'}</section>
    <section class="task-section"><div class="panel-head"><h4>Safety history</h4>${can('contractors.manage')?'<button class="secondary" id="add-contractor-safety-event">Add history item</button>':''}</div>${d.safetyEvents.length?`<div class="activity">${d.safetyEvents.map(e=>`<div class="activity-item"><span class="activity-dot"></span><div><strong>${escapeHtml(CONTRACTOR_EVENT_TYPE_LABELS[e.eventType]||e.eventType)}${e.workerName?` · ${escapeHtml(e.workerName)}`:''}</strong><p>${escapeHtml(e.summary)}</p></div><time>${escapeHtml(formatDate(e.eventDate))}</time></div>`).join('')}</div>`:'<div class="empty compact">No safety-history items linked.</div>'}</section>
    <section class="task-section"><h4>Activity</h4>${d.events.length?`<div class="timeline">${d.events.map(e=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.',' · '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt,true))}</p></div></div>`).join('')}</div>`:'<div class="empty compact">No activity yet.</div>'}</section>
  </div><div class="modal-foot"><button class="secondary" data-close-modal>Close</button></div></div></div>`;}
function contractorAccessDetailModalHtml(){const d=state.modal.detail,a=d.accessPass;return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>${escapeHtml(a.publicId)} · ${escapeHtml(a.workerName||'Contractor access')}</h3><p class="muted">${escapeHtml(a.companyName||'')} · ${escapeHtml(a.facilityName||'')}</p><div class="task-detail-badges">${contractorAccessBadge(a.status)}</div></div><button class="close-btn" data-close-modal>×</button></div><div class="modal-body"><div id="modal-error"></div><div class="task-summary-grid"><div><span>Access window</span><strong>${escapeHtml(formatDate(a.startDate))} – ${escapeHtml(formatDate(a.endDate))}</strong></div><div><span>Host</span><strong>${escapeHtml(a.hostName||'Unassigned')}</strong></div><div><span>Badge</span><strong>${escapeHtml(a.badgeNumber||'Not assigned')}</strong></div><div><span>Approved by</span><strong>${escapeHtml(a.approvedByName||'Not approved')}</strong></div></div><div class="task-description">${escapeHtml(a.purpose)}${a.workArea?`\nWork area: ${escapeHtml(a.workArea)}`:''}</div>${d.blockers?.length?`<div class="alert error"><strong>Approval blockers</strong><ul>${d.blockers.map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ul></div>`:'<div class="alert success">Current recorded prerequisites pass the access checks.</div>'}${can('contractors.approve')&&a.status==='PENDING'?`<form id="contractor-access-decision-form"><div class="field"><label>Badge number</label><input name="badgeNumber" spellcheck="false" value="${escapeHtml(a.badgeNumber||'')}" /></div><div class="field"><label>Approval notes</label><textarea name="approvalNotes" rows="3"></textarea></div><div class="button-row"><button class="primary" type="submit" name="decision" value="APPROVED">Approve access</button><button class="secondary" type="submit" name="decision" value="DENIED">Deny access</button></div></form>`:''}${can('contractors.approve')&&a.status==='APPROVED'?'<button class="secondary" id="revoke-contractor-access">Revoke access</button>':''}<section class="task-section"><h4>History</h4>${d.events?.length?`<div class="timeline">${d.events.map(e=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.',' · '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt,true))}</p></div></div>`).join('')}</div>`:'<div class="empty compact">No history yet.</div>'}</section></div><div class="modal-foot"><button class="secondary" data-close-modal>Close</button></div></div></div>`;}
function visitorDetailModalHtml(){const d=state.modal.detail,v=d.visitor;return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><div><h3>${escapeHtml(v.publicId)} · ${escapeHtml(v.visitorName)}</h3><p class="muted">${escapeHtml(v.visitorCompany||'Visitor')} · ${escapeHtml(v.facilityName||'')}</p>${visitorBadge(v.status)}</div><button class="close-btn" data-close-modal>×</button></div><div class="modal-body"><div id="modal-error"></div><div class="task-summary-grid"><div><span>Host</span><strong>${escapeHtml(v.hostName||'Unassigned')}</strong></div><div><span>Purpose</span><strong>${escapeHtml(v.purpose)}</strong></div><div><span>Badge</span><strong>${escapeHtml(v.badgeNumber||'Not assigned')}</strong></div><div><span>Safety briefing</span><strong>${v.safetyBriefingAcknowledged?'Acknowledged':'Not acknowledged'}</strong></div></div>${can('visitors.manage')&&v.status==='PRE_REGISTERED'?`<form id="visitor-checkin-form"><label><input type="checkbox" name="safetyBriefingAcknowledged" ${v.safetyBriefingAcknowledged?'checked':''}/> Visitor acknowledged site safety briefing</label><div class="field"><label>Safety briefing version</label><input name="safetyBriefingVersion" value="${escapeHtml(v.safetyBriefingVersion||'')}" /></div><div class="field"><label>Badge number</label><input name="badgeNumber" spellcheck="false" value="${escapeHtml(v.badgeNumber||'')}" /></div><button class="primary" type="submit">Check in visitor</button></form>`:''}${can('visitors.manage')&&v.status==='CHECKED_IN'?'<button class="primary" id="visitor-checkout">Check out visitor</button>':''}<section class="task-section"><h4>History</h4>${d.events?.length?`<div class="timeline">${d.events.map(e=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.',' · '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt,true))}</p></div></div>`).join('')}</div>`:'<div class="empty compact">No history yet.</div>'}</section></div><div class="modal-foot"><button class="secondary" data-close-modal>Close</button></div></div></div>`;}

async function openContractorCompanyModal(id){try{const detail=await api(`/api/contractors/companies/${encodeURIComponent(id)}`);state.modal={type:'contractor-company-detail',detail};render();bindContractorModalActions();}catch(err){setFlash('error',err.message);}}
async function openContractorAccessModal(id){try{const detail=await api(`/api/contractors/access-passes/${encodeURIComponent(id)}`);state.modal={type:'contractor-access-detail',detail};render();bindContractorModalActions();}catch(err){setFlash('error',err.message);}}
async function openVisitorModal(id){try{const detail=await api(`/api/contractors/visitors/${encodeURIComponent(id)}`);state.modal={type:'visitor-detail',detail};render();bindContractorModalActions();}catch(err){setFlash('error',err.message);}}

function bindContractorModalActions(){
  document.querySelector('#contractor-company-create-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/contractors/companies',{method:'POST',body:JSON.stringify({name:fd.get('name'),tradeName:fd.get('tradeName'),vendorNumber:fd.get('vendorNumber'),contactName:fd.get('contactName'),contactEmail:fd.get('contactEmail'),contactPhone:fd.get('contactPhone'),scopeOfWork:fd.get('scopeOfWork'),facilityIds:fd.getAll('facilityId')})});state.modal=null;await loadPage('contractors');setFlash('success','Contractor company added.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#contractor-access-create-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const r=await api('/api/contractors/access-passes',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await refreshContractorData();await openContractorAccessModal(r.accessPass.id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#visitor-create-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const r=await api('/api/contractors/visitors',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await refreshContractorData();await openVisitorModal(r.visitor.id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#add-contractor-worker')?.addEventListener('click',()=>{const d=state.modal.detail;const name=prompt('Contractor worker name');if(!name)return;const jobTitle=prompt('Job title / trade (optional)')||'';(async()=>{try{await api(`/api/contractors/companies/${encodeURIComponent(d.company.id)}/workers`,{method:'POST',body:JSON.stringify({name,jobTitle})});await refreshContractorData();await openContractorCompanyModal(d.company.id);}catch(err){setFlash('error',err.message);}})();});
  document.querySelector('#upload-company-document')?.addEventListener('click',()=>{const d=state.modal.detail;state.modal={type:'contractor-document-upload',target:{kind:'company',id:d.company.id,name:d.company.name},returnCompanyId:d.company.id};render();bindContractorModalActions();});
  document.querySelectorAll('[data-upload-worker-document]').forEach(b=>b.addEventListener('click',()=>{const d=state.modal.detail,w=d.workers.find(x=>x.id===b.dataset.uploadWorkerDocument);state.modal={type:'contractor-document-upload',target:{kind:'worker',id:w.id,name:w.name},returnCompanyId:d.company.id};render();bindContractorModalActions();}));
  document.querySelectorAll('[data-orient-contractor-worker]').forEach(b=>b.addEventListener('click',()=>{const d=state.modal.detail,w=d.workers.find(x=>x.id===b.dataset.orientContractorWorker);state.modal={type:'contractor-orientation',worker:w,returnCompanyId:d.company.id};render();bindContractorModalActions();}));
  document.querySelectorAll('[data-access-contractor-worker]').forEach(b=>b.addEventListener('click',()=>{const d=state.modal.detail;state.modal={type:'contractor-access-create',workerId:b.dataset.accessContractorWorker};render();bindContractorModalActions();}));
  document.querySelector('#approve-contractor-company')?.addEventListener('click',async()=>{const id=state.modal.detail.company.id;try{await api(`/api/contractors/companies/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'APPROVED'})});await refreshContractorData();await openContractorCompanyModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;}});
  document.querySelector('#reject-contractor-company')?.addEventListener('click',async()=>{const id=state.modal.detail.company.id;if(!confirm('Reject this contractor company?'))return;try{await api(`/api/contractors/companies/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'REJECTED'})});await refreshContractorData();await openContractorCompanyModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;}});
  document.querySelector('#contractor-document-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;const m=state.modal;const path=m.target.kind==='company'?`/api/contractors/companies/${encodeURIComponent(m.target.id)}/documents`:`/api/contractors/workers/${encodeURIComponent(m.target.id)}/documents`;try{await api(path,{method:'POST',body:fd});await refreshContractorData();await openContractorCompanyModal(m.returnCompanyId);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#contractor-orientation-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;const m=state.modal;try{await api(`/api/contractors/workers/${encodeURIComponent(m.worker.id)}/orientations`,{method:'POST',body:JSON.stringify({facilityId:fd.get('facilityId'),orientationName:fd.get('orientationName'),orientationVersion:fd.get('orientationVersion'),safetyRulesVersion:fd.get('safetyRulesVersion'),safetyRulesAcknowledged:fd.get('safetyRulesAcknowledged')==='on',completedDate:fd.get('completedDate'),expirationDate:fd.get('expirationDate')||null,notes:fd.get('notes')})});await refreshContractorData();await openContractorCompanyModal(m.returnCompanyId);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#add-contractor-safety-event')?.addEventListener('click',()=>{const d=state.modal.detail;state.modal={type:'contractor-safety-event',company:d.company,detail:d};render();bindContractorModalActions();});
  document.querySelector('#contractor-safety-event-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;const m=state.modal;try{await api('/api/contractors/safety-events',{method:'POST',body:JSON.stringify({companyId:m.company.id,workerId:fd.get('workerId')||null,facilityId:fd.get('facilityId')||null,eventType:fd.get('eventType'),eventDate:fd.get('eventDate'),summary:fd.get('summary'),notes:fd.get('notes')})});await refreshContractorData();await openContractorCompanyModal(m.company.id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#contractor-access-decision-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),submitter=e.submitter,decision=submitter?.value||'APPROVED';submitter.disabled=true;const id=state.modal.detail.accessPass.id;try{await api(`/api/contractors/access-passes/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:decision,badgeNumber:fd.get('badgeNumber'),approvalNotes:fd.get('approvalNotes')})});await refreshContractorData();await openContractorAccessModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;submitter.disabled=false;}});
  document.querySelector('#revoke-contractor-access')?.addEventListener('click',async()=>{const id=state.modal.detail.accessPass.id;if(!confirm('Revoke this contractor access pass?'))return;try{await api(`/api/contractors/access-passes/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'REVOKED',approvalNotes:'Revoked from contractor access workspace.'})});await refreshContractorData();await openContractorAccessModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;}});
  document.querySelector('#visitor-checkin-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;const id=state.modal.detail.visitor.id;try{await api(`/api/contractors/visitors/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'CHECKED_IN',safetyBriefingAcknowledged:fd.get('safetyBriefingAcknowledged')==='on',safetyBriefingVersion:fd.get('safetyBriefingVersion'),badgeNumber:fd.get('badgeNumber')})});await refreshContractorData();await openVisitorModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#visitor-checkout')?.addEventListener('click',async()=>{const id=state.modal.detail.visitor.id;try{await api(`/api/contractors/visitors/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'CHECKED_OUT'})});await refreshContractorData();await openVisitorModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;}});
}


const EMERGENCY_PLAN_STATUS_LABELS = { DRAFT:'Draft', ACTIVE:'Active', ARCHIVED:'Archived' };
const EMERGENCY_DRILL_TYPE_LABELS = { EVACUATION:'Evacuation', FIRE:'Fire', SEVERE_WEATHER:'Severe weather', CHEMICAL_RELEASE:'Chemical release', MEDICAL:'Medical emergency', ACTIVE_THREAT:'Active threat', OTHER:'Other' };
const EMERGENCY_DRILL_STATUS_LABELS = { SCHEDULED:'Scheduled', IN_PROGRESS:'In progress', COMPLETED:'Awaiting verification', VERIFIED:'Verified', CANCELLED:'Cancelled' };
const EMERGENCY_RECURRENCE_LABELS = { ONE_TIME:'One time', MONTHLY:'Monthly', QUARTERLY:'Quarterly', SEMIANNUAL:'Every 6 months', ANNUAL:'Annual', CUSTOM_DAYS:'Custom days' };
const EMERGENCY_PARTICIPANT_LABELS = { PENDING:'Pending', ACCOUNTED:'Accounted', MISSING:'Missing', EXCUSED:'Excused' };

function emergencyStatusBadge(status, overdue=false){
  const cls = overdue || status==='MISSING' ? 'red' : ['ACTIVE','VERIFIED','ACCOUNTED'].includes(status) ? 'green' : ['COMPLETED','IN_PROGRESS'].includes(status) ? 'amber' : '';
  const label = EMERGENCY_DRILL_STATUS_LABELS[status] || EMERGENCY_PLAN_STATUS_LABELS[status] || EMERGENCY_PARTICIPANT_LABELS[status] || status;
  return `<span class="badge ${cls}">${escapeHtml(overdue && status==='SCHEDULED' ? 'Overdue' : label)}</span>`;
}
function emergencyFacilityOptions(selected=''){return (state.data.facilities||[]).map(f=>`<option value="${escapeHtml(f.id)}" ${f.id===selected?'selected':''}>${escapeHtml(f.name)}</option>`).join('');}
function emergencyPersonOptions(selected='', blank='Unassigned'){return `<option value="">${escapeHtml(blank)}</option>${(state.data.emergencyPeople||[]).map(p=>`<option value="${escapeHtml(p.userId)}" ${p.userId===selected?'selected':''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}`;}
function emergencyDrillTypeOptions(selected='EVACUATION'){return Object.entries(EMERGENCY_DRILL_TYPE_LABELS).map(([v,l])=>`<option value="${v}" ${v===selected?'selected':''}>${escapeHtml(l)}</option>`).join('');}
function emergencyRecurrenceOptions(selected='ONE_TIME'){return Object.entries(EMERGENCY_RECURRENCE_LABELS).map(([v,l])=>`<option value="${v}" ${v===selected?'selected':''}>${escapeHtml(l)}</option>`).join('');}
async function refreshEmergencyData(){ state.data.emergency = await api('/api/emergency'); }

function emergencyDrillTableHtml(drills){
  if(!drills.length) return '<div class="empty">No emergency drills are scheduled yet.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Drill</th><th>Facility</th><th>Date</th><th>Lead</th><th>Accountability</th><th>Status</th></tr></thead><tbody>${drills.map(d=>`<tr class="clickable" data-open-emergency-drill="${escapeHtml(d.id)}"><td><strong>${escapeHtml(d.publicId)} · ${escapeHtml(d.title)}</strong><div class="muted">${escapeHtml(EMERGENCY_DRILL_TYPE_LABELS[d.drillType]||d.drillType)}${d.findingCount?` · ${d.findingCount} finding${d.findingCount===1?'':'s'}`:''}</div></td><td>${escapeHtml(d.facilityName||'—')}</td><td>${escapeHtml(formatDate(d.scheduledDate))}</td><td>${escapeHtml(d.leadName||'Unassigned')}</td><td>${d.participantCount?`${d.accountedCount}/${d.participantCount} accounted${d.missingCount?` · <span class="danger-text">${d.missingCount} missing</span>`:''}`:'No roster'}</td><td>${emergencyStatusBadge(d.status,d.overdue)}</td></tr>`).join('')}</tbody></table></div>`;
}

function renderEmergency(){
  const e=state.data.emergency||{plans:[],contacts:[],musterPoints:[],schedules:[],drills:[]};
  const plans=e.plans||[], contacts=e.contacts||[], musters=e.musterPoints||[], schedules=e.schedules||[], drills=e.drills||[];
  const activeDrills=drills.filter((d)=>!['VERIFIED','CANCELLED'].includes(d.status));
  const urgent=activeDrills.filter((d)=>d.missingCount>0 || d.overdue);
  shell(`
    <div class="page-head"><div><h2>Emergency setup & drill history</h2><p>Run scheduled drills from Safety Work. Use this screen to maintain plans, contacts, muster points, recurring schedules, and complete drill history.</p></div><div class="page-actions"><button class="secondary" data-go-safety-work>Open Safety Work</button>${can('emergency.manage')?'<button class="primary" id="new-emergency-drill">Schedule drill</button>':''}</div></div>
    <div class="simple-workflow"><span><b>1</b> Prepare</span><span><b>2</b> Run drill</span><span><b>3</b> Account for people</span><span><b>4</b> Fix findings</span><span><b>5</b> Verify</span></div>
    ${urgent.length?`<div class="alert warning"><strong>${urgent.length} drill${urgent.length===1?'':'s'} need attention.</strong> Resolve overdue drills or missing participant accountability from Safety Work.</div>`:''}
    <section class="panel"><div class="panel-head"><div><h3>Drills needing action</h3><p class="muted">Open a drill to run it, account for participants, record findings, or verify completion.</p></div></div>${activeDrills.length?emergencyDrillTableHtml(activeDrills):'<div class="empty-action"><strong>No emergency drills need action.</strong></div>'}</section>
    <section class="panel"><div class="panel-head"><h3>Drill history</h3></div>${emergencyDrillTableHtml(drills)}</section>
    ${can('emergency.manage')?`<details class="setup-details"><summary>Emergency plan & drill setup</summary><div class="setup-details-body">
      <div class="button-row"><button class="secondary" id="new-emergency-plan">Emergency plan</button><button class="secondary" id="new-emergency-contact">Contact</button><button class="secondary" id="new-muster-point">Muster point</button><button class="secondary" id="new-drill-schedule">Recurring drill schedule</button><button class="secondary" id="generate-emergency-drills">Generate next 30 days</button></div>
      <section class="panel"><div class="panel-head"><h3>Emergency Action Plans</h3></div>${plans.length?`<div class="table-wrap"><table><thead><tr><th>Plan</th><th>Facility</th><th>Coordinator</th><th>Review due</th><th>Status</th><th></th></tr></thead><tbody>${plans.map(p=>`<tr><td><strong>${escapeHtml(p.title)}</strong></td><td>${escapeHtml(p.facilityName||'—')}</td><td>${escapeHtml(p.coordinatorName||'Unassigned')}</td><td>${escapeHtml(formatDate(p.reviewDueDate))}${p.reviewOverdue?' <span class="badge red">Overdue</span>':''}</td><td>${emergencyStatusBadge(p.status)}</td><td><button class="ghost" data-edit-emergency-plan="${escapeHtml(p.id)}">Edit</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No emergency plan entered yet.</div>'}</section>
      <div class="two-col">
        <section class="panel"><div class="panel-head"><h3>Emergency contacts</h3></div>${contacts.filter(c=>c.active).length?`<div class="task-list">${contacts.filter(c=>c.active).map(c=>`<div class="task-row"><div class="task-row-main"><strong>${escapeHtml(c.name)}</strong><span>${escapeHtml(c.facilityName||'—')} · ${escapeHtml(c.contactRole||c.contactType)}</span></div><button class="ghost" data-deactivate-emergency-contact="${escapeHtml(c.id)}">Deactivate</button></div>`).join('')}</div>`:'<div class="empty">No active contacts.</div>'}</section>
        <section class="panel"><div class="panel-head"><h3>Muster points</h3></div>${musters.filter(m=>m.active).length?`<div class="task-list">${musters.filter(m=>m.active).map(m=>`<div class="task-row"><div class="task-row-main"><strong>${escapeHtml(m.name)}</strong><span>${escapeHtml(m.facilityName||'—')} · ${escapeHtml(m.locationDescription)}</span></div><button class="ghost" data-deactivate-muster="${escapeHtml(m.id)}">Deactivate</button></div>`).join('')}</div>`:'<div class="empty">No active muster points.</div>'}</section>
      </div>
      <section class="panel"><div class="panel-head"><h3>Recurring drill schedules</h3></div>${schedules.length?`<div class="table-wrap"><table><thead><tr><th>Schedule</th><th>Facility</th><th>Type</th><th>Next due</th><th>Lead</th><th>Status</th></tr></thead><tbody>${schedules.map(s=>`<tr><td><strong>${escapeHtml(s.title)}</strong></td><td>${escapeHtml(s.facilityName||'—')}</td><td>${escapeHtml(EMERGENCY_DRILL_TYPE_LABELS[s.drillType]||s.drillType)}</td><td>${escapeHtml(formatDate(s.nextDueDate))}</td><td>${escapeHtml(s.leadName||'Unassigned')}</td><td>${s.active?'<span class="badge green">Active</span>':'<span class="badge">Inactive</span>'}${s.active?` <button class="ghost" data-deactivate-drill-schedule="${escapeHtml(s.id)}">Deactivate</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No recurring schedules.</div>'}</section>
    </div></details>`:''}`);

  document.querySelector('[data-go-safety-work]')?.addEventListener('click',()=>loadPage('safety-work'));
  document.querySelector('#new-emergency-plan')?.addEventListener('click',()=>openEmergencyPlanModal());
  document.querySelectorAll('[data-edit-emergency-plan]').forEach(b=>b.addEventListener('click',()=>openEmergencyPlanModal(b.dataset.editEmergencyPlan)));
  document.querySelector('#new-emergency-contact')?.addEventListener('click',()=>{state.modal={type:'emergency-contact-create'};render();bindEmergencyCreateModalActions();});
  document.querySelector('#new-muster-point')?.addEventListener('click',()=>{state.modal={type:'muster-point-create'};render();bindEmergencyCreateModalActions();});
  document.querySelector('#new-drill-schedule')?.addEventListener('click',()=>{state.modal={type:'emergency-schedule-create'};render();bindEmergencyCreateModalActions();});
  document.querySelector('#new-emergency-drill')?.addEventListener('click',()=>{state.modal={type:'emergency-drill-create'};render();bindEmergencyCreateModalActions();});
  document.querySelector('#generate-emergency-drills')?.addEventListener('click',async e=>{e.currentTarget.disabled=true;try{const d=new Date();d.setDate(d.getDate()+30);const r=await api('/api/emergency/generate',{method:'POST',body:JSON.stringify({throughDate:d.toISOString().slice(0,10)})});await loadPage('emergency');setFlash('success',`${r.created} drill${r.created===1?'':'s'} generated from active schedules.`);}catch(err){setFlash('error',err.message);}});
  document.querySelectorAll('[data-deactivate-emergency-contact]').forEach(b=>b.addEventListener('click',async()=>{try{await api(`/api/emergency/contacts/${encodeURIComponent(b.dataset.deactivateEmergencyContact)}`,{method:'PATCH',body:JSON.stringify({active:false})});await loadPage('emergency');}catch(err){setFlash('error',err.message);}}));
  document.querySelectorAll('[data-deactivate-muster]').forEach(b=>b.addEventListener('click',async()=>{try{await api(`/api/emergency/muster-points/${encodeURIComponent(b.dataset.deactivateMuster)}`,{method:'PATCH',body:JSON.stringify({active:false})});await loadPage('emergency');}catch(err){setFlash('error',err.message);}}));
  document.querySelectorAll('[data-deactivate-drill-schedule]').forEach(b=>b.addEventListener('click',async()=>{try{await api(`/api/emergency/drill-schedules/${encodeURIComponent(b.dataset.deactivateDrillSchedule)}`,{method:'PATCH',body:JSON.stringify({active:false})});await loadPage('emergency');}catch(err){setFlash('error',err.message);}}));
  bindEmergencyDrillRows();
}

function bindEmergencyDrillRows(){document.querySelectorAll('[data-open-emergency-drill]').forEach(r=>r.addEventListener('click',()=>openEmergencyDrillDetailModal(r.dataset.openEmergencyDrill)));}

function openEmergencyPlanModal(planId=null){const plan=planId?(state.data.emergency?.plans||[]).find(p=>p.id===planId):null;state.modal={type:'emergency-plan',plan:plan||null};render();bindEmergencyCreateModalActions();}

function emergencyPlanModalHtml(){const p=state.modal.plan||{};const editing=Boolean(p.id);return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>${editing?'Edit':'Create'} Emergency Action Plan</h3><p class="muted">Maintain the core facility emergency procedures and review date.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="emergency-plan-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid"><div class="field"><label>Facility</label><select name="facilityId" ${editing?'disabled':''} required>${emergencyFacilityOptions(p.facilityId||'')}</select></div><div class="field"><label>Status</label><select name="status"><option value="DRAFT" ${p.status==='DRAFT'||!p.status?'selected':''}>Draft</option><option value="ACTIVE" ${p.status==='ACTIVE'?'selected':''}>Active</option><option value="ARCHIVED" ${p.status==='ARCHIVED'?'selected':''}>Archived</option></select></div><div class="field span-2"><label>Plan title</label><input name="title" value="${escapeHtml(p.title||'Emergency Action Plan')}" required /></div><div class="field"><label>Emergency coordinator</label><select name="coordinatorUserId">${emergencyPersonOptions(p.coordinatorUserId||'','Select coordinator')}</select></div><div class="field"><label>Effective date</label><input type="date" name="effectiveDate" value="${escapeHtml(p.effectiveDate||'')}" /></div><div class="field"><label>Review due</label><input type="date" name="reviewDueDate" value="${escapeHtml(p.reviewDueDate||'')}" /></div><div></div><div class="field span-2"><label>Alarm / notification methods</label><textarea name="alarmMethods" rows="3" required>${escapeHtml(p.alarmMethods||'')}</textarea></div><div class="field span-2"><label>Evacuation procedures</label><textarea name="evacuationProcedures" rows="5" required>${escapeHtml(p.evacuationProcedures||'')}</textarea></div><div class="field span-2"><label>Employee accountability</label><textarea name="employeeAccounting" rows="4" required>${escapeHtml(p.employeeAccounting||'')}</textarea></div><div class="field span-2"><label>Critical operations before evacuation</label><textarea name="criticalOperations" rows="3">${escapeHtml(p.criticalOperations||'')}</textarea></div><div class="field span-2"><label>Rescue / medical duties</label><textarea name="rescueMedical" rows="3">${escapeHtml(p.rescueMedical||'')}</textarea></div><div class="field span-2"><label>Emergency reporting procedures</label><textarea name="reportingProcedures" rows="3">${escapeHtml(p.reportingProcedures||'')}</textarea></div><div class="field span-2"><label>Special assistance / accessibility</label><textarea name="specialAssistance" rows="3">${escapeHtml(p.specialAssistance||'')}</textarea></div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button type="submit" class="primary">${editing?'Save plan':'Create plan'}</button></div></form></div></div>`;}
function emergencyContactModalHtml(){return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><div><h3>Add emergency contact</h3></div><button class="close-btn" data-close-modal>×</button></div><form id="emergency-contact-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid"><div class="field"><label>Facility</label><select name="facilityId" required>${emergencyFacilityOptions()}</select></div><div class="field"><label>Type</label><select name="contactType"><option value="INTERNAL">Internal</option><option value="EXTERNAL">External</option></select></div><div class="field"><label>Name</label><input name="name" required /></div><div class="field"><label>Role / agency</label><input name="contactRole" /></div><div class="field"><label>Phone</label><input name="phone" spellcheck="false" /></div><div class="field"><label>Email</label><input name="email" type="email" /></div><div class="field"><label>Priority</label><input name="priority" type="number" min="1" max="999" value="100" /></div><div class="field span-2"><label>Notes</label><textarea name="notes" rows="3"></textarea></div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Add contact</button></div></form></div></div>`;}
function musterPointModalHtml(){return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><div><h3>Add muster point</h3></div><button class="close-btn" data-close-modal>×</button></div><form id="muster-point-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid"><div class="field"><label>Facility</label><select name="facilityId" required>${emergencyFacilityOptions()}</select></div><div class="field"><label>Name</label><input name="name" required placeholder="North Parking Lot" /></div><div class="field span-2"><label>Location description</label><input name="locationDescription" required /></div><div class="field"><label>Capacity</label><input name="capacity" type="number" min="1" /></div><div class="field span-2"><label>Instructions</label><textarea name="instructions" rows="3"></textarea></div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Add muster point</button></div></form></div></div>`;}
function emergencyScheduleModalHtml(){const today=new Date().toISOString().slice(0,10);return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>Create drill schedule</h3></div><button class="close-btn" data-close-modal>×</button></div><form id="emergency-schedule-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid"><div class="field"><label>Facility</label><select name="facilityId" required>${emergencyFacilityOptions()}</select></div><div class="field"><label>Drill type</label><select name="drillType">${emergencyDrillTypeOptions()}</select></div><div class="field span-2"><label>Schedule title</label><input name="title" required placeholder="Quarterly evacuation drill" /></div><div class="field"><label>Recurrence</label><select name="recurrenceType">${emergencyRecurrenceOptions('QUARTERLY')}</select></div><div class="field"><label>Custom days</label><input name="customDays" type="number" min="1" max="3650" /></div><div class="field"><label>Next due date</label><input name="nextDueDate" type="date" min="${today}" required /></div><div class="field"><label>Drill lead</label><select name="leadUserId">${emergencyPersonOptions('','Select lead')}</select></div><div class="field span-2"><label>Scenario</label><textarea name="scenario" rows="4"></textarea></div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Create schedule</button></div></form></div></div>`;}
function emergencyDrillCreateModalHtml(){const today=new Date().toISOString().slice(0,10);return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>Schedule emergency drill</h3></div><button class="close-btn" data-close-modal>×</button></div><form id="emergency-drill-create-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid"><div class="field"><label>Facility</label><select name="facilityId" required>${emergencyFacilityOptions()}</select></div><div class="field"><label>Drill type</label><select name="drillType">${emergencyDrillTypeOptions()}</select></div><div class="field span-2"><label>Drill title</label><input name="title" required placeholder="Shift evacuation drill" /></div><div class="field"><label>Scheduled date</label><input name="scheduledDate" type="date" min="${today}" required /></div><div class="field"><label>Drill lead</label><select name="leadUserId">${emergencyPersonOptions('','Select lead')}</select></div><div class="field span-2"><label>Scenario</label><textarea name="scenario" rows="4"></textarea></div><div class="field span-2"><label>Initial participant roster</label><select name="participantUserId" multiple size="8">${(state.data.emergencyPeople||[]).map(p=>`<option value="${escapeHtml(p.userId)}">${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}</select><small>Ctrl/Cmd-click to select multiple people. You can change the roster before the drill starts.</small></div></div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Schedule drill</button></div></form></div></div>`;}

function emergencyDrillDetailModalHtml(){const detail=state.modal.detail,d=detail.drill,people=state.data.emergencyPeople||[],participants=detail.participants||[],obs=detail.observations||[],musters=detail.musterPoints||[];const selectedUsers=new Set(participants.map(p=>p.userId).filter(Boolean));return `<div class="modal-backdrop"><div class="modal corrective-modal document-modal"><div class="modal-head"><div><h3>${escapeHtml(d.publicId)} · ${escapeHtml(d.title)}</h3><p class="muted">${escapeHtml(d.facilityName||'—')} · ${escapeHtml(EMERGENCY_DRILL_TYPE_LABELS[d.drillType]||d.drillType)} · ${escapeHtml(formatDate(d.scheduledDate))}</p><div class="task-detail-badges">${emergencyStatusBadge(d.status,d.overdue)}${d.findingCount?`<span class="badge red">${d.findingCount} finding${d.findingCount===1?'':'s'}</span>`:''}</div></div><button class="close-btn" data-close-modal>×</button></div><div class="modal-body"><div id="modal-error"></div>
  <section class="panel"><div class="task-summary-grid"><div><span>Lead</span><strong>${escapeHtml(d.leadName||'Unassigned')}</strong></div><div><span>Participants</span><strong>${d.participantCount}</strong></div><div><span>Accounted</span><strong>${d.accountedCount}</strong></div><div><span>Missing</span><strong class="${d.missingCount?'danger-text':''}">${d.missingCount}</strong></div></div>${d.scenario?`<div class="task-description"><strong>Scenario</strong><br/>${escapeHtml(d.scenario)}</div>`:''}</section>
  ${d.status==='SCHEDULED'&&can('emergency.manage')?`<section class="task-section"><h4>Participant roster</h4><form id="emergency-roster-form"><div class="field"><label>Expected participants</label><select name="participantUserId" multiple size="10">${people.map(p=>`<option value="${escapeHtml(p.userId)}" ${selectedUsers.has(p.userId)?'selected':''}>${escapeHtml(p.name)} · ${escapeHtml(roleLabel(p.role))}</option>`).join('')}</select></div><button class="secondary" type="submit">Save roster</button></form></section>`:''}
  <section class="task-section"><div class="panel-head"><h4>Personnel accountability</h4><span class="muted">${participants.length} participant${participants.length===1?'':'s'}</span></div>${participants.length?`<div class="table-wrap"><table><thead><tr><th>Person</th><th>Status</th><th>Muster point</th><th>Notes</th><th></th></tr></thead><tbody>${participants.map(p=>`<tr><td><strong>${escapeHtml(p.displayName)}</strong><div class="muted">${escapeHtml(p.participantRole||'')}</div></td><td>${emergencyStatusBadge(p.status)}</td><td>${escapeHtml(p.musterPointName||'—')}</td><td>${escapeHtml(p.notes||'')}</td><td>${d.status==='IN_PROGRESS'&&can('emergency.perform')?`<select data-muster-for="${escapeHtml(p.id)}"><option value="">No muster point</option>${musters.map(m=>`<option value="${escapeHtml(m.id)}" ${p.musterPointId===m.id?'selected':''}>${escapeHtml(m.name)}</option>`).join('')}</select><div class="button-row"><button class="ghost" data-account-status="ACCOUNTED" data-participant-id="${escapeHtml(p.id)}">Accounted</button><button class="ghost" data-account-status="MISSING" data-participant-id="${escapeHtml(p.id)}">Missing</button><button class="ghost" data-account-status="EXCUSED" data-participant-id="${escapeHtml(p.id)}">Excused</button></div>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No participant roster has been added.</div>'}</section>
  ${can('emergency.perform')&&!['VERIFIED','CANCELLED'].includes(d.status)?`<section class="task-section"><h4>Drill observation</h4><form id="emergency-observation-form"><div class="form-grid"><div class="field"><label>Type</label><select name="observationType"><option value="NOTE">Note</option><option value="POSITIVE">Positive observation</option><option value="FINDING">Finding — create corrective action</option></select></div><div class="field"><label>Severity</label><select name="severity"><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option><option value="CRITICAL">Critical</option></select></div><div class="field span-2"><label>Description</label><textarea name="description" rows="3" required></textarea></div></div><button class="secondary" type="submit">Add observation</button></form></section>`:''}
  <section class="task-section"><h4>Observations & findings</h4>${obs.length?`<div class="task-list">${obs.map(o=>`<div class="task-row"><div class="task-row-main"><strong>${escapeHtml(o.observationType)} · ${escapeHtml(o.severity)}</strong><span>${escapeHtml(o.description)}</span><span>${escapeHtml(o.createdByName)} · ${escapeHtml(formatDate(o.createdAt,true))}</span></div>${o.correctiveActionId?`<button class="ghost" data-open-emergency-corrective="${escapeHtml(o.correctiveActionId)}">${escapeHtml(o.correctivePublicId||'Corrective action')}</button>`:''}</div>`).join('')}</div>`:'<div class="empty">No drill observations recorded.</div>'}</section>
  ${d.status==='SCHEDULED'&&can('emergency.perform')?`<section class="task-section"><div class="button-row"><button class="primary" id="start-emergency-drill">Start drill</button>${can('emergency.manage')?'<button class="secondary" id="cancel-emergency-drill">Cancel drill</button>':''}</div></section>`:''}
  ${d.status==='IN_PROGRESS'&&can('emergency.perform')?`<section class="task-section"><h4>Complete drill</h4><form id="complete-emergency-drill-form"><div class="field"><label>Completion notes</label><textarea name="completionNotes" rows="4" required placeholder="Summarize accountability, timing, issues, and follow-up."></textarea></div><button class="primary" type="submit">Complete drill</button>${can('emergency.manage')?' <button class="secondary" type="button" id="cancel-emergency-drill">Cancel drill</button>':''}</form></section>`:''}
  ${d.status==='COMPLETED'&&can('emergency.verify')?`<section class="task-section"><h4>Verification</h4><form id="verify-emergency-drill-form"><div class="field"><label>Verification notes</label><textarea name="verificationNotes" rows="3" placeholder="Review notes"></textarea></div><button class="primary" type="submit">Verify drill record</button></form></section>`:''}
  ${d.completionNotes?`<section class="task-section"><h4>Completion record</h4><div class="task-description">${escapeHtml(d.completionNotes)}</div>${d.verificationNotes?`<p><strong>Verification:</strong> ${escapeHtml(d.verificationNotes)}</p>`:''}</section>`:''}
  <section class="task-section"><h4>History</h4>${(detail.events||[]).length?`<div class="activity">${detail.events.map(ev=>`<div class="activity-item"><span class="activity-dot"></span><div><strong>${escapeHtml(ev.eventType)}</strong><p>${escapeHtml(ev.userName)}</p></div><time>${escapeHtml(formatDate(ev.createdAt,true))}</time></div>`).join('')}</div>`:'<div class="empty">No history.</div>'}</section>
  </div><div class="modal-foot"><button class="secondary" data-close-modal>Close</button></div></div></div>`;}

function bindEmergencyCreateModalActions(){
  document.querySelector('#emergency-plan-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;const plan=state.modal.plan;const payload={facilityId:plan?.facilityId||fd.get('facilityId'),title:fd.get('title'),status:fd.get('status'),coordinatorUserId:fd.get('coordinatorUserId')||null,effectiveDate:fd.get('effectiveDate')||null,reviewDueDate:fd.get('reviewDueDate')||null,alarmMethods:fd.get('alarmMethods'),evacuationProcedures:fd.get('evacuationProcedures'),employeeAccounting:fd.get('employeeAccounting'),criticalOperations:fd.get('criticalOperations'),rescueMedical:fd.get('rescueMedical'),reportingProcedures:fd.get('reportingProcedures'),specialAssistance:fd.get('specialAssistance')};try{await api(plan?`/api/emergency/plans/${encodeURIComponent(plan.id)}`:'/api/emergency/plans',{method:plan?'PATCH':'POST',body:JSON.stringify(payload)});state.modal=null;await loadPage('emergency');setFlash('success',plan?'Emergency plan updated.':'Emergency plan created.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#emergency-contact-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/emergency/contacts',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});state.modal=null;await loadPage('emergency');setFlash('success','Emergency contact added.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#muster-point-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/emergency/muster-points',{method:'POST',body:JSON.stringify({facilityId:fd.get('facilityId'),name:fd.get('name'),locationDescription:fd.get('locationDescription'),instructions:fd.get('instructions'),capacity:fd.get('capacity')||null})});state.modal=null;await loadPage('emergency');setFlash('success','Muster point added.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#emergency-schedule-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/emergency/drill-schedules',{method:'POST',body:JSON.stringify({facilityId:fd.get('facilityId'),title:fd.get('title'),drillType:fd.get('drillType'),scenario:fd.get('scenario'),recurrenceType:fd.get('recurrenceType'),customDays:fd.get('customDays')||null,nextDueDate:fd.get('nextDueDate'),leadUserId:fd.get('leadUserId')||null})});state.modal=null;await loadPage('emergency');setFlash('success','Drill schedule created.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#emergency-drill-create-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const r=await api('/api/emergency/drills',{method:'POST',body:JSON.stringify({facilityId:fd.get('facilityId'),title:fd.get('title'),drillType:fd.get('drillType'),scenario:fd.get('scenario'),scheduledDate:fd.get('scheduledDate'),leadUserId:fd.get('leadUserId')||null,participantUserIds:fd.getAll('participantUserId')})});await refreshEmergencyData();await openEmergencyDrillDetailModal(r.drill.id);setFlash('success','Emergency drill scheduled.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
}

async function openEmergencyDrillDetailModal(id){try{const detail=await api(`/api/emergency/drills/${encodeURIComponent(id)}`);state.modal={type:'emergency-drill-detail',detail};render();bindEmergencyDrillDetailActions(id);}catch(err){setFlash('error',err.message);}}
function bindEmergencyDrillDetailActions(id){
  document.querySelector('#emergency-roster-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api(`/api/emergency/drills/${encodeURIComponent(id)}/participants`,{method:'PUT',body:JSON.stringify({participants:fd.getAll('participantUserId').map(userId=>({userId}))})});await refreshEmergencyData();await openEmergencyDrillDetailModal(id);setFlash('success','Drill roster updated.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#start-emergency-drill')?.addEventListener('click',async e=>{e.currentTarget.disabled=true;try{await api(`/api/emergency/drills/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'IN_PROGRESS'})});await refreshEmergencyData();await openEmergencyDrillDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;e.currentTarget.disabled=false;}});
  document.querySelectorAll('[data-account-status]').forEach(b=>b.addEventListener('click',async()=>{const pid=b.dataset.participantId,status=b.dataset.accountStatus,muster=document.querySelector(`[data-muster-for="${CSS.escape(pid)}"]`)?.value||null;b.disabled=true;try{await api(`/api/emergency/participants/${encodeURIComponent(pid)}`,{method:'PATCH',body:JSON.stringify({status,musterPointId:muster})});await openEmergencyDrillDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;b.disabled=false;}}));
  document.querySelector('#emergency-observation-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const r=await api(`/api/emergency/drills/${encodeURIComponent(id)}/observations`,{method:'POST',body:JSON.stringify({observationType:fd.get('observationType'),severity:fd.get('severity'),description:fd.get('description')})});await refreshEmergencyData();await openEmergencyDrillDetailModal(id);setFlash('success',r.observation.correctiveActionId?'Finding recorded and corrective action created.':'Observation recorded.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#complete-emergency-drill-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api(`/api/emergency/drills/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'COMPLETED',completionNotes:fd.get('completionNotes')})});await refreshEmergencyData();await openEmergencyDrillDetailModal(id);setFlash('success','Drill completed and is awaiting verification.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#verify-emergency-drill-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api(`/api/emergency/drills/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'VERIFIED',verificationNotes:fd.get('verificationNotes')})});await refreshEmergencyData();await openEmergencyDrillDetailModal(id);setFlash('success','Emergency drill verified.');}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;btn.disabled=false;}});
  document.querySelector('#cancel-emergency-drill')?.addEventListener('click',async e=>{if(!confirm('Cancel this emergency drill?'))return;e.currentTarget.disabled=true;try{await api(`/api/emergency/drills/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:'CANCELLED',reason:'Cancelled from emergency preparedness workspace.'})});await refreshEmergencyData();await openEmergencyDrillDetailModal(id);}catch(err){document.querySelector('#modal-error').innerHTML=`<div class="alert error">${escapeHtml(err.message)}</div>`;e.currentTarget.disabled=false;}});
  document.querySelectorAll('[data-open-emergency-corrective]').forEach(b=>b.addEventListener('click',async()=>{const ca=b.dataset.openEmergencyCorrective;state.modal=null;await loadPage('corrective');await openCorrectiveDetailModal(ca);}));
}



function pilotStatusBadge(status){
  const cls=status==='ACTIVE'?'green':status==='DRAFT'?'amber':status==='COMPLETED'?'green':'red';
  return `<span class="badge ${cls}">${escapeHtml(status||'Not started')}</span>`;
}

function renderPilotReadiness(){
  const d=state.data.pilot||{},p=d.pilot,m=d.metrics||{},r=d.readiness||{checks:[],percent:0,ready:false},diag=d.diagnostics||{checks:[],status:'ACTION_REQUIRED'},maps=d.mappings||[],facilities=d.facilities||[],people=d.assignees||[];
  const canManage=can('pilot.manage'),canExport=can('pilot.export');
  const personOptions=(selected='')=>`<option value="">Unassigned</option>${people.map(x=>`<option value="${escapeHtml(x.userId)}" ${x.userId===selected?'selected':''}>${escapeHtml(x.name)} · ${escapeHtml(roleLabel(x.role))}</option>`).join('')}`;
  shell(`
    <div class="page-head"><div><h2>Implementation readiness</h2><p>Prepare this workspace for controlled external use, confirm core workflows, capture baseline and checkpoint metrics, and resolve setup gaps before go-live.</p></div>${p?pilotStatusBadge(p.status):''}</div>
    <div class="alert info">Readiness confirms configured workflow and operational prerequisites. It is not a legal compliance determination or OSHA approval. The OSHA program map below supports qualified human review against OSHA Recommended Practices.</div>
    <div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Required readiness</div><div class="value">${escapeHtml(r.percent||0)}%</div><div class="sub">${escapeHtml(r.requiredPassed||0)} of ${escapeHtml(r.requiredTotal||0)} required checks</div></div>
      <div class="stat-card"><div class="label">Implementation status</div><div class="value">${escapeHtml(p?.status||'NONE')}</div><div class="sub">${p?.startDate?`Started ${escapeHtml(formatDate(p.startDate))}`:'Create an implementation plan to establish a measurement window'}</div></div>
      <div class="stat-card"><div class="label">Safety reports</div><div class="value">${escapeHtml(m.reports?.total||0)}</div><div class="sub">${escapeHtml(m.reports?.anonymous||0)} anonymous · ${escapeHtml(m.reports?.nearMisses||0)} near misses</div></div>
      <div class="stat-card"><div class="label">Corrective closure</div><div class="value">${escapeHtml(m.corrective?.closureRate??0)}%</div><div class="sub">${escapeHtml(m.corrective?.overdue||0)} overdue · avg ${m.corrective?.averageCloseDays==null?'—':escapeHtml(m.corrective.averageCloseDays)+'d'}</div></div>
    </div>
    ${canManage?`<section class="panel"><div class="panel-head"><h3>${p?'Implementation setup':'Create implementation plan'}</h3></div><form id="pilot-form" class="form-grid">
      <input type="hidden" name="id" value="${escapeHtml(p?.id||'')}">
      <label>Implementation name<input name="name" required value="${escapeHtml(p?.name||'')}" placeholder="e.g., Main plant safety rollout"></label>
      <label>Start date<input type="date" name="startDate" value="${escapeHtml(p?.startDate||'')}"></label>
      <label>Target end date<input type="date" name="targetEndDate" value="${escapeHtml(p?.targetEndDate||'')}"></label>
      <label>Sponsor<select name="sponsorUserId">${personOptions(p?.sponsorUserId||'')}</select></label>
      <label>Safety lead<select name="leadUserId">${personOptions(p?.leadUserId||'')}</select></label>
      <label class="full">Goals — one per line<textarea name="goals" rows="4" placeholder="Increase worker hazard reporting\nReduce overdue high-risk corrective actions\nComplete scheduled inspections">${escapeHtml((p?.goals||[]).join('\n'))}</textarea></label>
      <label class="full">Notes<textarea name="notes" rows="3">${escapeHtml(p?.notes||'')}</textarea></label>
      <div class="full row-actions"><button class="primary" type="submit">${p?'Save plan':'Create plan'}</button>${p?.status==='DRAFT'?'<button class="secondary" type="button" id="pilot-activate">Activate + capture baseline</button>':''}${p?.status==='ACTIVE'?'<button class="secondary" type="button" id="pilot-snapshot">Capture checkpoint</button><button class="danger" type="button" id="pilot-complete">Complete + final snapshot</button>':''}</div>
    </form></section>`:''}
    <section class="panel"><div class="panel-head"><h3>Readiness checklist</h3><span class="badge ${r.ready?'green':'amber'}">${r.ready?'Required checks ready':'Setup still required'}</span></div>
      <div class="table-wrap"><table><thead><tr><th>Check</th><th>Requirement</th><th>Status</th><th>Detail</th></tr></thead><tbody>${(r.checks||[]).map(c=>`<tr><td><strong>${escapeHtml(c.label)}</strong></td><td>${c.required?'Required':'Recommended'}</td><td><span class="badge ${c.pass?'green':'amber'}">${c.pass?'PASS':'NEEDS SETUP'}</span></td><td>${escapeHtml(c.detail||'')}</td></tr>`).join('')}</tbody></table></div>
    </section>
    ${canManage?`<section class="panel"><div class="panel-head"><h3>Guided implementation setup</h3></div><p class="muted">Use this only for evaluation or training. Sample records are clearly marked and do not make regulatory applicability decisions.</p><div class="row-actions"><button class="secondary" id="pilot-sample-setup">Create sample facility configuration</button>${p?'<button class="secondary" id="pilot-init-osha">Initialize OSHA program map for accessible facilities</button>':''}</div></section>`:''}
    ${p?`<section class="panel"><div class="panel-head"><h3>OSHA Recommended Practices program map</h3><span class="muted">${maps.length} facility/element records</span></div>${maps.length?`<div class="table-wrap"><table><thead><tr><th>Facility / element</th><th>Status</th><th>Owner</th><th>Notes</th>${canManage?'<th>Save</th>':''}</tr></thead><tbody>${maps.map(x=>`<tr><td><strong>${escapeHtml(x.facilityName)}</strong><div>${escapeHtml(x.title)}</div><div class="muted">${escapeHtml(x.description)}</div>${x.sourceUrl?`<a href="${escapeHtml(x.sourceUrl)}" target="_blank" rel="noreferrer">Official program guidance</a>`:''}</td><td>${canManage?`<select data-pilot-map-status="${escapeHtml(x.id)}"><option value="NOT_REVIEWED" ${x.status==='NOT_REVIEWED'?'selected':''}>Not reviewed</option><option value="IN_SCOPE" ${x.status==='IN_SCOPE'?'selected':''}>In scope</option><option value="OUT_OF_SCOPE" ${x.status==='OUT_OF_SCOPE'?'selected':''}>Out of scope</option><option value="NEEDS_REVIEW" ${x.status==='NEEDS_REVIEW'?'selected':''}>Needs review</option></select>`:escapeHtml(x.status)}</td><td>${canManage?`<select data-pilot-map-owner="${escapeHtml(x.id)}">${personOptions(x.ownerUserId||'')}</select>`:escapeHtml(x.ownerName||'—')}</td><td>${canManage?`<textarea rows="2" data-pilot-map-notes="${escapeHtml(x.id)}">${escapeHtml(x.notes||'')}</textarea>`:escapeHtml(x.notes||'—')}</td>${canManage?`<td><button class="ghost" data-save-pilot-map="${escapeHtml(x.id)}">Save</button></td>`:''}</tr>`).join('')}</tbody></table></div>`:'<div class="empty">Initialize the OSHA program map to create review records for each implementation facility.</div>'}</section>`:''}
    ${p?`<section class="panel"><div class="panel-head"><h3>Implementation performance</h3>${canExport?'<button class="secondary" id="pilot-export">Export implementation CSV</button>':''}</div><div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Training completion</div><div class="value">${escapeHtml(m.training?.completionRate??0)}%</div><div class="sub">${escapeHtml(m.training?.overdue||0)} overdue</div></div>
      <div class="stat-card"><div class="label">Inspection verification</div><div class="value">${escapeHtml(m.inspections?.verificationRate??0)}%</div><div class="sub">${escapeHtml(m.inspections?.findings||0)} findings</div></div>
      <div class="stat-card"><div class="label">Compliance verification</div><div class="value">${escapeHtml(m.compliance?.verificationRate??0)}%</div><div class="sub">${escapeHtml(m.compliance?.overdue||0)} overdue</div></div>
      <div class="stat-card"><div class="label">Incidents</div><div class="value">${escapeHtml(m.incidents?.total||0)}</div><div class="sub">${escapeHtml(m.incidents?.recordable||0)} recordable</div></div>
    </div>${(d.snapshots||[]).length?`<div class="table-wrap"><table><thead><tr><th>Snapshot</th><th>Label</th><th>Created</th><th>Reports</th><th>Corrective closure</th></tr></thead><tbody>${d.snapshots.map(x=>`<tr><td>${escapeHtml(x.type)}</td><td>${escapeHtml(x.label||'—')}</td><td>${escapeHtml(formatDate(x.createdAt,true))}</td><td>${escapeHtml(x.metrics?.reports?.total||0)}</td><td>${escapeHtml(x.metrics?.corrective?.closureRate??0)}%</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No implementation metric snapshots yet.</div>'}</section>`:''}
    <section class="panel"><div class="panel-head"><h3>Deployment diagnostics</h3><span class="badge ${diag.status==='READY'?'green':diag.status==='REVIEW'?'amber':'red'}">${escapeHtml(diag.status)}</span></div><div class="table-wrap"><table><thead><tr><th>Component</th><th>Status</th><th>Detail</th></tr></thead><tbody>${(diag.checks||[]).map(c=>`<tr><td>${escapeHtml(c.label)}</td><td><span class="badge ${c.status==='PASS'?'green':c.status==='WARN'?'amber':'red'}">${escapeHtml(c.status)}</span></td><td>${escapeHtml(c.detail)}</td></tr>`).join('')}</tbody></table></div></section>
  `);
  document.querySelector('#pilot-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/pilot',{method:'POST',body:JSON.stringify({id:fd.get('id')||null,name:fd.get('name'),startDate:fd.get('startDate')||null,targetEndDate:fd.get('targetEndDate')||null,sponsorUserId:fd.get('sponsorUserId')||null,leadUserId:fd.get('leadUserId')||null,goals:fd.get('goals'),notes:fd.get('notes')})});await loadPage('pilot');setFlash('success','Implementation setup saved.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#pilot-activate')?.addEventListener('click',async()=>{try{await api('/api/pilot/activate',{method:'POST',body:JSON.stringify({id:p.id})});await loadPage('pilot');setFlash('success','Implementation activated and baseline snapshot captured.');}catch(err){setFlash('error',err.message);}});
  document.querySelector('#pilot-snapshot')?.addEventListener('click',async()=>{const label=prompt('Checkpoint label','Implementation checkpoint');if(label===null)return;try{await api('/api/pilot/snapshot',{method:'POST',body:JSON.stringify({id:p.id,type:'CHECKPOINT',label})});await loadPage('pilot');setFlash('success','Checkpoint snapshot captured.');}catch(err){setFlash('error',err.message);}});
  document.querySelector('#pilot-complete')?.addEventListener('click',async()=>{if(!confirm('Complete this implementation and capture the final snapshot?'))return;try{await api('/api/pilot/complete',{method:'POST',body:JSON.stringify({id:p.id})});await loadPage('pilot');setFlash('success','Implementation completed and final snapshot captured.');}catch(err){setFlash('error',err.message);}});
  document.querySelector('#pilot-sample-setup')?.addEventListener('click',async()=>{if(!confirm('Create a clearly labeled sample facility configuration for evaluation or training?'))return;try{await api('/api/pilot/sample-setup',{method:'POST',body:JSON.stringify({})});await loadPage('pilot');setFlash('success','Sample configuration created. Review every sample assumption before operational use.');}catch(err){setFlash('error',err.message);}});
  document.querySelector('#pilot-init-osha')?.addEventListener('click',async()=>{try{const x=await api('/api/pilot/osha-map/initialize',{method:'POST',body:JSON.stringify({id:p.id})});await loadPage('pilot');setFlash('success',`${x.created} OSHA program mapping record(s) initialized.`);}catch(err){setFlash('error',err.message);}});
  document.querySelectorAll('[data-save-pilot-map]').forEach(btn=>btn.addEventListener('click',async()=>{const id=btn.dataset.savePilotMap,status=document.querySelector(`[data-pilot-map-status="${CSS.escape(id)}"]`)?.value,ownerUserId=document.querySelector(`[data-pilot-map-owner="${CSS.escape(id)}"]`)?.value||null,notes=document.querySelector(`[data-pilot-map-notes="${CSS.escape(id)}"]`)?.value||'';try{await api(`/api/pilot/osha-map/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status,ownerUserId,notes})});await loadPage('pilot');setFlash('success','Program mapping saved.');}catch(err){setFlash('error',err.message);}}));
  document.querySelector('#pilot-export')?.addEventListener('click',async()=>{try{await downloadApiFile('/api/pilot/report.csv','implementation-report.csv');setFlash('success','Implementation report exported.');}catch(err){setFlash('error',err.message);}});
}

function pilotOpsStatusBadge(status){
  const cls=['LIVE','PASS','DONE','RESOLVED','CONTINUE','ACCEPTED','FROZEN','RELEASED'].includes(status)?'green':['BLOCKED','CRITICAL','PAUSED','FAIL','REJECTED','REJECT'].includes(status)?'red':['READY','READY_FOR_SIGNOFF','IN_PROGRESS','PLANNED','REVIEWING','EXTEND','ACCEPT_WITH_ACTIONS'].includes(status)?'amber':'';
  return `<span class="badge ${cls}">${escapeHtml(String(status||'—').replaceAll('_',' '))}</span>`;
}

function renderPilotOperations(){
  const d=state.data.pilotOperations||{},p=d.pilot,launch=d.launch,checks=d.checklist||[],feedback=d.feedback||[],triage=d.triage||[],reviews=d.reviews||[],links=d.feedbackLinks||[],facilities=d.facilities||[],people=d.assignees||[],stats=d.stats||{};
  const canManage=can('pilot.ops.manage'),canFeedback=can('pilot.feedback.manage');
  const personOptions=(selected='')=>`<option value="">Unassigned</option>${people.map(x=>`<option value="${escapeHtml(x.userId)}" ${x.userId===selected?'selected':''}>${escapeHtml(x.name)} · ${escapeHtml(roleLabel(x.role))}</option>`).join('')}`;
  const facilityOptions=(selected='')=>`<option value="">Select facility</option>${facilities.map(x=>`<option value="${escapeHtml(x.id)}" ${x.id===selected?'selected':''}>${escapeHtml(x.name)}</option>`).join('')}`;
  if(!p){shell(`<div class="page-head"><div><h2>Go-live operations</h2><p>Coordinate rollout tasks, external feedback, issue triage, and implementation review.</p></div></div><section class="panel"><div class="empty">Create an implementation plan in <strong>Readiness</strong> before initializing go-live operations.</div></section>`);return;}
  const autoCodes=new Set(['MIGRATIONS','R2_STORAGE','MFA_KEY','BACKUP_RESTORE','SECURITY_POLICY','PRIMARY_FACILITY','ACTIVE_EAP','WORKER_REPORTING','TEAM_ACCESS','SUPPORT_CONTACT']);
  shell(`
    <div class="page-head"><div><h2>Go-live operations</h2><p>Move ${escapeHtml(p.name)} from configured workspace to controlled external use, capture operational evidence and feedback, and turn follow-up items into prioritized work.</p></div>${launch?pilotOpsStatusBadge(launch.status):'<span class="badge amber">Not initialized</span>'}</div>
    <div class="alert info">This workspace records implementation readiness and operational evidence. It does not certify OSHA compliance or claim a customer environment is live until an authorized user completes the go-live workflow.</div>
    <div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Go-live checks</div><div class="value">${escapeHtml(stats.launchRequiredPassed||0)}/${escapeHtml(stats.launchRequiredTotal||0)}</div><div class="sub">Required checks passed</div></div>
      <div class="stat-card"><div class="label">External feedback</div><div class="value">${escapeHtml(stats.feedbackTotal||0)}</div><div class="sub">${escapeHtml(stats.feedbackNew||0)} new · ${escapeHtml(stats.feedbackHigh||0)} high/critical</div></div>
      <div class="stat-card"><div class="label">Open triage</div><div class="value">${escapeHtml(stats.triageOpen||0)}</div><div class="sub">Evidence-backed product work</div></div>
      <div class="stat-card"><div class="label">Success reviews</div><div class="value">${reviews.length}</div><div class="sub">Human implementation decisions recorded</div></div>
    </div>
    ${canManage?`<section class="panel"><div class="panel-head"><h3>${launch?'Go-live profile':'Initialize go-live operations'}</h3></div><form id="pilot-ops-launch-form" class="form-grid">
      <label>Primary facility<select name="primaryFacilityId" required>${facilityOptions(launch?.primaryFacilityId||'')}</select></label>
      <label>Environment label<input name="environmentLabel" value="${escapeHtml(launch?.environmentLabel||'demo')}" maxlength="80"></label>
      <label>Launch URL<input name="launchUrl" type="url" value="${escapeHtml(launch?.launchUrl||'')}" placeholder="https://..."></label>
      <label>Support email<input name="supportEmail" type="email" value="${escapeHtml(launch?.supportEmail||'')}" placeholder="safety@example.com"></label>
      <label>Target go-live date<input name="goLiveDate" type="date" value="${escapeHtml(launch?.goLiveDate||'')}"></label>
      ${launch?`<label>Operational status<select name="status"><option value="DRAFT" ${launch.status==='DRAFT'?'selected':''}>Draft</option><option value="READY" ${launch.status==='READY'?'selected':''}>Ready</option><option value="LIVE" ${launch.status==='LIVE'?'selected':''}>Live</option><option value="PAUSED" ${launch.status==='PAUSED'?'selected':''}>Paused</option><option value="ENDED" ${launch.status==='ENDED'?'selected':''}>Ended</option></select></label>`:''}
      <label class="full">Deployment notes<textarea name="notes" rows="3">${escapeHtml(launch?.notes||'')}</textarea></label>
      <div class="full"><button class="primary" type="submit">${launch?'Save launch profile':'Initialize operations runbook'}</button></div>
    </form></section>`:launch?`<section class="panel"><h3>Go-live profile</h3><p>${pilotOpsStatusBadge(launch.status)} ${escapeHtml(launch.primaryFacilityName||'No primary facility')} · ${escapeHtml(launch.environmentLabel||'demo')}</p><p class="muted">${escapeHtml(launch.launchUrl||'No deployment URL recorded')}</p></section>`:''}
    ${launch?`<section class="panel"><div class="panel-head"><h3>Deployment / go-live runbook</h3><span class="muted">Required checks must pass before status can move to LIVE.</span></div><div class="table-wrap"><table><thead><tr><th>Check</th><th>Status</th><th>Owner</th><th>Evidence / verification</th>${canManage?'<th>Save</th>':''}</tr></thead><tbody>${checks.map(c=>`<tr><td><strong>${escapeHtml(c.label)}</strong><div class="muted">${escapeHtml(c.description)}</div>${c.required?'<span class="badge amber">Required</span>':'<span class="badge">Recommended</span>'}</td><td>${canManage&&!autoCodes.has(c.code)?`<select data-launch-check-status="${escapeHtml(c.id)}"><option value="NOT_STARTED" ${c.status==='NOT_STARTED'?'selected':''}>Not started</option><option value="IN_PROGRESS" ${c.status==='IN_PROGRESS'?'selected':''}>In progress</option><option value="PASS" ${c.status==='PASS'?'selected':''}>Pass</option><option value="BLOCKED" ${c.status==='BLOCKED'?'selected':''}>Blocked</option><option value="N_A" ${c.status==='N_A'?'selected':''}>N/A</option></select>`:pilotOpsStatusBadge(c.status)}${autoCodes.has(c.code)?'<div class="muted">Automatic check</div>':''}</td><td>${canManage?`<select data-launch-check-owner="${escapeHtml(c.id)}">${personOptions(c.ownerUserId||'')}</select>`:escapeHtml(c.ownerName||'—')}</td><td>${canManage&&!autoCodes.has(c.code)?`<textarea rows="2" data-launch-check-note="${escapeHtml(c.id)}">${escapeHtml(c.evidenceNote||'')}</textarea>`:`${escapeHtml(c.evidenceNote||'—')}${c.completedAt?`<div class="muted">Verified ${escapeHtml(formatDate(c.completedAt,true))}</div>`:''}`}</td>${canManage&&!autoCodes.has(c.code)?`<td><button class="ghost" data-save-launch-check="${escapeHtml(c.id)}">Save</button></td>`:canManage?'<td>—</td>':''}</tr>`).join('')}</tbody></table></div></section>`:''}
    <section class="panel"><div class="panel-head"><h3>External feedback intake</h3><span class="muted">External feedback is separated from employee hazard reporting.</span></div>
      ${canManage?`<form id="pilot-feedback-link-form" class="form-grid"><label>Link label<input name="label" value="Implementation feedback"></label><label>Expiration date (optional)<input name="expiresDate" type="date"></label><div><button class="secondary" type="submit">Create external feedback link</button></div></form>`:''}
      ${links.length?`<div class="table-wrap"><table><thead><tr><th>Label</th><th>Created</th><th>Expires</th><th>Status</th>${canManage?'<th>Action</th>':''}</tr></thead><tbody>${links.map(x=>`<tr><td>${escapeHtml(x.label)}</td><td>${escapeHtml(formatDate(x.createdAt,true))}</td><td>${escapeHtml(x.expiresAt?formatDate(x.expiresAt,true):'No expiry')}</td><td>${x.active?'<span class="badge green">Active</span>':'<span class="badge">Revoked</span>'}</td>${canManage?`<td>${x.active?`<button class="ghost" data-revoke-feedback-link="${escapeHtml(x.id)}">Revoke</button>`:'—'}</td>`:''}</tr>`).join('')}</tbody></table></div>`:'<div class="empty">No external feedback links have been created.</div>'}
    </section>
    <section class="panel"><div class="panel-head"><h3>Feedback inbox</h3><span class="muted">${feedback.length} submission(s)</span></div>${feedback.length?`<div class="table-wrap"><table><thead><tr><th>Feedback</th><th>Rating</th><th>Status / priority</th><th>Owner</th><th>Internal notes</th>${canFeedback?'<th>Actions</th>':''}</tr></thead><tbody>${feedback.map(x=>`<tr><td><strong>${escapeHtml(x.publicId)} · ${escapeHtml(x.subject)}</strong><div class="muted">${escapeHtml(x.category)} · ${escapeHtml(x.submitterName||'Anonymous/unnamed')} ${x.submitterRole?`· ${escapeHtml(x.submitterRole)}`:''}</div><div>${escapeHtml(x.message)}</div>${x.followUpOk&&x.submitterEmail?`<div class="muted">Follow-up allowed: ${escapeHtml(x.submitterEmail)}</div>`:''}</td><td>${x.rating?`${'★'.repeat(x.rating)}${'☆'.repeat(5-x.rating)}`:'—'}</td><td>${canFeedback?`<select data-feedback-status="${escapeHtml(x.id)}">${['NEW','REVIEWING','PLANNED','DECLINED','RESOLVED'].map(v=>`<option value="${v}" ${x.status===v?'selected':''}>${v.replaceAll('_',' ')}</option>`).join('')}</select><select data-feedback-priority="${escapeHtml(x.id)}">${['LOW','MEDIUM','HIGH','CRITICAL'].map(v=>`<option value="${v}" ${x.priority===v?'selected':''}>${v}</option>`).join('')}</select>`:`${pilotOpsStatusBadge(x.status)} ${taskPriorityBadge(x.priority)}`}</td><td>${canFeedback?`<select data-feedback-owner="${escapeHtml(x.id)}">${personOptions(x.assignedToUserId||'')}</select>`:escapeHtml(x.assignedToName||'—')}</td><td>${canFeedback?`<textarea rows="2" data-feedback-notes="${escapeHtml(x.id)}">${escapeHtml(x.internalNotes||'')}</textarea>`:escapeHtml(x.internalNotes||'—')}</td>${canFeedback?`<td><button class="ghost" data-save-feedback="${escapeHtml(x.id)}">Save</button><button class="secondary" data-triage-feedback="${escapeHtml(x.id)}">Create triage task</button></td>`:''}</tr>`).join('')}</tbody></table></div>`:'<div class="empty">No external feedback has been submitted yet.</div>'}</section>
    <section class="panel"><div class="panel-head"><h3>Issue / feature triage</h3><span class="muted">Follow-up work driven by recorded implementation evidence.</span></div>${triage.length?`<div class="table-wrap"><table><thead><tr><th>Work item</th><th>Status</th><th>Priority</th><th>Owner / due</th><th>Resolution</th>${canFeedback?'<th>Save</th>':''}</tr></thead><tbody>${triage.map(x=>`<tr><td><strong>${escapeHtml(x.title)}</strong><div class="muted">${escapeHtml(x.itemType)}${x.feedbackPublicId?` · source ${escapeHtml(x.feedbackPublicId)}`:''}${x.taskId?` · linked task`:''}</div><div>${escapeHtml(x.detail)}</div></td><td>${canFeedback?`<select data-triage-status="${escapeHtml(x.id)}">${['OPEN','PLANNED','IN_PROGRESS','DONE','WONT_DO'].map(v=>`<option value="${v}" ${x.status===v?'selected':''}>${v.replaceAll('_',' ')}</option>`).join('')}</select>`:pilotOpsStatusBadge(x.status)}</td><td>${canFeedback?`<select data-triage-priority="${escapeHtml(x.id)}">${['LOW','MEDIUM','HIGH','CRITICAL'].map(v=>`<option value="${v}" ${x.priority===v?'selected':''}>${v}</option>`).join('')}</select>`:taskPriorityBadge(x.priority)}</td><td>${canFeedback?`<select data-triage-owner="${escapeHtml(x.id)}">${personOptions(x.assignedToUserId||'')}</select><input data-triage-due="${escapeHtml(x.id)}" type="date" value="${escapeHtml(x.dueDate||'')}">`:`${escapeHtml(x.assignedToName||'—')}<div>${escapeHtml(x.dueDate?formatDate(x.dueDate):'No due date')}</div>`}</td><td>${canFeedback?`<textarea rows="2" data-triage-resolution="${escapeHtml(x.id)}">${escapeHtml(x.resolution||'')}</textarea>`:escapeHtml(x.resolution||'—')}</td>${canFeedback?`<td><button class="ghost" data-save-triage="${escapeHtml(x.id)}">Save</button></td>`:''}</tr>`).join('')}</tbody></table></div>`:'<div class="empty">No implementation evidence has been promoted into triage yet.</div>'}</section>
    ${canManage?`<section class="panel"><div class="panel-head"><h3>Implementation review</h3></div><form id="pilot-success-review-form" class="form-grid"><label>Decision<select name="outcome"><option value="CONTINUE">Continue</option><option value="EXTEND">Extend implementation</option><option value="PAUSE">Pause</option><option value="CONCLUDE">Conclude implementation</option></select></label><div></div>${(p.goals||[]).map((g,i)=>`<div class="full" style="display:grid;grid-template-columns:2fr 1fr 2fr;gap:10px"><input name="goal-${i}" value="${escapeHtml(g)}" readonly><select name="goal-status-${i}"><option value="NOT_MEASURED">Not measured</option><option value="MET">Met</option><option value="PARTIAL">Partial</option><option value="NOT_MET">Not met</option></select><input name="goal-notes-${i}" placeholder="Evidence / note"></div>`).join('')}<label class="full">Wins<textarea name="wins" rows="3"></textarea></label><label class="full">Gaps<textarea name="gaps" rows="3"></textarea></label><label class="full">Risks<textarea name="risks" rows="3"></textarea></label><label class="full">Customer decision<textarea name="customerDecision" rows="2"></textarea></label><label class="full">Next steps<textarea name="nextSteps" rows="3" required></textarea></label><div class="full"><button class="primary" type="submit">Record implementation review</button></div></form></section>`:''}
    <section class="panel"><div class="panel-head"><h3>Recorded implementation decisions</h3></div>${reviews.length?`<div class="table-wrap"><table><thead><tr><th>Date</th><th>Reviewer</th><th>Outcome</th><th>Decision / next steps</th></tr></thead><tbody>${reviews.map(x=>`<tr><td>${escapeHtml(formatDate(x.createdAt,true))}</td><td>${escapeHtml(x.reviewerName)}</td><td>${pilotOpsStatusBadge(x.outcome)}</td><td><strong>${escapeHtml(x.customerDecision||'—')}</strong><div>${escapeHtml(x.nextSteps)}</div></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No implementation reviews recorded.</div>'}</section>
  `);
  document.querySelector('#pilot-ops-launch-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const payload={pilotId:p.id,primaryFacilityId:fd.get('primaryFacilityId')||null,environmentLabel:fd.get('environmentLabel'),launchUrl:fd.get('launchUrl'),supportEmail:fd.get('supportEmail'),goLiveDate:fd.get('goLiveDate')||null,notes:fd.get('notes')};if(launch){payload.status=fd.get('status');await api(`/api/pilot/operations/launch/${encodeURIComponent(launch.id)}`,{method:'PATCH',body:JSON.stringify(payload)});}else await api('/api/pilot/operations/initialize',{method:'POST',body:JSON.stringify(payload)});await loadPage('pilot-operations');setFlash('success',launch?'Launch profile saved.':'Go-live operations initialized.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelectorAll('[data-save-launch-check]').forEach(btn=>btn.addEventListener('click',async()=>{const id=btn.dataset.saveLaunchCheck;try{await api(`/api/pilot/operations/checklist/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:document.querySelector(`[data-launch-check-status="${CSS.escape(id)}"]`)?.value,ownerUserId:document.querySelector(`[data-launch-check-owner="${CSS.escape(id)}"]`)?.value||null,evidenceNote:document.querySelector(`[data-launch-check-note="${CSS.escape(id)}"]`)?.value||''})});await loadPage('pilot-operations');setFlash('success','Go-live check updated.');}catch(err){setFlash('error',err.message);}}));
  document.querySelector('#pilot-feedback-link-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const r=await api('/api/pilot/feedback-links',{method:'POST',body:JSON.stringify({pilotId:p.id,label:fd.get('label'),expiresDate:fd.get('expiresDate')||null})});try{await navigator.clipboard.writeText(r.link.url);alert(`Feedback link copied to clipboard:\n\n${r.link.url}`);}catch{window.prompt('Copy this feedback link now. The secret token is only returned when the link is created:',r.link.url);}await loadPage('pilot-operations');setFlash('success','External implementation feedback link created.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelectorAll('[data-revoke-feedback-link]').forEach(btn=>btn.addEventListener('click',async()=>{if(!confirm('Revoke this external feedback link?'))return;try{await api(`/api/pilot/feedback-links/${encodeURIComponent(btn.dataset.revokeFeedbackLink)}`,{method:'PATCH',body:JSON.stringify({active:false})});await loadPage('pilot-operations');setFlash('success','Feedback link revoked.');}catch(err){setFlash('error',err.message);}}));
  document.querySelectorAll('[data-save-feedback]').forEach(btn=>btn.addEventListener('click',async()=>{const id=btn.dataset.saveFeedback;try{await api(`/api/pilot/feedback/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:document.querySelector(`[data-feedback-status="${CSS.escape(id)}"]`)?.value,priority:document.querySelector(`[data-feedback-priority="${CSS.escape(id)}"]`)?.value,assignedToUserId:document.querySelector(`[data-feedback-owner="${CSS.escape(id)}"]`)?.value||null,internalNotes:document.querySelector(`[data-feedback-notes="${CSS.escape(id)}"]`)?.value||''})});await loadPage('pilot-operations');setFlash('success','Feedback triage updated.');}catch(err){setFlash('error',err.message);}}));
  document.querySelectorAll('[data-triage-feedback]').forEach(btn=>btn.addEventListener('click',async()=>{const id=btn.dataset.triageFeedback,item=feedback.find(x=>x.id===id);const due=prompt('Due date for the linked triage task (YYYY-MM-DD, optional):','');if(due===null)return;try{await api(`/api/pilot/feedback/${encodeURIComponent(id)}/triage`,{method:'POST',body:JSON.stringify({itemType:item?.category==='TRAINING'?'OTHER':item?.category||'OTHER',title:item?.subject,detail:item?.message,priority:item?.priority||'MEDIUM',assignedToUserId:item?.assignedToUserId||null,dueDate:due||null,createTask:true})});await loadPage('pilot-operations');setFlash('success','Feedback promoted to triage and a controlled task was created.');}catch(err){setFlash('error',err.message);}}));
  document.querySelectorAll('[data-save-triage]').forEach(btn=>btn.addEventListener('click',async()=>{const id=btn.dataset.saveTriage;try{await api(`/api/pilot/triage/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:document.querySelector(`[data-triage-status="${CSS.escape(id)}"]`)?.value,priority:document.querySelector(`[data-triage-priority="${CSS.escape(id)}"]`)?.value,assignedToUserId:document.querySelector(`[data-triage-owner="${CSS.escape(id)}"]`)?.value||null,dueDate:document.querySelector(`[data-triage-due="${CSS.escape(id)}"]`)?.value||null,resolution:document.querySelector(`[data-triage-resolution="${CSS.escape(id)}"]`)?.value||''})});await loadPage('pilot-operations');setFlash('success','Triage item updated.');}catch(err){setFlash('error',err.message);}}));
  document.querySelector('#pilot-success-review-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;const goalResults=(p.goals||[]).map((g,i)=>({goal:g,status:fd.get(`goal-status-${i}`),notes:fd.get(`goal-notes-${i}`)||''}));try{await api('/api/pilot/success-reviews',{method:'POST',body:JSON.stringify({pilotId:p.id,outcome:fd.get('outcome'),goalResults,wins:fd.get('wins'),gaps:fd.get('gaps'),risks:fd.get('risks'),customerDecision:fd.get('customerDecision'),nextSteps:fd.get('nextSteps')})});await loadPage('pilot-operations');setFlash('success','Implementation review recorded.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
}


function renderManufacturerAcceptance(){
  const d=state.data.acceptance||{},p=d.pilot,run=d.run,scenarios=d.scenarios||[],signoffs=d.signoffs||[],freezes=d.releaseFreezes||[],summary=d.summary||{};
  const canManage=can('pilot.ops.manage');
  if(!p){shell(`<div class="page-head"><div><h2>Go-live acceptance</h2><p>Formal workflow validation, evidence review, and release decision.</p></div></div><section class="panel"><div class="empty">Create an implementation plan before starting go-live acceptance.</div></section>`);return;}
  if(!run){shell(`
    <div class="page-head"><div><h2>Go-live acceptance</h2><p>Create an evidence-backed acceptance record without claiming external validation that has not happened.</p></div></div>
    <div class="alert info">The acceptance run combines recorded validation evidence from Security & data with human site walkthroughs. External items such as physical-device testing, restore evidence, independent security testing, regulatory review, and privacy/legal review must be completed before go-live approval is recorded.</div>
    <section class="panel"><h3>${escapeHtml(p.name)}</h3><p>Start the evidence-backed acceptance workflow when implementation readiness and go-live operations are ready for formal review.</p>${canManage?'<button class="primary" id="acceptance-initialize">Start go-live acceptance</button>':'<div class="empty">An authorized implementation administrator must initialize the acceptance run.</div>'}</section>`);
    document.querySelector('#acceptance-initialize')?.addEventListener('click',async()=>{try{await api('/api/pilot/acceptance/initialize',{method:'POST',body:JSON.stringify({pilotId:p.id})});await loadPage('acceptance');setFlash('success','Go-live acceptance initialized.');}catch(err){setFlash('error',err.message);}}); return;
  }
  const required=scenarios.filter(x=>x.required),passed=required.filter(x=>x.status==='PASS').length;
  const manual=scenarios.filter(x=>x.verificationMode!=='AUTO'),auto=scenarios.filter(x=>x.verificationMode==='AUTO');
  shell(`
    <div class="page-head"><div><h2>Go-live acceptance</h2><p>Workflow validation, external evidence, sign-off, and release decision for ${escapeHtml(p.name)}.</p></div>${pilotOpsStatusBadge(run.status)}</div>
    <div class="alert info">A PASS means evidence was actually produced. Automated rows only follow recorded validation evidence; human/evidence rows require a tester and evidence note. An approved release cannot be recorded until all required scenarios pass and required sign-offs exist.</div>
    <div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Required scenarios</div><div class="value">${passed}/${required.length}</div><div class="sub">Evidence-backed PASS</div></div>
      <div class="stat-card"><div class="label">Blocked</div><div class="value">${escapeHtml(summary.blockedRequired||0)}</div><div class="sub">Required scenarios blocked/failed</div></div>
      <div class="stat-card"><div class="label">High/critical triage</div><div class="value">${escapeHtml(summary.openHighCriticalTriage||0)}</div><div class="sub">Must be resolved before go-live approval</div></div>
      <div class="stat-card"><div class="label">Approved releases</div><div class="value">${freezes.length}</div><div class="sub">Go-live approval records</div></div>
    </div>
    <section class="panel"><div class="panel-head"><div><h3>Automated / recorded validation evidence</h3><p class="muted">These rows mirror the latest recorded validation evidence; they cannot be manually forced to PASS here.</p></div></div>
      ${auto.length?`<div class="table-wrap"><table><thead><tr><th>Scenario</th><th>Role</th><th>Status</th><th>Evidence</th></tr></thead><tbody>${auto.map(x=>`<tr><td><strong>${escapeHtml(x.title)}</strong><div class="muted">${escapeHtml(x.category)}</div></td><td>${escapeHtml(x.roleLabel)}</td><td>${pilotOpsStatusBadge(x.status)}</td><td>${escapeHtml(x.evidenceNote||'No evidence recorded.')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No automated scenarios.</div>'}
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Customer walkthrough and external-review scenarios</h3><p class="muted">Use real testers and concrete evidence references; do not mark PASS from assumptions.</p></div></div>
      ${manual.length?`<div class="table-wrap"><table><thead><tr><th>Scenario</th><th>Role</th><th>Status</th><th>Tester / evidence</th>${canManage?'<th>Save</th>':''}</tr></thead><tbody>${manual.map(x=>`<tr><td><strong>${escapeHtml(x.title)}</strong><div class="muted">${escapeHtml(x.description)}</div></td><td>${escapeHtml(x.roleLabel)}<div class="muted">${escapeHtml(x.verificationMode)}</div></td><td>${canManage&&!['ACCEPTED','REJECTED'].includes(run.status)?`<select data-acceptance-status="${escapeHtml(x.id)}">${['NOT_STARTED','IN_PROGRESS','PASS','FAIL','BLOCKED'].map(v=>`<option value="${v}" ${x.status===v?'selected':''}>${v.replaceAll('_',' ')}</option>`).join('')}</select>`:pilotOpsStatusBadge(x.status)}</td><td>${canManage&&!['ACCEPTED','REJECTED'].includes(run.status)?`<input autocapitalize="words" data-acceptance-tester="${escapeHtml(x.id)}" value="${escapeHtml(x.testerName||'')}" placeholder="Tester name"><textarea rows="2" data-acceptance-note="${escapeHtml(x.id)}" placeholder="Evidence, device/browser, record IDs, observations">${escapeHtml(x.evidenceNote||'')}</textarea>`:`${escapeHtml(x.testerName||'—')}<div>${escapeHtml(x.evidenceNote||'')}</div>`}</td>${canManage&&!['ACCEPTED','REJECTED'].includes(run.status)?`<td><button class="ghost" data-save-acceptance="${escapeHtml(x.id)}">Save</button></td>`:''}</tr>`).join('')}</tbody></table></div>`:'<div class="empty">No manual acceptance scenarios.</div>'}
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Acceptance sign-offs</h3><p class="muted">Customer EHS and platform-owner acceptance are required before the run can become accepted.</p></div></div>
      ${signoffs.length?`<div class="table-wrap"><table><thead><tr><th>Type</th><th>Signer</th><th>Decision</th><th>Notes</th><th>Time</th></tr></thead><tbody>${signoffs.map(x=>`<tr><td>${escapeHtml(x.type)}</td><td><strong>${escapeHtml(x.signerName)}</strong><div class="muted">${escapeHtml(x.signerTitle||'')}</div></td><td>${pilotOpsStatusBadge(x.decision)}</td><td>${escapeHtml(x.notes||'')}</td><td>${escapeHtml(formatDate(x.signedAt,true))}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No acceptance sign-offs recorded.</div>'}
      ${canManage&&!['ACCEPTED','REJECTED'].includes(run.status)?`<form id="acceptance-signoff-form" class="form-grid" style="margin-top:16px"><label>Sign-off type<select name="type"><option value="MANUFACTURER_EHS">Customer EHS</option><option value="MANUFACTURER_ADMIN">Customer administrator</option><option value="PLATFORM_OWNER">Platform owner</option></select></label><label>Decision<select name="decision"><option value="ACCEPT">Accept</option><option value="ACCEPT_WITH_ACTIONS">Accept with actions</option><option value="REJECT">Reject</option></select></label><label>Signer name<input name="signerName" autocapitalize="words" required></label><label>Signer title<input name="signerTitle"></label><label class="full">Notes<textarea name="notes" rows="2"></textarea></label><div class="full"><button class="secondary" type="submit">Record sign-off</button></div></form>`:''}
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Go-live approval record</h3><p class="muted">The system will reject this action until acceptance is complete and blocking defects or incidents are cleared.</p></div><button class="ghost" id="acceptance-export">Export acceptance CSV</button></div>
      ${freezes.length?`<div class="table-wrap"><table><thead><tr><th>Status</th><th>Approved by</th><th>Regression summary</th><th>Time</th></tr></thead><tbody>${freezes.map(x=>`<tr><td>${pilotOpsStatusBadge(x.status)}</td><td>${escapeHtml(x.frozenByName)}</td><td>${escapeHtml(x.regressionSummary)}</td><td>${escapeHtml(formatDate(x.frozenAt,true))}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No go-live approval has been recorded.</div>'}
      ${canManage&&!freezes.length?`<form id="release-freeze-form" class="form-grid" style="margin-top:16px"><label class="full">Final regression summary<textarea name="regressionSummary" rows="3" required placeholder="Record the final regression result and blocking-defect status."></textarea></label><label class="full">Known issues, one per line<textarea name="knownIssues" rows="3"></textarea></label><label class="full">Remaining external gates, one per line<textarea name="externalGates" rows="3" placeholder="Should normally be empty before release approval."></textarea></label><label>Package manifest SHA-256<input name="manifestSha256" spellcheck="false" placeholder="Optional release package hash"></label><div></div><div class="full"><button class="primary" type="submit">Record go-live approval</button></div></form>`:''}
    </section>`);
  document.querySelectorAll('[data-save-acceptance]').forEach(btn=>btn.addEventListener('click',async()=>{const id=btn.dataset.saveAcceptance;try{await api(`/api/pilot/acceptance/scenarios/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:document.querySelector(`[data-acceptance-status="${CSS.escape(id)}"]`)?.value,testerName:document.querySelector(`[data-acceptance-tester="${CSS.escape(id)}"]`)?.value||'',evidenceNote:document.querySelector(`[data-acceptance-note="${CSS.escape(id)}"]`)?.value||''})});await loadPage('acceptance');setFlash('success','Acceptance scenario updated.');}catch(err){setFlash('error',err.message);}}));
  document.querySelector('#acceptance-signoff-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/pilot/acceptance/signoffs',{method:'POST',body:JSON.stringify({runId:run.id,type:fd.get('type'),decision:fd.get('decision'),signerName:fd.get('signerName'),signerTitle:fd.get('signerTitle'),notes:fd.get('notes')})});await loadPage('acceptance');setFlash('success','Acceptance sign-off recorded.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#release-freeze-form')?.addEventListener('submit',async e=>{e.preventDefault();if(!confirm('Record go-live approval for this implementation?'))return;const fd=new FormData(e.currentTarget),lines=v=>String(v||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);const btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/pilot/acceptance/release-freeze',{method:'POST',body:JSON.stringify({runId:run.id,regressionSummary:fd.get('regressionSummary'),knownIssues:lines(fd.get('knownIssues')),externalGates:lines(fd.get('externalGates')),manifestSha256:fd.get('manifestSha256')})});await loadPage('acceptance');setFlash('success','Go-live approval recorded for this acceptance run.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#acceptance-export')?.addEventListener('click',async()=>{try{await downloadApiFile('/api/pilot/acceptance/report.csv','divine-safetyops-go-live-acceptance.csv');setFlash('success','Go-live acceptance CSV exported.');}catch(err){setFlash('error',err.message);}});
}


function renderPilotDeployment(){
  const d=state.data.pilotDeployment||{},p=d.pilot,run=d.acceptanceRun,deployments=d.deployments||[],evidence=d.evidence||[],deviceTests=d.deviceTests||[],deviceSummary=d.deviceSummary||{},autoGates=d.autoGates||[],scenarios=d.acceptanceScenarios||[];
  const canManage=can('pilot.ops.manage'),canExport=can('pilot.export');
  if(!p){shell(`<div class="page-head"><div><h2>Deployment verification</h2><p>Validate deployment, device coverage, evidence capture, and release readiness.</p></div></div><section class="panel"><div class="empty">Create an implementation plan before using deployment verification.</div></section>`);return;}
  const latestDeployment=deployments[0]||null,gateFailures=autoGates.filter(x=>x.status!=='PASS').length;
  const scenarioOptions=scenarios.map(x=>`<option value="${escapeHtml(x.code)}">${escapeHtml(x.code)} · ${escapeHtml(x.title)}</option>`).join('');
  shell(`
    <div class="page-head"><div><h2>Deployment verification</h2><p>Validate deployment, browser and device coverage, evidence collection, and acceptance-package export for ${escapeHtml(p.name)}.</p></div>${latestDeployment?pilotOpsStatusBadge(latestDeployment.status):''}</div>
    <div class="alert info">This workspace records evidence from real deployment and plant testing. Recording a deployment, pen-test report, restore drill, or legal review does not mean the platform performed that external work itself.</div>
    <div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Deployment</div><div class="value">${escapeHtml(latestDeployment?.status||'NONE')}</div><div class="sub">${escapeHtml(latestDeployment?.hostname||'No production hostname recorded')}</div></div>
      <div class="stat-card"><div class="label">Evidence</div><div class="value">${evidence.length}</div><div class="sub">Go-live evidence artifacts</div></div>
      <div class="stat-card"><div class="label">Device tests</div><div class="value">${Number(deviceSummary.total||0)}</div><div class="sub">${Number(deviceSummary.fail||0)} failed · ${Number(deviceSummary.offlineReconnectTests||0)} offline/reconnect</div></div>
      <div class="stat-card"><div class="label">Auto gates remaining</div><div class="value">${gateFailures}</div><div class="sub">Required validation evidence not yet passed</div></div>
    </div>
    <section class="panel"><div class="panel-head"><div><h3>Go-live acceptance gates</h3><p class="muted">These gates are tied to validation evidence recorded under Security & data; notes cannot bypass required evidence.</p></div>${run?`<span class="badge">${escapeHtml(run.status)}</span>`:''}</div>
      ${autoGates.length?`<div class="table-wrap"><table><thead><tr><th>Gate</th><th>Validation</th><th>Status</th><th>Evidence</th></tr></thead><tbody>${autoGates.map(x=>`<tr><td><strong>${escapeHtml(x.title)}</strong></td><td>${escapeHtml(x.validationType)}</td><td><span class="badge ${x.status==='PASS'?'green':x.status==='FAIL'?'red':'amber'}">${escapeHtml(x.status)}</span></td><td>${escapeHtml(x.summary||'No validation evidence recorded.')}${x.performedAt?`<div class="muted">${escapeHtml(formatDate(x.performedAt,true))}</div>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Initialize go-live acceptance to see required gates.</div>'}
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Deployment records</h3><p class="muted">Capture the actual provider deployment reference, hostname, package hash, and outcome.</p></div></div>
      ${deployments.length?`<div class="table-wrap"><table><thead><tr><th>Status</th><th>Environment</th><th>Hostname</th><th>Provider deployment</th><th>Manifest</th><th>Time</th></tr></thead><tbody>${deployments.map(x=>`<tr><td>${pilotOpsStatusBadge(x.status)}</td><td>${escapeHtml(x.environment)}</td><td>${escapeHtml(x.hostname||'—')}</td><td><code>${escapeHtml(x.providerDeploymentId||'—')}</code></td><td>${x.manifestSha256?`<code>${escapeHtml(x.manifestSha256.slice(0,16))}…</code>`:'—'}</td><td>${escapeHtml(formatDate(x.createdAt,true))}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No deployment records yet.</div>'}
      ${canManage?`<form id="pilot-deployment-form" class="form-grid" style="margin-top:18px"><label>Status<select name="status"><option value="PLANNED">Planned</option><option value="DEPLOYING">Deploying</option><option value="ACTIVE">Active</option><option value="FAILED">Failed</option><option value="ROLLED_BACK">Rolled back</option></select></label><label>Environment<input name="environment" value="production" aria-label="Deployment environment"></label><label>Application hostname<input name="hostname" spellcheck="false" placeholder="app.example.com"></label><label>Deployment reference<input name="providerDeploymentId" spellcheck="false" placeholder="Provider deployment or release ID"></label><label class="full">Package manifest SHA-256<input name="manifestSha256" spellcheck="false" placeholder="64-character SHA-256"></label><label class="full">Notes<textarea name="notes" rows="3" placeholder="Deployment command/output reference, rollback notes, validation context"></textarea></label><div class="full"><button class="primary" type="submit">Record deployment</button></div></form>`:''}
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Acceptance evidence</h3><p class="muted">Record external reports, tool output, notifications, workflow walkthroughs, regulatory/legal review, and other implementation evidence.</p></div>${canExport?'<button class="ghost" id="pilot-evidence-export">Export evidence JSON</button>':''}</div>
      ${evidence.length?`<div class="table-wrap"><table><thead><tr><th>Observed</th><th>Type</th><th>Status</th><th>Title</th><th>Scenario</th><th>Source</th></tr></thead><tbody>${evidence.slice(0,100).map(x=>`<tr><td>${escapeHtml(formatDate(x.observedAt,true))}</td><td>${escapeHtml(x.evidenceType)}</td><td><span class="badge ${x.status==='PASS'?'green':x.status==='FAIL'?'red':'amber'}">${escapeHtml(x.status)}</span></td><td><strong>${escapeHtml(x.title)}</strong>${x.notes?`<div class="muted">${escapeHtml(x.notes)}</div>`:''}${x.artifactReference?`<div><code>${escapeHtml(x.artifactReference)}</code></div>`:''}</td><td>${escapeHtml(x.scenarioCode||'—')}</td><td>${escapeHtml(x.sourceKind)}<div class="muted">${escapeHtml(x.capturedByName||'')}</div></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No implementation evidence recorded yet.</div>'}
      ${canManage?`<form id="pilot-evidence-form" class="form-grid" style="margin-top:18px"><label>Evidence type<select name="evidenceType">${['DEPLOYMENT','RESTORE','DEVICE_BROWSER','SECURITY_REVIEW','REGULATORY_REVIEW','PRIVACY_LEGAL','NOTIFICATION','QR_MOBILE','OFFLINE_SYNC','WORKFLOW','REPORT_EXPORT','OTHER'].map(x=>`<option>${x}</option>`).join('')}</select></label><label>Status<select name="status"><option value="PASS">Pass</option><option value="WARN">Needs attention</option><option value="FAIL">Failed</option><option value="INFO">Informational</option></select></label><label>Source<select name="sourceKind"><option value="USER_RECORDED">User recorded</option><option value="TOOL_OUTPUT">Tool output</option><option value="EXTERNAL_REPORT">External report</option><option value="SYSTEM">System generated</option></select></label><label>Acceptance scenario<select name="scenarioCode"><option value="">Not linked</option>${scenarioOptions}</select></label><label class="full">Title<input name="title" required></label><label>Artifact/report reference<input name="artifactReference" spellcheck="false" placeholder="Report ID, ticket, object reference, etc."></label><label>Artifact SHA-256<input name="artifactSha256" spellcheck="false" placeholder="Optional 64-character digest"></label><label>Tester name<input name="testerName" autocapitalize="words" placeholder="Required only when passing linked human scenario"></label><label class="checkbox"><input type="checkbox" name="markScenarioPass"> Mark linked HUMAN/EVIDENCE scenario PASS</label><label class="full">Evidence notes<textarea name="notes" rows="3" required></textarea></label><div class="full"><button class="secondary" type="submit">Record evidence</button></div></form>`:''}
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Device / browser / connectivity matrix</h3><p class="muted">Record the real hardware, browser, connectivity, and workflow combinations used during implementation.</p></div></div>
      ${deviceTests.length?`<div class="table-wrap"><table><thead><tr><th>Tested</th><th>Platform / device</th><th>Browser</th><th>Network</th><th>Workflow</th><th>Status</th><th>Tester</th></tr></thead><tbody>${deviceTests.slice(0,100).map(x=>`<tr><td>${escapeHtml(formatDate(x.testedAt,true))}</td><td>${escapeHtml(x.platform)}${x.deviceModel?`<div class="muted">${escapeHtml(x.deviceModel)}</div>`:''}</td><td>${escapeHtml(x.browser)} ${escapeHtml(x.browserVersion||'')}</td><td>${escapeHtml(x.networkMode)}</td><td>${escapeHtml(x.workflow)}</td><td><span class="badge ${x.status==='PASS'?'green':x.status==='FAIL'?'red':'amber'}">${escapeHtml(x.status)}</span></td><td>${escapeHtml(x.testedBy)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No physical device/browser tests recorded yet.</div>'}
      ${canManage?`<form id="pilot-device-test-form" class="form-grid" style="margin-top:18px"><label>Platform<input name="platform" placeholder="iOS 18 / Windows 11 / Android" required></label><label>Device model<input name="deviceModel" placeholder="iPhone 15, Zebra TC57, Dell Latitude"></label><label>Browser<input name="browser" placeholder="Safari / Chrome / Edge" required></label><label>Browser version<input name="browserVersion"></label><label>Network<select name="networkMode"><option value="ONLINE">Online</option><option value="POOR">Limited connection</option><option value="OFFLINE_RECONNECT">Offline / reconnect</option></select></label><label>Status<select name="status"><option>PASS</option><option>WARN</option><option>FAIL</option></select></label><label>Tester<input name="testedBy" required></label><label>Workflow<input name="workflow" placeholder="QR report, inspection, JSA, corrective action" required></label><label class="full">Notes<textarea name="notes" rows="2"></textarea></label><div class="full"><button class="secondary" type="submit">Record device test</button></div></form>`:''}
    </section>
  `);
  document.querySelector('#pilot-deployment-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/pilot/deployment/runs',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await loadPage('pilot-deployment');setFlash('success','Deployment record saved.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#pilot-evidence-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),body=Object.fromEntries(fd);body.markScenarioPass=fd.get('markScenarioPass')==='on';const btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/pilot/deployment/evidence',{method:'POST',body:JSON.stringify(body)});await loadPage('pilot-deployment');setFlash('success','Implementation evidence recorded.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#pilot-device-test-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/pilot/deployment/device-tests',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await loadPage('pilot-deployment');setFlash('success','Device/browser test recorded.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#pilot-evidence-export')?.addEventListener('click',async()=>{try{await downloadApiFile('/api/pilot/deployment/evidence-pack.json','divine-safetyops-implementation-evidence-pack.json');setFlash('success','Implementation evidence pack exported.');}catch(err){setFlash('error',err.message);}});
}

function renderCustomerOnboarding(){
  const d=state.data.customerOnboarding||{},p=d.pilot,run=d.run,summary=d.summary||{},items=d.checklist||[],imports=d.imports||[],training=d.training||[],approvals=d.approvals||[];
  const canManage=can('pilot.ops.manage'),canExport=can('pilot.export');
  if(!p){shell(`<div class="page-head"><div><h2>Onboarding</h2><p>Prepare customer data, training, approvals, and operational handoff.</p></div></div><section class="panel"><div class="empty">Create an implementation plan before starting onboarding.</div></section>`);return;}
  if(!run){shell(`<div class="page-head"><div><h2>Onboarding</h2><p>Turn the accepted implementation into a controlled customer go-live for ${escapeHtml(p.name)}.</p></div></div><section class="panel"><div class="panel-head"><div><h3>Start onboarding</h3><p class="muted">This creates the evidence-backed launch checklist; it does not mark the customer live.</p></div></div>${canManage?`<form id="customer-onboarding-init" class="form-grid"><label>Launch owner<input name="launchOwner" required value="${escapeHtml(state.me?.user?.name||'')}"></label><label>Target go-live<input name="targetGoLiveAt" type="datetime-local"></label><label class="full">Notes<textarea name="notes" rows="3"></textarea></label><div class="full"><button class="primary" type="submit">Start onboarding</button></div></form>`:'<div class="empty">An EHS administrator or platform administrator must initialize onboarding.</div>'}</section>`);document.querySelector('#customer-onboarding-init')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button');btn.disabled=true;try{await api('/api/pilot/onboarding/initialize',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await loadPage('customer-onboarding');setFlash('success','Customer onboarding initialized.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});return;}
  const req=Number(summary.requiredCount||0),passed=Number(summary.passedRequired||0),blockers=summary.blockers||[];
  shell(`
    <div class="page-head"><div><h2>Onboarding</h2><p>Data staging, customer training, approvals, and operational handoff for ${escapeHtml(p.name)}.</p></div>${pilotOpsStatusBadge(run.status)}</div>
    <div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Required gates</div><div class="value">${passed}/${req}</div><div class="sub">Evidence-backed launch checklist</div></div>
      <div class="stat-card"><div class="label">Blocked imports</div><div class="value">${Number(summary.blockedImports||0)}</div><div class="sub">Dry-run data validation only</div></div>
      <div class="stat-card"><div class="label">Training handoffs</div><div class="value">${training.filter(x=>x.status==='COMPLETE').length}</div><div class="sub">Completed sessions</div></div>
      <div class="stat-card"><div class="label">Approvals</div><div class="value">${approvals.filter(x=>['APPROVE','APPROVE_WITH_ACTIONS'].includes(x.decision)).length}</div><div class="sub">Recorded go-live decisions</div></div>
    </div>
    ${blockers.length?`<div class="alert warning"><strong>${blockers.length} required onboarding gate(s) are still open.</strong><br>${escapeHtml(blockers.slice(0,8).map(x=>x.title).join(' · '))}</div>`:'<div class="alert success"><strong>Checklist gates are clear.</strong> Go-live still requires the required approval records and no blocked import validation.</div>'}
    <section class="panel"><div class="panel-head"><div><h3>Launch checklist</h3><p class="muted">AUTO gates are derived from real acceptance/deployment/security evidence. Human gates require a named owner and evidence note.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>Gate</th><th>Mode</th><th>Status</th><th>Owner / evidence</th>${canManage?'<th></th>':''}</tr></thead><tbody>${items.map(x=>`<tr><td><strong>${escapeHtml(x.title)}</strong><div class="muted">${escapeHtml(x.category)} · ${escapeHtml(x.description)}</div></td><td>${escapeHtml(x.verificationMode)}</td><td>${x.verificationMode==='HUMAN'&&canManage?`<select data-onboarding-status="${escapeHtml(x.id)}">${['NOT_STARTED','IN_PROGRESS','PASS','BLOCKED'].map(v=>`<option value="${v}" ${x.status===v?'selected':''}>${v.replaceAll('_',' ')}</option>`).join('')}</select>`:`<span class="badge ${x.status==='PASS'?'green':x.status==='BLOCKED'?'red':'amber'}">${escapeHtml(x.status)}</span>`}</td><td>${x.verificationMode==='HUMAN'&&canManage?`<input autocapitalize="words" data-onboarding-owner="${escapeHtml(x.id)}" value="${escapeHtml(x.ownerName||'')}" placeholder="Owner/tester"><textarea rows="2" data-onboarding-note="${escapeHtml(x.id)}" placeholder="Evidence and result">${escapeHtml(x.evidenceNote||'')}</textarea>`:`${escapeHtml(x.ownerName||'')}${x.evidenceNote?`<div>${escapeHtml(x.evidenceNote)}</div>`:''}`}</td>${canManage?`<td>${x.verificationMode==='HUMAN'?`<button class="ghost" data-save-onboarding="${escapeHtml(x.id)}">Save</button>`:''}</td>`:''}</tr>`).join('')}</tbody></table></div>
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Data import validation</h3><p class="muted">Dry-run validation only. v29 does not silently insert customer data from uploaded CSV.</p></div></div>
      ${imports.length?`<div class="table-wrap"><table><thead><tr><th>Validated</th><th>Dataset</th><th>Source</th><th>Status</th><th>Rows</th><th>Errors</th></tr></thead><tbody>${imports.slice(0,50).map(x=>`<tr><td>${escapeHtml(formatDate(x.validatedAt,true))}</td><td>${escapeHtml(x.datasetType)}</td><td><strong>${escapeHtml(x.sourceName)}</strong><div class="muted"><code>${escapeHtml(x.sourceSha256.slice(0,16))}…</code></div></td><td><span class="badge ${x.status==='VALIDATED'?'green':x.status==='BLOCKED'?'red':'amber'}">${escapeHtml(x.status)}</span></td><td>${x.validRows}/${x.rowCount}</td><td>${x.errors.length?escapeHtml(x.errors.slice(0,3).map(e=>`row ${e.row}: ${e.message}`).join(' | ')):'—'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No customer import files have been dry-run validated.</div>'}
      ${canManage?`<form id="customer-import-form" class="form-grid" style="margin-top:18px"><label>Dataset<select name="datasetType"><option value="FACILITIES">Facilities</option><option value="PEOPLE">People</option><option value="TRAINING_COURSES">Training courses</option><option value="ASSETS">Assets</option><option value="CHEMICALS">Chemicals</option><option value="OTHER">Other</option></select></label><label>Source filename<input name="sourceName" value="customer-import.csv" required></label><label class="full">Choose CSV<input id="customer-import-file" type="file" accept=".csv,text/csv"></label><label class="full">CSV contents<textarea name="csvText" rows="7" required placeholder="name,code&#10;Main Plant,MAIN"></textarea></label><label class="full">Notes<textarea name="notes" rows="2"></textarea></label><div class="full"><button class="secondary" type="submit">Validate import only</button></div></form>`:''}
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Training & handoff</h3><p class="muted">Record the real customer sessions used to transfer administration and operating ownership.</p></div></div>
      ${training.length?`<div class="table-wrap"><table><thead><tr><th>Audience</th><th>Session</th><th>Trainer</th><th>Status</th><th>Attendees</th><th>Evidence</th></tr></thead><tbody>${training.map(x=>`<tr><td>${escapeHtml(x.audience)}</td><td><strong>${escapeHtml(x.title)}</strong><div class="muted">${escapeHtml(x.sessionAt?formatDate(x.sessionAt,true):'')}</div></td><td>${escapeHtml(x.trainer)}</td><td>${pilotOpsStatusBadge(x.status)}</td><td>${x.attendeeCount}</td><td>${escapeHtml(x.evidenceReference||x.notes||'—')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No training/handoff sessions recorded.</div>'}
      ${canManage?`<form id="customer-training-form" class="form-grid" style="margin-top:18px"><label>Audience<select name="audience"><option>ADMIN</option><option>EHS</option><option>SUPERVISOR</option><option>EMPLOYEE</option><option>IT</option><option>EXECUTIVE</option><option>OTHER</option></select></label><label>Status<select name="status"><option value="SCHEDULED">Scheduled</option><option value="PARTIAL">Partially complete</option><option value="COMPLETE">Complete</option><option value="CANCELLED">Cancelled</option></select></label><label>Session title<input name="title" required></label><label>Trainer<input name="trainer" required></label><label>Attendee count<input name="attendeeCount" type="number" min="0" value="0"></label><label>Session time<input name="sessionAt" type="datetime-local"></label><label class="full">Evidence reference<input name="evidenceReference" placeholder="Attendance sheet, ticket, recording, document ID"></label><label class="full">Notes<textarea name="notes" rows="2"></textarea></label><div class="full"><button class="secondary" type="submit">Record handoff</button></div></form>`:''}
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Go-live approvals</h3><p class="muted">Customer EHS and Platform Owner approval are mandatory. A rejection blocks go-live until superseded by a later approval.</p></div>${canExport?'<button class="ghost" id="customer-handoff-export">Export handoff JSON</button>':''}</div>
      ${approvals.length?`<div class="table-wrap"><table><thead><tr><th>Type</th><th>Approver</th><th>Decision</th><th>Notes</th><th>Time</th></tr></thead><tbody>${approvals.map(x=>`<tr><td>${escapeHtml(x.type)}</td><td><strong>${escapeHtml(x.approverName)}</strong><div class="muted">${escapeHtml(x.approverTitle||'')}</div></td><td>${pilotOpsStatusBadge(x.decision)}</td><td>${escapeHtml(x.notes||'')}</td><td>${escapeHtml(formatDate(x.approvedAt,true))}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No go-live approvals recorded.</div>'}
      ${canManage?`<form id="customer-approval-form" class="form-grid" style="margin-top:18px"><label>Approval type<select name="type"><option value="MANUFACTURER_EHS">Customer EHS</option><option value="MANUFACTURER_IT">Customer IT</option><option value="PLATFORM_OWNER">Platform owner</option></select></label><label>Decision<select name="decision"><option value="APPROVE">Approve</option><option value="APPROVE_WITH_ACTIONS">Approve with actions</option><option value="REJECT">Reject</option></select></label><label>Approver name<input name="approverName" required></label><label>Title<input name="approverTitle"></label><label class="full">Notes<textarea name="notes" rows="2"></textarea></label><div class="full"><button class="secondary" type="submit">Record approval</button></div></form>`:''}
    </section>
    <section class="panel"><div class="panel-head"><div><h3>Go-live</h3><p class="muted">The system rechecks every required gate, blocked import, and required approval before it changes this onboarding run to LIVE.</p></div></div>${run.status==='LIVE'?`<div class="alert success"><strong>Customer workspace is LIVE.</strong> Recorded ${escapeHtml(formatDate(run.liveAt,true))}.</div>`:canManage?`<form id="customer-go-live-form" class="form-grid"><label class="full">Type <strong>GO LIVE</strong> to confirm<input name="confirmation" spellcheck="false" autocomplete="off" required></label><div class="full"><button class="primary" type="submit">Run final gate and go live</button></div></form>`:'<div class="empty">Go-live can only be executed by an authorized implementation manager.</div>'}</section>
  `);
  document.querySelectorAll('[data-save-onboarding]').forEach(btn=>btn.addEventListener('click',async()=>{const id=btn.dataset.saveOnboarding;try{await api(`/api/pilot/onboarding/checklist/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status:document.querySelector(`[data-onboarding-status="${CSS.escape(id)}"]`)?.value,ownerName:document.querySelector(`[data-onboarding-owner="${CSS.escape(id)}"]`)?.value||'',evidenceNote:document.querySelector(`[data-onboarding-note="${CSS.escape(id)}"]`)?.value||''})});await loadPage('customer-onboarding');setFlash('success','Onboarding gate updated.');}catch(err){setFlash('error',err.message);}}));
  document.querySelector('#customer-import-file')?.addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;const form=document.querySelector('#customer-import-form');form.elements.sourceName.value=file.name;form.elements.csvText.value=await file.text();});
  document.querySelector('#customer-import-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/pilot/onboarding/imports/validate',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await loadPage('customer-onboarding');setFlash('success','Customer import dry-run validation recorded.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#customer-training-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/pilot/onboarding/training',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await loadPage('customer-onboarding');setFlash('success','Training/handoff record saved.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#customer-approval-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/pilot/onboarding/approvals',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await loadPage('customer-onboarding');setFlash('success','Go-live approval recorded.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#customer-go-live-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);if(!confirm('Run the final go-live gate for this customer?'))return;const btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/pilot/onboarding/go-live',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await loadPage('customer-onboarding');setFlash('success','Customer go-live recorded as LIVE.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#customer-handoff-export')?.addEventListener('click',async()=>{try{await downloadApiFile('/api/pilot/onboarding/handoff-pack.json','divine-safetyops-customer-handoff-pack.json');setFlash('success','Customer handoff pack exported.');}catch(err){setFlash('error',err.message);}});
}

function renderIntegrations(){
  const d=state.data.integrations||{connections:[],outbox:[],deliveryAttempts:[],cmmsWorkOrders:[],itaExports:[],itaEstablishmentLinks:[],itaSubmissions:[],sso:null};
  const con=(d.connections||[]).filter((c)=>!['DIRECTORY','MICROSOFT_ENTRA'].includes(c.type)), outbox=d.outbox||[], cmms=d.cmmsWorkOrders||[], itaLinks=d.itaEstablishmentLinks||[], itaSubmissions=d.itaSubmissions||[];
  const facilities=state.data.facilities||[], canManage=can('integrations.manage'), canSync=can('integrations.sync');
  const cmmsConnections=con.filter(c=>c.type==='CMMS'), itaConnections=con.filter(c=>c.type==='OSHA_ITA');
  const filingYear=new Date().getUTCFullYear()-1;
  shell(`
    <div class="page-head"><div><h2>Integrations</h2><p>Connect identity, directory, collaboration, maintenance, webhooks, and OSHA ITA workflows when your organization is ready.</p></div></div>
    <div class="alert info">Integration credentials are stored as deployment secrets and are not displayed in this workspace. Connections remain inactive until the required provider credentials are configured.</div>
    <div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Connections</div><div class="value">${con.length}</div><div class="sub">Configured enterprise endpoints</div></div>
      <div class="stat-card"><div class="label">Pending / failed</div><div class="value">${outbox.filter(x=>x.status==='PENDING'||x.status==='FAILED').length}</div><div class="sub">Retryable outbound work</div></div>
      <div class="stat-card"><div class="label">ITA transmissions</div><div class="value">${itaSubmissions.length}</div><div class="sub">Preview and submitted transmission history</div></div>
    </div>
    ${canManage?`<section class="panel"><div class="panel-head"><div><h3>Add live connection</h3><p class="muted">Add provider routing details here. Sensitive credentials stay in protected deployment secrets and are never displayed in the app.</p></div></div><form id="integration-connection-form" class="form-grid">
      <label>Type<select name="type" required><option value="OIDC">OpenID Connect (OIDC)</option><option value="EMAIL">Email</option><option value="TEAMS">Microsoft Teams</option><option value="SLACK">Slack</option><option value="WEBHOOK">Webhook</option><option value="CMMS">CMMS / maintenance</option><option value="OSHA_ITA">OSHA ITA</option></select></label>
      <label>Name<input name="name" required placeholder="Company directory"></label>
      <label>Provider<input name="provider" placeholder="Microsoft / Slack / MaintainX / custom"></label>
      <label>Credential secret<input name="secretBindingName" spellcheck="false" placeholder="Protected credential name"></label>
      <label class="full">Connection configuration<textarea name="config" rows="4" placeholder='Enter provider routing/configuration JSON. Sensitive credentials belong in the protected credential secret above.'></textarea><small>Configuration saved here must not contain passwords, tokens, or client secrets.</small></label>
      <div class="full"><button class="primary" type="submit">Add connection</button></div>
    </form></section>`:''}
    <section class="panel"><div class="panel-head"><h3>Connections</h3><span class="muted">${con.length} configured</span></div>${con.length?`<div class="table-wrap"><table><thead><tr><th>Name</th><th>Type</th><th>Status</th><th>Credentials</th>${canManage?'<th>Actions</th>':''}</tr></thead><tbody>${con.map(c=>`<tr><td><strong>${escapeHtml(c.name)}</strong><div class="muted">${escapeHtml(c.provider||'')}</div></td><td>${escapeHtml(c.type)}</td><td><span class="badge ${c.status==='ACTIVE'?'green':''}">${escapeHtml(c.status)}</span></td><td>${escapeHtml(c.secretBindingName||'None')}</td>${canManage?`<td><button class="ghost" data-secret-status="${escapeHtml(c.id)}">Check credentials</button>${['TEAMS','SLACK','WEBHOOK'].includes(c.type)?` <button class="ghost" data-test-integration="${escapeHtml(c.id)}">Send test</button>`:''}</td>`:''}</tr>`).join('')}</tbody></table></div>`:'<div class="empty">No integrations configured yet.</div>'}</section>
    ${canManage?`<section class="panel"><div class="panel-head"><div><h3>OIDC / Microsoft Entra SSO</h3><p class="muted">Authorization Code + PKCE, state/nonce validation, signed ID-token verification, and existing-member enforcement are active.</p></div></div><form id="sso-config-form" class="form-grid">
      <label>Provider<select name="provider"><option value="MICROSOFT_ENTRA" ${d.sso?.provider==='MICROSOFT_ENTRA'?'selected':''}>Microsoft Entra</option><option value="OIDC" ${d.sso?.provider==='OIDC'?'selected':''}>Generic OIDC</option></select></label>
      <label>Issuer URL<input name="issuerUrl" type="url" value="${escapeHtml(d.sso?.issuerUrl||'')}" placeholder="https://login.microsoftonline.com/TENANT/v2.0" required></label>
      <label>Client ID<input name="clientId" spellcheck="false" value="${escapeHtml(d.sso?.clientId||'')}" required></label>
      <label>Credential secret (optional)<input name="secretBindingName" spellcheck="false" value="${escapeHtml(d.sso?.secretBindingName||'')}" placeholder="OIDC_CLIENT_SECRET"></label>
      <label>Email domain<input name="emailDomain" spellcheck="false" value="${escapeHtml(d.sso?.emailDomain||'')}" placeholder="company.com" required></label>
      <label>Scopes<input name="scopes" spellcheck="false" value="${escapeHtml(d.sso?.scopes||'openid profile email')}"></label>
      <label><input type="checkbox" name="enabled" ${d.sso?.enabled?'checked':''}> Enable company SSO</label>
      <div class="full"><button class="primary" type="submit">Save live SSO configuration</button></div>
    </form></section>`:''}
    ${canManage&&cmmsConnections.length?`<section class="panel"><div class="panel-head"><div><h3>CMMS work orders</h3><p class="muted">Creates work orders through the configured REST adapter and can poll provider status using the connection statusPath.</p></div>${canSync?'<button class="secondary" id="cmms-status-sync">Sync external statuses</button>':''}</div><form id="cmms-work-order-form" class="form-grid"><label>CMMS connection<select name="connectionId">${cmmsConnections.map(c=>`<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}</select></label><label>Source type<select name="sourceType"><option value="CORRECTIVE_ACTION">Corrective action</option><option value="ASSET">Asset</option><option value="INSPECTION_FINDING">Inspection finding</option><option value="SAFETY_REPORT">Safety report</option></select></label><label>Source record ID<input name="sourceId" spellcheck="false" required></label><label>Title<input name="title" required></label><label class="full">Description<textarea name="description" rows="3"></textarea></label><div class="full"><button class="primary" type="submit">Queue live CMMS creation</button></div></form>${cmms.length?`<div class="table-wrap"><table><thead><tr><th>Title</th><th>External ID</th><th>Status</th></tr></thead><tbody>${cmms.map(w=>`<tr><td>${escapeHtml(w.title)}</td><td>${escapeHtml(w.externalWorkOrderId||'Pending')}</td><td>${escapeHtml(w.externalStatus)}</td></tr>`).join('')}</tbody></table></div>`:''}</section>`:''}
    <section class="panel"><div class="panel-head"><h3>Outbound delivery queue</h3><span class="muted">${outbox.length} recent events</span></div>${outbox.length?`<div class="table-wrap"><table><thead><tr><th>Created</th><th>Event</th><th>Status</th><th>Attempts</th><th>Response / error</th>${canManage?'<th></th>':''}</tr></thead><tbody>${outbox.map(o=>`<tr><td>${escapeHtml(formatDate(o.createdAt,true))}</td><td>${escapeHtml(o.eventType)}</td><td><span class="badge ${o.status==='SENT'?'green':o.status==='FAILED'?'red':''}">${escapeHtml(o.status)}</span></td><td>${Number(o.attempts||0)} / ${Number(o.maxAttempts||5)}</td><td>${escapeHtml(o.lastError||o.responseExcerpt||String(o.responseCode||'—'))}</td>${canManage?`<td>${o.status==='FAILED'?`<button class="ghost" data-retry-integration="${escapeHtml(o.id)}">Retry</button>`:''}</td>`:''}</tr>`).join('')}</tbody></table></div>`:'<div class="empty">No outbound events queued.</div>'}</section>
    ${itaConnections.length?`<section class="panel"><div class="panel-head"><div><h3>OSHA ITA</h3><p class="muted">CSV preparation remains available. Form 300A transmission is explicit, audited, limited to the previous calendar year, and final submission requires typed confirmation.</p></div></div>
      <form id="ita-link-form" class="form-grid"><label>ITA connection<select name="connectionId">${itaConnections.map(c=>`<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}</select></label><label>Facility<select name="facilityId">${facilities.map(f=>`<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)}</option>`).join('')}</select></label><label>Environment<select name="environment"><option value="PREVIEW">Preview</option><option value="PRODUCTION">Production</option></select></label><label>OSHA establishment ID<input name="externalEstablishmentId" spellcheck="false" inputmode="numeric" required></label><div class="full"><button class="secondary" type="submit">Save establishment mapping</button></div></form>
      ${itaLinks.length?`<div class="table-wrap"><table><thead><tr><th>Facility</th><th>Environment</th><th>Establishment ID</th><th>Connection</th></tr></thead><tbody>${itaLinks.map(x=>`<tr><td>${escapeHtml(x.facilityName)}</td><td>${escapeHtml(x.environment)}</td><td>${escapeHtml(x.externalEstablishmentId)}</td><td>${escapeHtml(x.connectionName)}</td></tr>`).join('')}</tbody></table></div>`:''}
      <form id="ita-submit-form" class="form-grid"><label>ITA connection<select name="connectionId">${itaConnections.map(c=>`<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}</select></label><label>Facility<select name="facilityId">${facilities.map(f=>`<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)}</option>`).join('')}</select></label><label>Calendar year<input name="year" type="number" value="${filingYear}" readonly></label><label>Environment<select name="environment"><option value="PREVIEW">Preview</option><option value="PRODUCTION">Production</option></select></label><label><input type="checkbox" name="finalize"> Finalize submission after creating Form 300A</label><label>Submission confirmation<input name="confirmation" spellcheck="false" placeholder="SUBMIT TO OSHA"></label><label class="full">Change reason (when applicable)<input name="changeReason" maxlength="100"></label><div class="full"><button class="primary" type="submit">Transmit to selected ITA environment</button></div></form>
      ${itaSubmissions.length?`<div class="table-wrap"><table><thead><tr><th>Created</th><th>Facility</th><th>Year</th><th>Environment</th><th>Stage</th><th>External IDs / error</th></tr></thead><tbody>${itaSubmissions.map(x=>`<tr><td>${escapeHtml(formatDate(x.createdAt,true))}</td><td>${escapeHtml(x.facilityName)}</td><td>${x.calendarYear}</td><td>${escapeHtml(x.environment)}</td><td>${escapeHtml(x.stage)}</td><td>${escapeHtml(x.lastError||[x.externalForm300AId,x.externalSubmissionId].filter(Boolean).join(' / ')||'—')}</td></tr>`).join('')}</tbody></table></div>`:''}
    </section>`:''}
    <section class="panel"><div class="panel-head"><h3>OSHA ITA preparation export</h3></div><form id="ita-export-form" class="form-grid"><label>Facility<select name="facilityId" required>${facilities.map(f=>`<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)}</option>`).join('')}</select></label><label>Year<input name="year" type="number" min="1900" max="2200" value="${filingYear}"></label><div><button class="secondary" type="submit">Download preparation CSV</button></div></form></section>
  `);
  document.querySelector('#integration-connection-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{let config={};if(String(fd.get('config')||'').trim())config=JSON.parse(fd.get('config'));await api('/api/integrations/connections',{method:'POST',body:JSON.stringify({type:fd.get('type'),name:fd.get('name'),provider:fd.get('provider'),secretBindingName:fd.get('secretBindingName'),config,status:'ACTIVE'})});await loadPage('integrations');setFlash('success','Integration connection added.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelectorAll('[data-secret-status]').forEach(button=>button.addEventListener('click',async()=>{try{const r=await api(`/api/integrations/connections/${encodeURIComponent(button.dataset.secretStatus)}/secret-status`);setFlash(r.available?'success':'error',r.available?'Credentials are available to this connection.':(r.bindingConfigured?'The credential binding is configured but unavailable in this deployment.':'No credential binding is configured.'));}catch(err){setFlash('error',err.message);}}));
  document.querySelectorAll('[data-test-integration]').forEach(button=>button.addEventListener('click',async()=>{button.disabled=true;try{await api(`/api/integrations/connections/${encodeURIComponent(button.dataset.testIntegration)}/test`,{method:'POST',body:'{}'});await loadPage('integrations');setFlash('success','Connection test delivered successfully.');}catch(err){setFlash('error',err.message);button.disabled=false;}}));
  document.querySelector('#sso-config-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/integrations/sso',{method:'PUT',body:JSON.stringify({provider:fd.get('provider'),issuerUrl:fd.get('issuerUrl'),clientId:fd.get('clientId'),secretBindingName:fd.get('secretBindingName'),emailDomain:fd.get('emailDomain'),scopes:fd.get('scopes'),enabled:fd.get('enabled')==='on'})});await loadPage('integrations');setFlash('success','SSO configuration saved.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#cmms-work-order-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/integrations/cmms/work-orders',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await loadPage('integrations');setFlash('success','CMMS work order queued for delivery.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#cmms-status-sync')?.addEventListener('click',async e=>{e.currentTarget.disabled=true;try{const r=await api('/api/integrations/cmms/sync',{method:'POST',body:'{}'});await loadPage('integrations');setFlash('success',`CMMS status sync updated ${r.sync.updated} work orders; ${r.sync.failed} failed.`);}catch(err){setFlash('error',err.message);e.currentTarget.disabled=false;}});
  document.querySelectorAll('[data-retry-integration]').forEach(button=>button.addEventListener('click',async()=>{try{await api(`/api/integrations/outbox/${encodeURIComponent(button.dataset.retryIntegration)}/retry`,{method:'POST',body:'{}'});await loadPage('integrations');setFlash('success','Integration event requeued.');}catch(err){setFlash('error',err.message);}}));
  document.querySelector('#ita-link-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/integrations/osha-ita/establishments',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await loadPage('integrations');setFlash('success','OSHA ITA establishment mapping saved.');}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#ita-submit-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),payload=Object.fromEntries(fd);payload.year=Number(payload.year);payload.finalize=fd.get('finalize')==='on';const btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const r=await api('/api/integrations/osha-ita/submit',{method:'POST',body:JSON.stringify(payload)});await loadPage('integrations');setFlash('success',`OSHA ITA ${r.submission.environment} transmission recorded at stage ${r.submission.stage}.`);}catch(err){setFlash('error',err.message);btn.disabled=false;}});
  document.querySelector('#ita-export-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{const year=fd.get('year');await downloadApiFile(`/api/integrations/osha-ita/export.csv?facilityId=${encodeURIComponent(fd.get('facilityId'))}&year=${encodeURIComponent(year)}`,`osha-ita-preparation-${year}.csv`);setFlash('success','OSHA ITA preparation CSV exported.');}catch(err){setFlash('error',err.message);}finally{btn.disabled=false;}});
}

function renderOrganization() {
  const org = state.data.organization;
  shell(`
    <div class="simple-page-head"><div><span class="workflow-eyebrow">Settings</span><h2>Organization name</h2><p>Change the customer-facing workspace name. Internal identifiers and routing keys are managed automatically by Divine SafetyOps.</p></div></div>
    <section class="panel settings-card" style="max-width:720px">
      <form id="org-form">
        <div class="field"><label for="org-name">Organization name</label><input id="org-name" name="name" value="${escapeHtml(org?.name || '')}" required /></div>
        <button class="primary" type="submit">Save name</button>
      </form>
    </section>`);
  document.querySelector('#org-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api('/api/organization', { method: 'PATCH', body: JSON.stringify(data) });
      state.me = await api('/api/auth/me');
      establishActiveOrg();
      state.data.organization = (await api('/api/organization')).organization;
      setFlash('success', 'Organization updated.');
    } catch (err) { setFlash('error', err.message); }
  });
}

function humanAction(action) {
  return {
    'organization.created': 'Organization created',
    'organization.updated': 'Organization updated',
    'facility.created': 'Facility created',
    'facility.updated': 'Facility updated',
    'invitation.created': 'Invitation created',
    'invitation.accepted': 'Invitation accepted',
    'invitation.updated': 'Invitation changed',
    'invitation.link_renewed': 'New invitation link made',
    'invitation.removed': 'Invited person removed',
    'membership.updated': 'Member access updated',
    'membership.removed': 'Person removed',
    'membership.restored': 'Person restored',
    'membership.viewed_as': 'Viewed the app as someone else',
    'training.person_merged': 'Two records of one employee joined',
    'people.sync_match_decided': 'HR entry matched by hand',
    'people.sync_entry_ignored': 'HR entry left out or brought back',
    'people.imported': 'Employees imported from a file',
    'people.import_rolled_back': 'Import or sync rolled back',
    'people.role_rules_saved': 'Role rules changed',
    'people.roles_by_rule': 'Roles set by the role rules',
    'training.list_imported': 'List imported from a file',
    'people.sync_unmatched': 'Employee separated from an HR entry',
    'person.email_changed': 'Sign-in email changed',
    'training.person_confirmed': 'New employee confirmed',
    'auth.login': 'User signed in',
    'auth.password_changed': 'Password changed',
    'auth.mfa_enabled': 'MFA enabled',
    'auth.mfa_disabled': 'MFA disabled',
    'security.policy_updated': 'Security policy updated',
    'security.legal_hold_created': 'Legal hold created',
    'security.legal_hold_released': 'Legal hold released',
    'pilot.created': 'Implementation plan created',
    'pilot.updated': 'Implementation plan updated',
    'pilot.activated': 'Implementation activated',
    'pilot.completed': 'Implementation completed',
    'pilot.snapshot_created': 'Implementation snapshot captured',
    'pilot.osha_map_initialized': 'Implementation OSHA program map initialized',
    'pilot.osha_map_reviewed': 'Implementation OSHA program map reviewed',
    'pilot.sample_setup_applied': 'Implementation sample setup applied',
    'pilot.report_exported': 'Implementation report exported',
    'pilot.operations_initialized': 'Go-live operations initialized',
    'pilot.launch_updated': 'Go-live profile updated',
    'pilot.launch_check_updated': 'Go-live check updated',
    'pilot.feedback_link_created': 'Implementation feedback link created',
    'pilot.feedback_link_enabled': 'Implementation feedback link enabled',
    'pilot.feedback_link_revoked': 'Implementation feedback link revoked',
    'pilot.feedback_submitted': 'Implementation feedback submitted',
    'pilot.feedback_triaged': 'Implementation feedback triaged',
    'pilot.triage_created': 'Implementation triage item created',
    'pilot.triage_updated': 'Implementation triage item updated',
    'pilot.success_review_created': 'Implementation success review recorded',
    'task.created': 'Task created',
    'task.updated': 'Task updated',
    'task.comment_added': 'Task comment added',
    'report.submitted': 'Safety report submitted',
    'report.submitted_anonymous': 'Anonymous safety report submitted',
    'report.triaged': 'Safety report triaged',
    'report.attachment_added': 'Safety report evidence added',
    'training.course_created': 'Training course created',
    'training.course_updated': 'Training course updated',
    'training.requirement_created': 'Training requirement created',
    'training.requirement_updated': 'Training requirement updated',
    'training.profile_updated': 'Employee training profile updated',
    'training.assignments_generated': 'Training assignments generated',
    'training.assignment_created': 'Training assignment created',
    'training.assignment_updated': 'Training assignment updated',
    'training.certification_created': 'Employee certification created',
    'training.certification_updated': 'Employee certification updated',
    'training.course_material_added': 'Training material added',
    'training.material_revised': 'Training material revised',
    'training.material_updated': 'Training material updated',
    'training.material_removed': 'Training material removed',
    'training.content_reordered': 'Training order changed',
    'training.audience_updated': 'Who must take a training changed',
    'training.link_created': 'Training sign-in code created',
    'training.link_disabled': 'Training sign-in code turned off',
    'training.person_added': 'Employee without a login added',
    'training.person_removed': 'Employee without a login removed',
    'training.list_item_added': 'Training list entry added',
    'training.list_item_updated': 'Training list entry updated',
    'training.list_item_removed': 'Training list entry removed',
    'training.quiz_draft_saved': 'Training quiz draft saved',
    'training.quiz_published': 'Training quiz published',
    'training.quiz_retired': 'Training quiz retired',
    'training.quiz_passed': 'Training quiz passed',
    'training.quiz_failed': 'Training quiz not passed',
    'training.quiz_attempt_granted': 'Extra quiz attempt allowed',
    'training.certificate_issued': 'Training certificate issued',
    'training.certificate_revoked': 'Training certificate revoked',
    'jsa.template_created': 'JSA/JHA template created',
    'jsa.template_updated': 'JSA/JHA template updated',
    'jsa.run_created': 'JSA/JHA work record created',
    'jsa.run_updated': 'JSA/JHA work record updated',
    'permit.requested': 'Work permit requested',
    'permit.updated': 'Work permit updated',
    'inspection.template_created': 'Inspection template created',
    'inspection.schedule_created': 'Inspection schedule created',
    'inspection.runs_generated': 'Inspection runs generated',
    'inspection.run_updated': 'Inspection run updated',
    'incident.created': 'Incident created',
    'incident.updated': 'Incident updated',
    'incident.osha_annual_updated': 'OSHA annual establishment data updated',
    'emergency.plan_created': 'Emergency Action Plan created',
    'emergency.plan_updated': 'Emergency Action Plan updated',
    'emergency.contact_created': 'Emergency contact added',
    'emergency.muster_point_created': 'Muster point added',
    'emergency.drill_schedule_created': 'Emergency drill schedule created',
    'emergency.drill_schedule_updated': 'Emergency drill schedule updated',
    'emergency.drill_created': 'Emergency drill scheduled',
    'emergency.drills_generated': 'Emergency drills generated',
    'emergency.drill_updated': 'Emergency drill updated'
  }[action] || action;
}

function renderAudit() {
  const events = state.data.audit || [];
  shell(`
    <div class="page-head"><div><h2>Audit trail</h2><p>Application-level history for security and administrative actions. Entries are append-only through the application.</p></div></div>
    <section class="panel">
      ${events.length ? `<div class="table-wrap"><table><thead><tr><th>Time</th><th>Action</th><th>User</th><th>Entity</th></tr></thead><tbody>
        ${events.map((e) => `<tr><td>${escapeHtml(formatDate(e.createdAt, true))}</td><td><strong>${escapeHtml(humanAction(e.action))}</strong></td><td>${escapeHtml(e.userName)}${e.userEmail ? `<div class="muted">${escapeHtml(e.userEmail)}</div>` : ''}</td><td>${escapeHtml(e.entityType)}${e.entityId ? `<div class="muted">${escapeHtml(e.entityId.slice(0, 8))}…</div>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">No audit events.</div>'}
    </section>`);
}

function renderSecurity(){
  const d=state.data.security||{policy:{},events:[],retentionPolicies:[],legalHolds:[],backupVerifications:[]},p=d.policy||{};
  const ops=state.data.operations||{readiness:{status:'WARN',checks:[]},validations:[],incidents:[],recoveryExercises:[]};
  const canManage=can('security.manage'), canReview=can('security.review');
  const severityClass=(x)=>x==='CRITICAL'?'red':x==='WARNING'?'amber':x==='NOTICE'?'green':'';
  shell(`
    <div class="page-head"><div><h2>Security & data</h2><p>Organization security policy, security-event review, record-retention metadata, legal holds, and backup/restore verification manifests.</p></div></div>
    <div class="alert info">Backup verification compares application data before and after an externally managed backup or restore. It does not perform provider backups by itself. Retention policies are governance settings; automatic record deletion is not enabled in this deployment.</div>
    <div class="cards task-stats report-stats">
      <div class="stat-card"><div class="label">Privileged MFA</div><div class="value">${p.requireMfaForPrivileged?'ON':'OFF'}</div><div class="sub">Step-up required for sensitive admin changes when enabled</div></div>
      <div class="stat-card"><div class="label">Session idle</div><div class="value">${escapeHtml(p.sessionIdleMinutes||720)}m</div><div class="sub">Organization inactivity limit</div></div>
      <div class="stat-card"><div class="label">Active legal holds</div><div class="value">${(d.legalHolds||[]).filter(h=>h.status==='ACTIVE').length}</div><div class="sub">Preservation directives</div></div>
      <div class="stat-card"><div class="label">Unreviewed security events</div><div class="value">${(d.events||[]).filter(e=>!e.reviewedAt).length}</div><div class="sub">Recent events awaiting review</div></div>
    </div>
    <section class="panel"><div class="panel-head"><h3>Operational readiness</h3><span class="badge ${ops.readiness?.status==='PASS'?'green':ops.readiness?.status==='FAIL'?'red':'amber'}">${escapeHtml(ops.readiness?.status||'UNKNOWN')}</span></div>
      <p class="muted">Runtime checks verify application mode, data and evidence storage, HTTPS, critical security secrets, notification configuration, and operational alerting. Deployment, restore, browser/device, and penetration-test evidence must be recorded separately after those checks are actually performed.</p>
      ${(ops.readiness?.checks||[]).length?`<div class="table-wrap"><table><thead><tr><th>Check</th><th>Status</th><th>Detail</th></tr></thead><tbody>${ops.readiness.checks.map(c=>`<tr><td><strong>${escapeHtml(c.label)}</strong></td><td><span class="badge ${c.status==='PASS'?'green':c.status==='FAIL'?'red':'amber'}">${escapeHtml(c.status)}</span></td><td>${escapeHtml(c.detail||'')}</td></tr>`).join('')}</tbody></table></div>`:''}
      ${canManage?`<div class="button-row" style="margin-top:14px"><button class="secondary" id="run-production-readiness">Record runtime readiness check</button></div>`:''}
      ${(ops.validations||[]).length?`<h4 style="margin-top:18px">Validation evidence</h4><div class="table-wrap"><table><thead><tr><th>Time</th><th>Type</th><th>Status</th><th>Summary</th><th>By</th></tr></thead><tbody>${ops.validations.slice(0,30).map(v=>`<tr><td>${escapeHtml(formatDate(v.performedAt,true))}</td><td>${escapeHtml(v.type)}</td><td><span class="badge ${v.status==='PASS'?'green':v.status==='FAIL'?'red':'amber'}">${escapeHtml(v.status)}</span></td><td>${escapeHtml(v.summary||'')}</td><td>${escapeHtml(v.performedByName||'System')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No operational validation evidence recorded yet.</div>'}
      ${canManage?`<form id="production-validation-form" class="form-grid" style="margin-top:18px"><label>Validation type<select name="type"><option value="TENANT_ISOLATION">Organization data isolation</option><option value="DEPENDENCY_SCAN">Dependency scan</option><option value="LOAD_TEST">Load test</option><option value="ACCESSIBILITY">Accessibility review</option><option value="BROWSER_DEVICE">Browser / device test</option><option value="BACKUP_DRILL">Backup drill</option><option value="RESTORE_DRILL">Restore drill</option><option value="PEN_TEST">Penetration test</option><option value="INCIDENT_EXERCISE">Incident-response exercise</option></select></label><label>Status<select name="status"><option value="PASS">Pass</option><option value="WARN">Needs attention</option><option value="FAIL">Failed</option><option value="PENDING">Pending</option><option value="EXTERNAL_REQUIRED">External evidence required</option></select></label><label class="full">Evidence summary<textarea name="summary" rows="2" placeholder="Record only evidence that was actually produced."></textarea></label><div class="full"><button class="secondary" type="submit">Record validation evidence</button></div></form>`:''}
    </section>
    <section class="panel"><div class="panel-head"><h3>Operational incidents & recovery exercises</h3></div>
      ${(ops.incidents||[]).length?`<div class="table-wrap"><table><thead><tr><th>Detected</th><th>Severity</th><th>Status</th><th>Incident</th></tr></thead><tbody>${ops.incidents.slice(0,20).map(i=>`<tr><td>${escapeHtml(formatDate(i.detectedAt,true))}</td><td>${escapeHtml(i.severity)}</td><td><span class="badge ${i.status==='RESOLVED'||i.status==='POSTMORTEM_COMPLETE'?'green':'amber'}">${escapeHtml(i.status)}</span></td><td><strong>${escapeHtml(i.title)}</strong><div class="muted">${escapeHtml(i.impactSummary||'')}</div></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No operational incidents recorded.</div>'}
      ${(ops.recoveryExercises||[]).length?`<h4 style="margin-top:18px">Recovery exercises</h4><div class="table-wrap"><table><thead><tr><th>Created</th><th>Type</th><th>Status</th><th>RTO</th><th>RPO</th></tr></thead><tbody>${ops.recoveryExercises.slice(0,20).map(r=>`<tr><td>${escapeHtml(formatDate(r.createdAt,true))}</td><td>${escapeHtml(r.exerciseType)}</td><td><span class="badge ${r.status==='PASS'?'green':r.status==='FAIL'?'red':'amber'}">${escapeHtml(r.status)}</span></td><td>${r.rtoMinutes==null?'—':`${r.rtoMinutes}m`}</td><td>${r.rpoMinutes==null?'—':`${r.rpoMinutes}m`}</td></tr>`).join('')}</tbody></table></div>`:''}
      ${canManage?`<div class="two-col" style="margin-top:18px"><form id="operational-incident-form" class="panel inset"><h4>Open operational incident</h4><label>Title<input name="title" required></label><label>Severity<select name="severity"><option value="SEV3">SEV3 · Moderate</option><option value="SEV4">SEV4 · Low</option><option value="SEV2">SEV2 · High</option><option value="SEV1">SEV1 · Critical</option></select></label><label>Impact summary<textarea name="impactSummary" rows="2"></textarea></label><button class="secondary" type="submit">Record incident</button></form><form id="recovery-exercise-form" class="panel inset"><h4>Record recovery exercise</h4><label>Type<select name="exerciseType"><option value="TABLETOP">Tabletop exercise</option><option value="D1_EXPORT">Database export</option><option value="D1_TIME_TRAVEL">Point-in-time database recovery</option><option value="R2_RECOVERY">Evidence-storage recovery</option><option value="FULL_RESTORE">Full restore</option></select></label><label>Status<select name="status"><option>PLANNED</option><option>PASS</option><option>WARN</option><option>FAIL</option></select></label><label>RTO minutes<input name="rtoMinutes" type="number" min="0"></label><label>RPO minutes<input name="rpoMinutes" type="number" min="0"></label><label>Notes<textarea name="notes" rows="2"></textarea></label><button class="secondary" type="submit">Record exercise</button></form></div>`:''}
    </section>
    ${canManage?`<section class="panel"><div class="panel-head"><h3>Organization security policy</h3></div><form id="security-policy-form" class="form-grid">
      <label><input type="checkbox" name="requireMfaForPrivileged" ${p.requireMfaForPrivileged?'checked':''}> Require MFA + recent step-up for privileged organization/member/integration/security changes</label>
      <label>Idle timeout minutes<input name="sessionIdleMinutes" type="number" min="15" max="10080" value="${escapeHtml(p.sessionIdleMinutes||720)}"></label>
      <label>Step-up validity minutes<input name="stepUpMinutes" type="number" min="5" max="120" value="${escapeHtml(p.stepUpMinutes||15)}"></label>
      <label>Maximum active sessions/user<input name="maxActiveSessions" type="number" min="1" max="25" value="${escapeHtml(p.maxActiveSessions||10)}"></label>
      <label class="full">Current password<input name="currentPassword" type="password" autocomplete="current-password" required><small>Changing the security policy requires your password. Enabling privileged MFA also requires MFA already enabled and a recent MFA step-up.</small></label>
      <div class="full"><button class="primary" type="submit">Save security policy</button></div>
    </form></section>`:''}
    <section class="panel"><div class="panel-head"><h3>Retention policies</h3><span class="muted">Governance metadata; no automatic deletion</span></div>
      ${(d.retentionPolicies||[]).length?`<div class="table-wrap"><table><thead><tr><th>Record type</th><th>Days</th><th>Disposition</th><th>Enabled</th><th>Notes</th></tr></thead><tbody>${d.retentionPolicies.map(r=>`<tr><td><strong>${escapeHtml(r.recordType)}</strong></td><td>${r.retentionDays}</td><td>${escapeHtml(r.disposition)}</td><td>${r.enabled?'Yes':'No'}</td><td>${escapeHtml(r.notes||'')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No organization retention policies configured.</div>'}
      ${canManage?`<form id="retention-form" class="form-grid" style="margin-top:18px"><label>Record type<select name="recordType"><option value="AUDIT">Audit records</option><option value="INCIDENTS">Incident records</option><option value="TRAINING">Training records</option><option value="DOCUMENTS">Controlled documents</option><option value="ENVIRONMENTAL">Environmental records</option><option value="GENERAL_EHS">General EHS records</option><option value="MEDICAL_EXPOSURE">Medical / exposure records</option></select></label><label>Retention days<input name="retentionDays" type="number" min="1" max="36500" value="1825" required></label><label>Disposition<select name="disposition"><option value="REVIEW_ONLY">Review only</option><option value="ARCHIVE">Archive</option><option value="EXPORT_THEN_DELETE">Export, then delete</option></select></label><label><input type="checkbox" name="enabled" checked> Enabled</label><label class="full">Notes<input name="notes" placeholder="Policy source / review notes"></label><div class="full"><button class="secondary" type="submit">Save retention policy</button></div></form>`:''}
    </section>
    <section class="panel"><div class="panel-head"><h3>Legal holds</h3><span class="muted">Active holds must be considered before any future disposition workflow</span></div>
      ${(d.legalHolds||[]).length?`<div class="table-wrap"><table><thead><tr><th>Name</th><th>Scope</th><th>Status</th><th>Reason</th><th>Created</th><th></th></tr></thead><tbody>${d.legalHolds.map(h=>`<tr><td><strong>${escapeHtml(h.name)}</strong></td><td>${escapeHtml(h.scopeType)}${h.scopeId?` · ${escapeHtml(h.scopeId)}`:''}</td><td><span class="badge ${h.status==='ACTIVE'?'amber':'green'}">${escapeHtml(h.status)}</span></td><td>${escapeHtml(h.reason)}</td><td>${escapeHtml(formatDate(h.createdAt,true))}</td><td>${canManage&&h.status==='ACTIVE'?`<button class="ghost" data-release-hold="${escapeHtml(h.id)}">Release</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No legal holds.</div>'}
      ${canManage?`<form id="legal-hold-form" class="form-grid" style="margin-top:18px"><label>Name<input name="name" required></label><label>Scope<select name="scopeType"><option value="ORGANIZATION">Organization</option><option value="FACILITY">Facility</option><option value="INCIDENT">Incident</option><option value="DOCUMENT">Document</option><option value="EMPLOYEE">Employee</option><option value="CUSTOM">Custom scope</option></select></label><label>Scope ID (optional)<input name="scopeId" spellcheck="false"></label><label class="full">Reason<textarea name="reason" rows="3" required></textarea></label><div class="full"><button class="secondary" type="submit">Create legal hold</button></div></form>`:''}
    </section>
    <section class="panel"><div class="panel-head"><h3>Backup / restore verification</h3></div><p class="muted">Create a checksum manifest of organization record counts immediately before a provider backup/export. After an external restore drill, run a restore check against that manifest.</p>
      ${canManage?`<div class="button-row"><button class="secondary" id="backup-manifest">Create verification manifest</button>${(d.backupVerifications||[]).some(x=>x.verificationType==='MANIFEST')?`<select id="restore-manifest-id">${d.backupVerifications.filter(x=>x.verificationType==='MANIFEST').map(x=>`<option value="${escapeHtml(x.id)}">${escapeHtml(formatDate(x.createdAt,true))} · ${escapeHtml(x.checksum.slice(0,12))}…</option>`).join('')}</select><button class="secondary" id="restore-check">Run restore check</button>`:''}</div>`:''}
      ${(d.backupVerifications||[]).length?`<div class="table-wrap"><table><thead><tr><th>Time</th><th>Type</th><th>Status</th><th>Checksum</th><th>By</th></tr></thead><tbody>${d.backupVerifications.map(b=>`<tr><td>${escapeHtml(formatDate(b.createdAt,true))}</td><td>${escapeHtml(b.verificationType)}</td><td><span class="badge ${b.status==='VERIFIED'?'green':b.status==='DRIFT'?'amber':'red'}">${escapeHtml(b.status)}</span></td><td><code>${escapeHtml(b.checksum.slice(0,16))}…</code></td><td>${escapeHtml(b.createdByName||'')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No verification manifests yet.</div>'}
    </section>
    <section class="panel"><div class="panel-head"><h3>Security events</h3><span class="muted">${(d.events||[]).length} recent events</span></div>${(d.events||[]).length?`<div class="table-wrap"><table><thead><tr><th>Time</th><th>Severity</th><th>Event</th><th>User</th><th>Review</th></tr></thead><tbody>${d.events.map(e=>`<tr><td>${escapeHtml(formatDate(e.createdAt,true))}</td><td><span class="badge ${severityClass(e.severity)}">${escapeHtml(e.severity)}</span></td><td><strong>${escapeHtml(e.eventType)}</strong></td><td>${escapeHtml(e.userName||'System')}${e.userEmail?`<div class="muted">${escapeHtml(e.userEmail)}</div>`:''}</td><td>${e.reviewedAt?`Reviewed ${escapeHtml(formatDate(e.reviewedAt,true))}`:(canReview?`<button class="ghost" data-review-security-event="${escapeHtml(e.id)}">Mark reviewed</button>`:'Unreviewed')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No security events for this organization.</div>'}</section>
  `);
  document.querySelector('#run-production-readiness')?.addEventListener('click',async()=>{try{const r=await api('/api/security/operations/validate',{method:'POST',body:'{}'});await loadPage('security');setFlash(r.validation.status==='PASS'?'success':r.validation.status==='FAIL'?'error':'info',`Operational readiness recorded as ${r.validation.status}.`);}catch(err){setFlash('error',err.message);}});
  document.querySelector('#production-validation-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{await api('/api/security/operations/validations',{method:'POST',body:JSON.stringify({type:fd.get('type'),status:fd.get('status'),summary:fd.get('summary'),evidence:{recordedFrom:'Security workspace'}})});await loadPage('security');setFlash('success','Validation evidence recorded.');}catch(err){setFlash('error',err.message);}});
  document.querySelector('#operational-incident-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{await api('/api/security/operations/incidents',{method:'POST',body:JSON.stringify({title:fd.get('title'),severity:fd.get('severity'),impactSummary:fd.get('impactSummary')})});await loadPage('security');setFlash('success','Operational incident recorded.');}catch(err){setFlash('error',err.message);}});
  document.querySelector('#recovery-exercise-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{await api('/api/security/operations/recovery-exercises',{method:'POST',body:JSON.stringify({exerciseType:fd.get('exerciseType'),status:fd.get('status'),rtoMinutes:fd.get('rtoMinutes')?Number(fd.get('rtoMinutes')):null,rpoMinutes:fd.get('rpoMinutes')?Number(fd.get('rpoMinutes')):null,notes:fd.get('notes'),evidence:{recordedFrom:'Security workspace'}})});await loadPage('security');setFlash('success','Recovery exercise recorded.');}catch(err){setFlash('error',err.message);}});
  document.querySelector('#security-policy-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;try{await api('/api/security/policy',{method:'PUT',body:JSON.stringify({requireMfaForPrivileged:fd.get('requireMfaForPrivileged')==='on',sessionIdleMinutes:Number(fd.get('sessionIdleMinutes')),stepUpMinutes:Number(fd.get('stepUpMinutes')),maxActiveSessions:Number(fd.get('maxActiveSessions')),currentPassword:fd.get('currentPassword')})});await loadPage('security');setFlash('success','Security policy updated.');}catch(err){setFlash('error',err.code==='STEP_UP_REQUIRED'?`${err.message} Open My account and use MFA step-up, then retry.`:err.message);btn.disabled=false;}});
  document.querySelector('#retention-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{await api('/api/security/retention',{method:'PUT',body:JSON.stringify({recordType:fd.get('recordType'),retentionDays:Number(fd.get('retentionDays')),disposition:fd.get('disposition'),enabled:fd.get('enabled')==='on',notes:fd.get('notes')})});await loadPage('security');setFlash('success','Retention policy saved.');}catch(err){setFlash('error',err.message);}});
  document.querySelector('#legal-hold-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{await api('/api/security/legal-holds',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});await loadPage('security');setFlash('success','Legal hold created.');}catch(err){setFlash('error',err.message);}});
  document.querySelectorAll('[data-release-hold]').forEach(b=>b.addEventListener('click',async()=>{try{await api(`/api/security/legal-holds/${encodeURIComponent(b.dataset.releaseHold)}/release`,{method:'PATCH',body:'{}'});await loadPage('security');setFlash('success','Legal hold released.');}catch(err){setFlash('error',err.message);}}));
  document.querySelector('#backup-manifest')?.addEventListener('click',async()=>{try{await api('/api/security/backup-manifest',{method:'POST',body:JSON.stringify({notes:'Created from Security & data workspace'})});await loadPage('security');setFlash('success','Backup verification manifest created.');}catch(err){setFlash('error',err.message);}});
  document.querySelector('#restore-check')?.addEventListener('click',async()=>{try{const manifestId=document.querySelector('#restore-manifest-id')?.value;const r=await api('/api/security/restore-check',{method:'POST',body:JSON.stringify({manifestId,notes:'Restore-readiness comparison from Security workspace'})});await loadPage('security');setFlash(r.restoreCheck.status==='VERIFIED'?'success':'error',r.restoreCheck.status==='VERIFIED'?'Restore check matched the selected manifest.':'Restore check detected data-manifest drift. Review before treating the restore as verified.');}catch(err){setFlash('error',err.message);}});
  document.querySelectorAll('[data-review-security-event]').forEach(b=>b.addEventListener('click',async()=>{try{await api(`/api/security/events/${encodeURIComponent(b.dataset.reviewSecurityEvent)}/review`,{method:'PATCH',body:'{}'});await loadPage('security');}catch(err){setFlash('error',err.message);}}));
}

function renderAccount() {
  const sec=state.data.mySecurity||{mfa:{enabled:false,recoveryCodesRemaining:0},sessions:[]};
  const pending=state.data.pendingMfaSetup||null, recovery=state.data.newRecoveryCodes||null;
  shell(`
    <div class="page-head"><div><h2>My account</h2><p>Manage password, multi-factor authentication, recent step-up verification, and signed-in devices.</p></div></div>
    <div class="two-col">
      <section class="panel">
        <h3>Profile</h3>
        <div class="field"><label>Name</label><input value="${escapeHtml(state.me.user.name)}" disabled /></div>
        <div class="field"><label>Email</label><input value="${escapeHtml(state.me.user.email)}" disabled /></div>
        <div class="field"><label>Current role</label><input value="${escapeHtml(roleLabel(activeMembership().role))}" disabled /></div>
        <hr style="border:0;border-top:1px solid #e5e9f0;margin:22px 0" />
        <h3>Change password</h3>
        <form id="password-form">
          <div class="field"><label>Current password</label><input type="password" name="currentPassword" autocomplete="current-password" required /></div>
          <div class="field"><label>New password</label><input type="password" name="newPassword" autocomplete="new-password" required /><small>At least 12 characters with uppercase, lowercase, and a number.</small></div>
          <button class="primary" type="submit">Change password</button>
        </form>
      </section>
      <section class="panel">
        <div class="panel-head"><h3>Multi-factor authentication</h3><span class="badge ${sec.mfa.enabled?'green':'amber'}">${sec.mfa.enabled?'Enabled':'Not enabled'}</span></div>
        ${sec.mfa.enabled?`<p>Authenticator MFA is active. ${sec.mfa.recoveryCodesRemaining} unused recovery codes remain.</p>
          ${recovery?`<div class="alert success"><strong>Save these recovery codes now.</strong><p>Each code works once. They will not be shown again after you leave this page.</p><code style="display:block;white-space:pre-wrap">${escapeHtml(recovery.join('\n'))}</code><button type="button" class="secondary" id="dismiss-recovery">I saved them</button></div>`:''}
          <form id="step-up-form"><div class="field"><label>Authenticator or recovery code</label><input name="code" spellcheck="false" autocomplete="one-time-code" required /><small>Use this when the platform asks for recent MFA verification before a privileged change.</small></div><button class="secondary" type="submit">Verify MFA now</button></form>
          <hr style="border:0;border-top:1px solid #e5e9f0;margin:22px 0" />
          <form id="mfa-disable-form"><h4>Disable MFA</h4><div class="field"><label>Current password</label><input type="password" name="currentPassword" required /></div><div class="field"><label>Authenticator or recovery code</label><input name="code" spellcheck="false" required /></div><button class="ghost" type="submit">Disable MFA</button></form>`:
          pending?`<p>Scan the QR code with an authenticator app, then enter its current six-digit code.</p><div class="two-col"><div><div id="mfa-qr" style="min-height:180px"></div></div><div><div class="field"><label>Manual secret</label><code style="display:block;overflow-wrap:anywhere">${escapeHtml(pending.secret)}</code></div><form id="mfa-enable-form"><div class="field"><label>Six-digit code</label><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required /></div><button class="primary" type="submit">Enable MFA</button></form><button class="ghost" type="button" id="cancel-mfa-setup">Cancel setup</button></div></div>`:
          `<p>Add an authenticator app as a second factor. The MFA secret is encrypted before it is stored.</p><form id="mfa-setup-form"><div class="field"><label>Current password</label><input type="password" name="currentPassword" autocomplete="current-password" required /></div><button class="primary" type="submit">Set up MFA</button></form>`}
      </section>
    </div>
    <section class="panel"><div class="panel-head"><h3>Signed-in devices</h3><span class="muted">${sec.sessions.length} recent session${sec.sessions.length===1?'':'s'}</span></div>
      ${sec.sessions.length?`<div class="table-wrap"><table><thead><tr><th>Device</th><th>Created</th><th>Last seen</th><th>Expires</th><th>Status</th><th></th></tr></thead><tbody>${sec.sessions.map(s=>`<tr><td><strong>${escapeHtml(s.deviceLabel||'Unknown device')}</strong>${s.current?'<div class="muted">Current session</div>':''}</td><td>${escapeHtml(formatDate(s.createdAt,true))}</td><td>${escapeHtml(formatDate(s.lastSeenAt,true))}</td><td>${escapeHtml(formatDate(s.expiresAt,true))}</td><td>${s.revoked?'<span class="badge red">Revoked</span>':Number(s.stepUpUntil||0)>Math.floor(Date.now()/1000)?'<span class="badge green">MFA recently verified</span>':'<span class="badge">Active</span>'}</td><td>${!s.revoked?`<button class="ghost" data-revoke-session="${escapeHtml(s.id)}">${s.current?'Revoke this session':'Revoke'}</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No active sessions.</div>'}
      <hr style="border:0;border-top:1px solid #e5e9f0;margin:22px 0" /><button class="secondary" id="logout">Sign out</button>
    </section>`);
  document.querySelector('#password-form')?.addEventListener('submit', async (event) => {
    event.preventDefault(); const data=Object.fromEntries(new FormData(event.currentTarget));
    try { await api('/api/auth/change-password',{method:'POST',body:JSON.stringify(data)}); event.currentTarget.reset(); state.data.mySecurity=await api('/api/security/me'); setFlash('success','Password changed. Other sessions were signed out.'); }
    catch(err){setFlash('error',err.message);}
  });
  document.querySelector('#mfa-setup-form')?.addEventListener('submit',async event=>{event.preventDefault();const fd=new FormData(event.currentTarget);try{state.data.pendingMfaSetup=await api('/api/security/mfa/setup',{method:'POST',body:JSON.stringify({currentPassword:fd.get('currentPassword')})});render();}catch(err){setFlash('error',err.message);}});
  document.querySelector('#mfa-enable-form')?.addEventListener('submit',async event=>{event.preventDefault();const fd=new FormData(event.currentTarget);try{const r=await api('/api/security/mfa/enable',{method:'POST',body:JSON.stringify({code:fd.get('code')})});state.data.newRecoveryCodes=r.recoveryCodes;state.data.pendingMfaSetup=null;state.data.mySecurity=await api('/api/security/me');render();}catch(err){setFlash('error',err.message);}});
  document.querySelector('#cancel-mfa-setup')?.addEventListener('click',()=>{state.data.pendingMfaSetup=null;render();});
  document.querySelector('#dismiss-recovery')?.addEventListener('click',()=>{state.data.newRecoveryCodes=null;render();});
  document.querySelector('#step-up-form')?.addEventListener('submit',async event=>{event.preventDefault();const fd=new FormData(event.currentTarget);try{await api('/api/auth/step-up',{method:'POST',body:JSON.stringify({code:fd.get('code')})});state.data.mySecurity=await api('/api/security/me');event.currentTarget.reset();setFlash('success','MFA step-up verified for privileged changes.');}catch(err){setFlash('error',err.message);}});
  document.querySelector('#mfa-disable-form')?.addEventListener('submit',async event=>{event.preventDefault();const fd=new FormData(event.currentTarget);try{await api('/api/security/mfa/disable',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});state.data.newRecoveryCodes=null;state.data.mySecurity=await api('/api/security/me');setFlash('success','MFA disabled.');}catch(err){setFlash('error',err.message);}});
  document.querySelectorAll('[data-revoke-session]').forEach(button=>button.addEventListener('click',async()=>{try{const r=await api(`/api/security/sessions/${encodeURIComponent(button.dataset.revokeSession)}/revoke`,{method:'POST',body:'{}'});if(r.currentRevoked){state.me=null;state.data={};state.activeOrgId=null;localStorage.removeItem('safety.activeOrgId');renderAuth('login','That session was revoked.');return;}state.data.mySecurity=await api('/api/security/me');render();}catch(err){setFlash('error',err.message);}}));
  document.querySelector('#logout')?.addEventListener('click', async () => { try { await api('/api/auth/logout',{method:'POST',body:JSON.stringify({})}); } catch {} await offlineClient.clearAll(); state.me=null;state.data={};state.activeOrgId=null;localStorage.removeItem('safety.activeOrgId');renderAuth('login'); });
  if(pending) window.setTimeout(()=>{const el=document.querySelector('#mfa-qr');if(el&&window.QRCode){el.innerHTML='';new window.QRCode(el,{text:pending.otpauthUri,width:180,height:180,correctLevel:window.QRCode.CorrectLevel.M});}},0);
}

function taskEventLabel(eventType) {
  return {
    'task.created': 'Task created',
    'task.updated': 'Task updated',
    'task.comment_added': 'Comment added',
    'task.created_from_report': 'Follow-up task created from safety report',
    'task.synced_from_report': 'Task synchronized with safety report',
    'task.completed_from_report': 'Task completed from safety report',
    'task.verified_from_report': 'Task verified from safety report',
    'task.created_from_training': 'Task created from training assignment',
    'task.synced_from_training': 'Task synchronized with training assignment',
    'task.created_from_certification': 'Renewal task created from certification',
    'task.synced_from_certification': 'Task synchronized with certification',
    'task.created_from_inspection': 'Inspection work item created',
    'task.synced_from_inspection': 'Task synchronized from inspection',
    'task.created_from_inspection_finding': 'Corrective action created from inspection finding',
    'task.created_from_incident': 'Incident investigation work item created',
    'task.synced_from_incident': 'Task synchronized from incident',
    'task.created_from_emergency_drill': 'Emergency drill work item created',
    'task.synced_from_emergency_drill': 'Task synchronized from emergency drill',
    'task.created_from_emergency_drill_finding': 'Corrective action created from drill finding'
  }[eventType] || eventType;
}

function modalHtml() {
  if (state.modal.type === 'environmental-starters') return environmentalStarterModalHtml();
  if (state.modal.type === 'environmental-program') return environmentalProgramModalHtml();
  if (state.modal.type === 'environmental-obligation') return environmentalObligationModalHtml();
  if (state.modal.type === 'environmental-record-create') return environmentalRecordCreateModalHtml();
  if (state.modal.type === 'environmental-instance') return environmentalInstanceModalHtml();
  if (state.modal.type === 'environmental-record-detail') return environmentalRecordDetailModalHtml();
  if (state.modal.type === 'contractor-company-create') return contractorCompanyCreateModalHtml();
  if (state.modal.type === 'contractor-company-detail') return contractorCompanyDetailModalHtml();
  if (state.modal.type === 'contractor-access-create') return contractorAccessCreateModalHtml(state.modal.workerId || '');
  if (state.modal.type === 'contractor-access-detail') return contractorAccessDetailModalHtml();
  if (state.modal.type === 'visitor-create') return visitorCreateModalHtml();
  if (state.modal.type === 'visitor-detail') return visitorDetailModalHtml();
  if (state.modal.type === 'contractor-orientation') return contractorOrientationModalHtml();
  if (state.modal.type === 'contractor-document-upload') return contractorDocumentModalHtml();
  if (state.modal.type === 'contractor-safety-event') return contractorSafetyEventModalHtml();
  if (state.modal.type === 'emergency-plan') return emergencyPlanModalHtml();
  if (state.modal.type === 'emergency-contact-create') return emergencyContactModalHtml();
  if (state.modal.type === 'muster-point-create') return musterPointModalHtml();
  if (state.modal.type === 'emergency-schedule-create') return emergencyScheduleModalHtml();
  if (state.modal.type === 'emergency-drill-create') return emergencyDrillCreateModalHtml();
  if (state.modal.type === 'emergency-drill-detail') return emergencyDrillDetailModalHtml();
  if (state.modal.type === 'jsa-template-create') return jsaTemplateCreateModalHtml();
  if (state.modal.type === 'jsa-template-detail') return jsaTemplateDetailModalHtml();
  if (state.modal.type === 'jsa-run-detail') return jsaRunDetailModalHtml();
  if (state.modal.type === 'permit-create') return permitCreateModalHtml();
  if (state.modal.type === 'permit-detail') return permitDetailModalHtml();
  if (state.modal.type === 'chemical-create') {
    return `
      <div class="modal-backdrop"><div class="modal corrective-modal">
        <div class="modal-head"><div><h3>Add chemical</h3><p class="muted">Create a facility chemical record. A controlled HazCom review task is created automatically.</p></div><button class="close-btn" data-close-modal>×</button></div>
        <form id="chemical-create-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid">
          <div class="field"><label>Facility</label><select name="facilityId" required><option value="">Select facility</option>${chemicalFacilityOptions()}</select></div>
          <div class="field"><label>Product name</label><input name="productName" maxlength="180" required placeholder="Example cleaner" /></div>
          <div class="field"><label>Manufacturer</label><input name="manufacturer" maxlength="180" /></div><div class="field"><label>Product / catalog code</label><input name="productCode" spellcheck="false" maxlength="120" /></div>
          <div class="field"><label>CAS number / mixture ID</label><input name="casNumber" spellcheck="false" maxlength="120" /></div><div class="field"><label>Physical form</label><input name="physicalForm" maxlength="120" placeholder="Liquid, aerosol, powder…" /></div>
          <div class="field"><label>Signal word</label><select name="signalWord"><option value="NONE">None / not recorded</option><option value="WARNING">Warning</option><option value="DANGER">Danger</option></select></div>
          <div class="field"><label>Linked training course</label><select name="trainingCourseId">${chemicalCourseOptions()}</select></div>
          <div class="field span-2 checkbox-stack"><label><input type="checkbox" name="trainingRequired" /> This chemical is configured to require employee training review/assignment</label></div>
          <div class="field span-2"><label>Hazard summary</label><textarea name="hazardSummary" rows="3" maxlength="10000"></textarea></div>
          <div class="field"><label>PPE guidance</label><textarea name="ppeGuidance" rows="3" maxlength="10000"></textarea></div><div class="field"><label>Storage guidance</label><textarea name="storageGuidance" rows="3" maxlength="10000"></textarea></div>
          <div class="field"><label>First-aid guidance</label><textarea name="firstAidGuidance" rows="3" maxlength="10000"></textarea></div><div class="field"><label>Spill / release guidance</label><textarea name="spillGuidance" rows="3" maxlength="10000"></textarea></div>
          <div class="field"><label>Initial storage/use location</label><input name="locationName" maxlength="240" placeholder="Flammable cabinet A / Line 2" /></div><div class="field"><label>Quantity</label><div style="display:flex;gap:8px"><input name="quantity" type="number" min="0" step="any" /><input name="quantityUnit" maxlength="40" placeholder="gal / lb / each" /></div></div>
          <div class="field span-2"><label>Location notes</label><input name="locationNotes" maxlength="2000" /></div>
        </div><div class="alert info">After creation, upload the current SDS PDF and have an authorized safety reviewer document the HazCom review. The platform does not decide legal applicability on its own.</div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button type="submit" class="primary">Create chemical</button></div></form>
      </div></div>`;
  }

  if (state.modal.type === 'chemical-detail') {
    const d=state.modal.detail,c=d.chemical,locations=d.locations||[],hazards=d.hazards||[],sds=d.sdsRevisions||[],targets=d.trainingTargets||[],links=d.trainingLinks||[]; const selectedTargetIds=targets.filter(t=>t.active).map(t=>t.userId); const today=new Date().toISOString().slice(0,10); const defaultTrainingDue=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
    const chemicalNext = c.missingSds
      ? ['Upload the current SDS', 'The chemical record should not be treated as current until the supplier SDS is attached.']
      : c.reviewStatus !== 'APPROVED'
        ? ['Complete the HazCom review', 'Review the current SDS, storage, PPE, response guidance, and whether employee training is needed.']
        : c.trainingRequired && !c.trainingCourseId
          ? ['Connect the required training', 'Choose the documented training program used for affected employees.']
          : ['Record is current', 'Use the sections below only when the SDS, storage, hazards, or affected employees change.'];
    return `
      <div class="modal-backdrop"><div class="modal corrective-modal">
        <div class="modal-head"><div><h3>${escapeHtml(c.productName)}</h3><p class="muted">${escapeHtml(c.manufacturer||'Manufacturer not recorded')} · ${escapeHtml(c.facilityName||'Facility')} · ${escapeHtml(c.publicId)}</p><div class="task-detail-badges">${chemicalSignalBadge(c.signalWord)}${chemicalReviewBadge(c.reviewStatus)}${c.missingSds?'<span class="badge red">Current SDS missing</span>':'<span class="badge green">Current SDS on file</span>'}</div></div><button class="close-btn" data-close-modal>×</button></div>
        <div class="modal-body"><div id="modal-error"></div>
          <section class="record-next-action"><span>Next action</span><strong>${escapeHtml(chemicalNext[0])}</strong><small>${escapeHtml(chemicalNext[1])}</small></section>
          <section class="task-section"><div class="two-col"><div><h4>Employee QR access</h4><p class="muted">This QR page shows approved chemical safety information and the current SDS link without requiring an employee login.</p><div id="chemical-qr" style="width:160px;min-height:160px"></div><div class="button-row"><a class="secondary" href="${escapeHtml(d.qrUrl)}" target="_blank" rel="noopener">Open QR page</a><button type="button" class="secondary" id="copy-chemical-qr">Copy QR URL</button></div></div><div><h4>Current SDS</h4>${c.currentSdsRevisionId?`<p><strong>${escapeHtml(c.currentSdsRevisionLabel||'Current revision')}</strong>${c.currentSdsRevisionDate?` · ${escapeHtml(formatDate(c.currentSdsRevisionDate))}`:''}</p><a class="primary" href="/api/chemical-sds/${encodeURIComponent(c.currentSdsRevisionId)}" target="_blank" rel="noopener">Open current SDS</a>`:'<div class="alert error">No current SDS is stored for this chemical.</div>'}${c.reviewTaskId?`<p class="muted">Controlled review task: ${escapeHtml(c.reviewTaskId)}</p>`:''}</div></div></section>
          ${can('chemicals.manage')?`<section class="task-section"><h4>Chemical record</h4><form id="chemical-edit-form"><div class="form-grid"><div class="field"><label>Facility</label><select name="facilityId" required>${chemicalFacilityOptions(c.facilityId)}</select></div><div class="field"><label>Status</label><select name="status"><option value="ACTIVE" ${c.status==='ACTIVE'?'selected':''}>Active</option><option value="ARCHIVED" ${c.status==='ARCHIVED'?'selected':''}>Archived</option></select></div><div class="field"><label>Product name</label><input name="productName" value="${escapeHtml(c.productName)}" required /></div><div class="field"><label>Manufacturer</label><input name="manufacturer" value="${escapeHtml(c.manufacturer)}" /></div><div class="field"><label>Product code</label><input name="productCode" spellcheck="false" value="${escapeHtml(c.productCode)}" /></div><div class="field"><label>CAS / mixture ID</label><input name="casNumber" spellcheck="false" value="${escapeHtml(c.casNumber)}" /></div><div class="field"><label>Physical form</label><input name="physicalForm" value="${escapeHtml(c.physicalForm)}" /></div><div class="field"><label>Signal word</label><select name="signalWord"><option value="NONE" ${c.signalWord==='NONE'?'selected':''}>None / not recorded</option><option value="WARNING" ${c.signalWord==='WARNING'?'selected':''}>Warning</option><option value="DANGER" ${c.signalWord==='DANGER'?'selected':''}>Danger</option></select></div><div class="field span-2"><label>Hazard summary</label><textarea name="hazardSummary" rows="3">${escapeHtml(c.hazardSummary)}</textarea></div><div class="field"><label>PPE guidance</label><textarea name="ppeGuidance" rows="3">${escapeHtml(c.ppeGuidance)}</textarea></div><div class="field"><label>Storage guidance</label><textarea name="storageGuidance" rows="3">${escapeHtml(c.storageGuidance)}</textarea></div><div class="field"><label>First-aid guidance</label><textarea name="firstAidGuidance" rows="3">${escapeHtml(c.firstAidGuidance)}</textarea></div><div class="field"><label>Spill / release guidance</label><textarea name="spillGuidance" rows="3">${escapeHtml(c.spillGuidance)}</textarea></div><div class="field"><label>Training course</label><select name="trainingCourseId">${chemicalCourseOptions(c.trainingCourseId||'')}</select></div><div class="field checkbox-stack"><label><input type="checkbox" name="trainingRequired" ${c.trainingRequired?'checked':''}/> Training review/assignment configured</label></div></div><button class="secondary" type="submit">Save chemical record</button></form></section>`:''}
          ${can('chemicals.review')?`<section class="task-section"><h4>HazCom review</h4><form id="chemical-review-form"><div class="form-grid"><div class="field"><label>Review status</label><select name="reviewStatus">${Object.entries(CHEMICAL_REVIEW_LABELS).map(([v,l])=>`<option value="${v}" ${v===c.reviewStatus?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field span-2"><label>Review notes</label><textarea name="reviewNotes" rows="3" maxlength="10000">${escapeHtml(c.reviewNotes)}</textarea></div></div><p class="muted">Approval requires a current SDS. If training is configured, a course must also be selected. Training assignments are still a deliberate reviewer action.</p><button class="primary" type="submit">Save review decision</button></form></section>`:''}
          ${can('chemicals.manage')?`<section class="task-section"><h4>Upload SDS revision</h4><form id="chemical-sds-form" class="form-grid"><div class="field"><label>SDS PDF</label><input type="file" name="file" accept="application/pdf" required /></div><div class="field"><label>Revision label</label><input name="revisionLabel" maxlength="120" placeholder="Rev 4 / 2026 edition" /></div><div class="field"><label>Revision date</label><input name="revisionDate" type="date" /></div><div class="field"><label>Date received</label><input name="receivedDate" type="date" value="${today}" /></div><div class="span-2"><button class="secondary" type="submit">Upload as current SDS</button></div></form><p class="muted">Uploading a new SDS preserves previous revisions and automatically reopens the HazCom review workflow.</p></section>`:''}
          <section class="task-section"><div class="panel-head"><h4>SDS revision history</h4><span class="muted">${sds.length} revision${sds.length===1?'':'s'}</span></div>${sds.length?`<div class="attachment-list">${sds.map(x=>`<a class="attachment-item" href="/api/chemical-sds/${encodeURIComponent(x.id)}" target="_blank" rel="noopener"><strong>${escapeHtml(x.revisionLabel||x.fileName)}</strong><span>${x.isCurrent?'Current · ':''}${x.revisionDate?escapeHtml(formatDate(x.revisionDate))+' · ':''}${escapeHtml(x.fileName)}</span></a>`).join('')}</div>`:'<div class="empty">No SDS revisions uploaded.</div>'}</section>
          <section class="task-section"><div class="panel-head"><h4>Storage / use locations</h4><span class="muted">${locations.filter(x=>x.active).length} active</span></div>${locations.length?`<div class="table-wrap"><table><thead><tr><th>Location</th><th>Quantity</th><th>Notes</th><th>Status</th></tr></thead><tbody>${locations.map(x=>`<tr><td>${escapeHtml(x.locationName)}</td><td>${x.quantity==null?'—':escapeHtml(x.quantity)} ${escapeHtml(x.quantityUnit||'')}</td><td>${escapeHtml(x.notes||'—')}</td><td>${x.active?'<span class="badge green">Active</span>':'<span class="badge">Inactive</span>'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No locations recorded.</div>'}${can('chemicals.manage')?`<form id="chemical-location-form" class="form-grid"><div class="field"><label>Location</label><input name="locationName" required placeholder="Cabinet / line / room" /></div><div class="field"><label>Quantity</label><div style="display:flex;gap:8px"><input name="quantity" type="number" min="0" step="any"/><input name="quantityUnit" placeholder="gal / lb / each" /></div></div><div class="field span-2"><label>Notes</label><input name="notes" maxlength="2000" /></div><div class="span-2"><button class="secondary" type="submit">Add location</button></div></form>`:''}</section>
          <section class="task-section"><div class="panel-head"><h4>Hazard classifications</h4><span class="muted">Structured references from your reviewed SDS</span></div>${hazards.length?`<div class="table-wrap"><table><thead><tr><th>Category</th><th>Code</th><th>Hazard</th></tr></thead><tbody>${hazards.map(h=>`<tr><td>${escapeHtml(CHEMICAL_HAZARD_CATEGORY_LABELS[h.category]||h.category)}</td><td>${escapeHtml(h.hazardCode||'—')}</td><td>${escapeHtml(h.hazardText)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No structured hazard classifications recorded.</div>'}${can('chemicals.manage')?`<form id="chemical-hazard-form" class="form-grid"><div class="field"><label>Category</label><select name="category">${Object.entries(CHEMICAL_HAZARD_CATEGORY_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Hazard code</label><input name="hazardCode" spellcheck="false" maxlength="40" placeholder="H314" /></div><div class="field span-2"><label>Hazard statement</label><input name="hazardText" maxlength="1000" required /></div><div class="span-2"><button class="secondary" type="submit">Add hazard classification</button></div></form>`:''}</section>
          ${can('chemicals.manage')||can('chemicals.review')?`<section class="task-section"><h4>Affected employees & training</h4><p class="muted">Use the reviewed chemical program to decide who should be included. The software does not infer exposure or legal training applicability.</p><form id="chemical-targets-form"><div class="checkbox-stack" style="max-height:220px;overflow:auto">${chemicalPersonCheckboxes(selectedTargetIds)||'<span class="muted">No organization members are available.</span>'}</div><button class="secondary" type="submit">Save affected employee list</button></form>${c.trainingRequired?`<form id="chemical-training-form" class="form-grid"><div class="field"><label>Training due date</label><input type="date" name="dueDate" value="${defaultTrainingDue}" /></div><div class="field checkbox-stack"><label><input type="checkbox" name="force" /> Create a new assignment even when a current assignment already exists</label></div><div class="span-2"><button class="primary" type="submit" ${c.trainingCourseId?'':'disabled'}>Assign configured training</button></div></form>`:'<div class="alert info">Training is not configured for this chemical.</div>'}${links.length?`<div class="table-wrap"><table><thead><tr><th>Employee</th><th>Course</th><th>Status</th><th>Due</th></tr></thead><tbody>${links.map(l=>`<tr><td>${escapeHtml(l.userName)}</td><td>${escapeHtml(l.courseTitle)}</td><td><span class="badge">${escapeHtml(TRAINING_STATUS_LABELS[l.status]||l.status)}</span></td><td>${escapeHtml(formatDate(l.dueDate))}</td></tr>`).join('')}</tbody></table></div>`:''}</section>`:''}
          <section class="task-section"><h4>History</h4><div class="timeline">${(d.events||[]).map(e=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.',' '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt,true))}</p></div></div>`).join('')}</div></section>
        </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div>
      </div></div>`;
  }

  if (state.modal.type === 'asset-create') {
    const today = new Date().toISOString().slice(0,10);
    return `
      <div class="modal-backdrop"><div class="modal corrective-modal">
        <div class="modal-head"><div><h3>Add safety asset</h3><p class="muted">Create a controlled equipment record with optional inspection and maintenance schedules.</p></div><button class="close-btn" data-close-modal>×</button></div>
        <form id="asset-create-form"><div class="modal-body"><div id="modal-error"></div><div class="form-grid">
          <div class="field"><label>Facility</label><select name="facilityId" required><option value="">Select facility</option>${assetFacilityOptions()}</select></div>
          <div class="field"><label>Asset tag</label><input name="assetTag" spellcheck="false" maxlength="80" required placeholder="FL-014" /></div>
          <div class="field"><label>Asset type</label><select name="assetType">${assetTypeOptions('FORKLIFT')}</select></div>
          <div class="field"><label>Status</label><select name="status">${assetStatusOptions('ACTIVE')}</select></div>
          <div class="field span-2"><label>Name / description</label><input name="name" maxlength="180" required placeholder="Warehouse forklift 14" /></div>
          <div class="field"><label>Manufacturer</label><input name="manufacturer" maxlength="180" /></div><div class="field"><label>Model</label><input name="model" maxlength="180" /></div>
          <div class="field"><label>Serial number</label><input name="serialNumber" spellcheck="false" maxlength="180" /></div><div class="field"><label>Location</label><input name="locationText" maxlength="240" placeholder="Warehouse bay 2" /></div>
          <div class="field"><label>Inspection interval (days)</label><input name="inspectionIntervalDays" type="number" min="1" max="3650" /></div><div class="field"><label>Next inspection</label><input name="nextInspectionDate" type="date" min="${today}" /></div>
          <div class="field"><label>Maintenance interval (days)</label><input name="maintenanceIntervalDays" type="number" min="1" max="3650" /></div><div class="field"><label>Next maintenance</label><input name="nextMaintenanceDate" type="date" min="${today}" /></div>
          <div class="field span-2 checkbox-stack"><label><input type="checkbox" name="requiresAuthorization" /> Restrict normal operation to authorized personnel</label></div>
          <div class="field span-2"><label>Safety notes</label><textarea name="safetyNotes" rows="4" maxlength="10000" placeholder="Pre-use checks, guarding, PPE, load limits, or other asset-specific safety information."></textarea></div>
        </div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button type="submit" class="primary">Create asset</button></div></form>
      </div></div>`;
  }

  if (state.modal.type === 'asset-detail') {
    const d=state.modal.detail,a=d.asset; const today=new Date().toISOString().slice(0,10); const auths=d.authorizations||[], inspections=d.inspections||[], maintenance=d.maintenance||[], links=d.links||[], files=d.attachments||[];
    const assetNext = a.status === 'OUT_OF_SERVICE'
      ? ['Keep equipment out of service', 'Resolve the condition and document the corrective or maintenance work before returning it to normal use.']
      : a.inspectionOverdue
        ? ['Complete the overdue equipment inspection', 'Record the physical inspection; any finding will create controlled corrective work automatically.']
        : a.maintenanceOverdue
          ? ['Complete overdue maintenance', 'Document the service performed and the next due date.']
          : ['Equipment is current', 'Use the action drawers only when an inspection, maintenance event, authorization, or equipment detail changes.'];
    return `
      <div class="modal-backdrop"><div class="modal corrective-modal document-modal">
        <div class="modal-head"><div><h3>${escapeHtml(a.assetTag)} · ${escapeHtml(a.name)}</h3><p class="muted">${escapeHtml(ASSET_TYPE_LABELS[a.assetType]||a.assetType)} · ${escapeHtml(a.facilityName||'—')}</p><div class="task-detail-badges">${assetStatusBadge(a.status)}${a.inspectionOverdue?'<span class="badge red">Inspection overdue</span>':''}${a.maintenanceOverdue?'<span class="badge red">Maintenance overdue</span>':''}</div></div><button class="close-btn" data-close-modal>×</button></div>
        <div class="modal-body"><div id="modal-error"></div>
          <section class="record-next-action"><span>Next action</span><strong>${escapeHtml(assetNext[0])}</strong><small>${escapeHtml(assetNext[1])}</small></section>
          <div class="two-col">
            <section class="panel"><h4>Asset identity</h4><div class="task-summary-grid"><div><span>Public asset ID</span><strong>${escapeHtml(a.publicId)}</strong></div><div><span>Location</span><strong>${escapeHtml(a.locationText||'Not specified')}</strong></div><div><span>Manufacturer / model</span><strong>${escapeHtml([a.manufacturer,a.model].filter(Boolean).join(' · ')||'—')}</strong></div><div><span>Serial</span><strong>${escapeHtml(a.serialNumber||'—')}</strong></div><div><span>Last inspection</span><strong>${escapeHtml(formatDate(a.lastInspectionDate))}</strong></div><div><span>Next inspection</span><strong>${escapeHtml(formatDate(a.nextInspectionDate))}</strong></div><div><span>Last maintenance</span><strong>${escapeHtml(formatDate(a.lastMaintenanceDate))}</strong></div><div><span>Next maintenance</span><strong>${escapeHtml(formatDate(a.nextMaintenanceDate))}</strong></div></div>${a.safetyNotes?`<div class="task-description">${escapeHtml(a.safetyNotes)}</div>`:''}</section>
            <section class="panel"><h4>QR equipment card</h4><div id="asset-qr" style="min-height:160px"></div><p class="muted">Scanning opens a limited asset status/safety page and a direct safety-report link.</p><div class="button-row"><button type="button" class="secondary" id="copy-asset-qr">Copy QR URL</button><a class="ghost" href="${escapeHtml(d.qrUrl)}" target="_blank" rel="noopener">Open QR page</a></div></section>
          </div>
          ${can('assets.manage')?`<section class="task-section"><h4>Asset settings</h4><form id="asset-edit-form"><div class="form-grid"><div class="field"><label>Facility</label><select name="facilityId" required>${assetFacilityOptions(a.facilityId)}</select></div><div class="field"><label>Asset tag</label><input name="assetTag" spellcheck="false" value="${escapeHtml(a.assetTag)}" required /></div><div class="field"><label>Type</label><select name="assetType">${assetTypeOptions(a.assetType)}</select></div><div class="field"><label>Status</label><select name="status">${assetStatusOptions(a.status)}</select></div><div class="field span-2"><label>Name</label><input name="name" value="${escapeHtml(a.name)}" required /></div><div class="field"><label>Manufacturer</label><input name="manufacturer" value="${escapeHtml(a.manufacturer)}" /></div><div class="field"><label>Model</label><input name="model" value="${escapeHtml(a.model)}" /></div><div class="field"><label>Serial</label><input name="serialNumber" spellcheck="false" value="${escapeHtml(a.serialNumber)}" /></div><div class="field"><label>Location</label><input name="locationText" value="${escapeHtml(a.locationText)}" /></div><div class="field"><label>Inspection interval days</label><input name="inspectionIntervalDays" type="number" min="1" max="3650" value="${a.inspectionIntervalDays??''}" /></div><div class="field"><label>Next inspection</label><input name="nextInspectionDate" type="date" value="${escapeHtml(a.nextInspectionDate||'')}" /></div><div class="field"><label>Maintenance interval days</label><input name="maintenanceIntervalDays" type="number" min="1" max="3650" value="${a.maintenanceIntervalDays??''}" /></div><div class="field"><label>Next maintenance</label><input name="nextMaintenanceDate" type="date" value="${escapeHtml(a.nextMaintenanceDate||'')}" /></div><div class="field span-2 checkbox-stack"><label><input type="checkbox" name="requiresAuthorization" ${a.requiresAuthorization?'checked':''}/> Requires authorized operators</label></div><div class="field span-2"><label>Safety notes</label><textarea name="safetyNotes" rows="4">${escapeHtml(a.safetyNotes)}</textarea></div></div><button class="secondary" type="submit">Save asset settings</button></form></section>`:''}
          ${can('assets.inspect')?`<section class="task-section"><h4>Record equipment inspection</h4><form id="asset-inspection-form"><div class="form-grid"><div class="field"><label>Inspection date</label><input name="inspectionDate" type="date" value="${today}" required /></div><div class="field"><label>Result</label><select name="result">${Object.entries(ASSET_INSPECTION_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Finding priority</label><select name="priority">${taskPriorityOptions('MEDIUM')}</select></div><div class="field"><label>Corrective-action assignee</label><select name="assignedToUserId">${assetPersonOptions()}</select></div><div class="field"><label>Override next due date</label><input name="nextDueDate" type="date" /></div><div class="field span-2"><label>Inspection notes</label><textarea name="notes" rows="3" maxlength="10000"></textarea></div></div><p class="muted">Finding or Out of Service automatically opens a controlled corrective action. Out of Service also changes this asset's lifecycle status.</p><button class="secondary" type="submit">Record inspection</button></form></section>`:''}
          ${can('assets.maintain')?`<section class="task-section"><h4>Record maintenance</h4><form id="asset-maintenance-form"><div class="form-grid"><div class="field"><label>Date performed</label><input name="performedOn" type="date" value="${today}" required /></div><div class="field"><label>Service type</label><input name="serviceType" value="Preventive maintenance" required /></div><div class="field"><label>Result</label><select name="result">${Object.entries(ASSET_MAINTENANCE_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Work order</label><input name="workOrderRef" /></div><div class="field"><label>Cost</label><input name="costDollars" type="number" min="0" step="0.01" /></div><div class="field"><label>Override next due date</label><input name="nextDueDate" type="date" /></div><div class="field span-2"><label>Work performed</label><textarea name="description" rows="3" maxlength="10000" required></textarea></div></div><button class="secondary" type="submit">Add maintenance record</button></form></section>`:''}
          <section class="task-section"><div class="panel-head"><h4>Inspection history</h4><span class="muted">${inspections.length} record${inspections.length===1?'':'s'}</span></div>${inspections.length?`<div class="table-wrap"><table><thead><tr><th>Date</th><th>Result</th><th>Inspector</th><th>Notes / action</th></tr></thead><tbody>${inspections.map((i)=>`<tr><td>${escapeHtml(formatDate(i.inspectionDate))}</td><td><span class="badge ${i.result==='PASS'?'green':'red'}">${escapeHtml(ASSET_INSPECTION_LABELS[i.result]||i.result)}</span></td><td>${escapeHtml(i.inspectedByName||'—')}</td><td>${escapeHtml(i.notes||'—')}${i.correctiveActionId?`<div><button type="button" class="ghost" data-open-asset-corrective="${escapeHtml(i.correctiveActionId)}">${escapeHtml(i.correctivePublicId||'Open corrective action')}</button></div>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No equipment inspections recorded.</div>'}</section>
          <section class="task-section"><div class="panel-head"><h4>Maintenance history</h4><span class="muted">${maintenance.length} record${maintenance.length===1?'':'s'}</span></div>${maintenance.length?`<div class="table-wrap"><table><thead><tr><th>Date</th><th>Service</th><th>Result</th><th>Performed by</th></tr></thead><tbody>${maintenance.map((m)=>`<tr><td>${escapeHtml(formatDate(m.performedOn))}</td><td><strong>${escapeHtml(m.serviceType)}</strong><div class="muted">${escapeHtml(m.description)}</div>${m.workOrderRef?`<div class="muted">WO: ${escapeHtml(m.workOrderRef)}</div>`:''}</td><td>${escapeHtml(ASSET_MAINTENANCE_LABELS[m.result]||m.result)}</td><td>${escapeHtml(m.performedByName||'—')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No maintenance records yet.</div>'}</section>
          <section class="task-section"><div class="panel-head"><h4>Authorized people</h4><span class="muted">${auths.length} record${auths.length===1?'':'s'}</span></div>${auths.length?`<div class="table-wrap"><table><thead><tr><th>Person</th><th>Authorization</th><th>Qualification</th><th>Expires</th><th>Status</th></tr></thead><tbody>${auths.map((x)=>`<tr><td><strong>${escapeHtml(x.userName)}</strong><div class="muted">${escapeHtml(x.userEmail||'')}</div></td><td>${escapeHtml(ASSET_AUTH_LABELS[x.authorizationType]||x.authorizationType)}</td><td>${escapeHtml(x.qualification||'—')}</td><td>${escapeHtml(formatDate(x.expiresOn))}</td><td><span class="badge ${x.status==='ACTIVE'?'green':x.status==='EXPIRED'?'red':''}">${escapeHtml(x.status)}</span></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No asset-specific authorizations recorded.</div>'}${can('assets.authorize')?`<form id="asset-authorization-form"><div class="form-grid"><div class="field"><label>Person</label><select name="userId" required><option value="">Select person</option>${assetPersonOptions('',false)}</select></div><div class="field"><label>Authorization</label><select name="authorizationType">${Object.entries(ASSET_AUTH_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Qualification / basis</label><input name="qualification" maxlength="500" placeholder="Forklift operator evaluation" /></div><div class="field"><label>Expires</label><input name="expiresOn" type="date" /></div><div class="field"><label>Status</label><select name="status"><option value="ACTIVE">Active</option><option value="REVOKED">Revoked</option><option value="EXPIRED">Expired</option></select></div></div><button class="secondary" type="submit">Save authorization</button></form>`:''}</section>
          <section class="task-section"><div class="panel-head"><h4>Linked safety records</h4><span class="muted">Hazards, incidents, inspections, corrective actions</span></div>${links.length?`<div class="task-list">${links.map((l)=>`<button type="button" class="task-row" data-open-asset-link-record="${escapeHtml(l.recordId)}" data-asset-link-type="${escapeHtml(l.recordType)}"><div class="task-row-main"><strong>${escapeHtml(l.recordRef)} · ${escapeHtml(l.title)}</strong><span>${escapeHtml(l.recordType.replaceAll('_',' '))}</span></div><div class="task-row-meta"><span class="badge">${escapeHtml(l.status)}</span></div></button>`).join('')}</div>`:'<div class="empty">No safety records linked yet.</div>'}${can('assets.manage')?`<form id="asset-link-form" class="form-grid"><div class="field"><label>Record type</label><select name="recordType"><option value="SAFETY_REPORT">Safety report</option><option value="INCIDENT">Incident</option><option value="CORRECTIVE_ACTION">Corrective action</option><option value="INSPECTION_RUN">Inspection run</option></select></div><div class="field"><label>Record ID</label><input name="recordRef" required placeholder="HZ-2026-..., INC-2026-..., CA-2026-..." /></div><div class="span-2"><button class="secondary" type="submit">Link safety record</button></div></form>`:''}</section>
          <section class="task-section"><div class="panel-head"><h4>Asset files</h4><span class="muted">Manuals, photos, certificates, evidence</span></div>${files.length?`<div class="attachment-list">${files.map((f)=>`<a class="attachment-item" href="${escapeHtml(f.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(f.fileName)}</strong><span>${escapeHtml(f.attachmentType.replaceAll('_',' '))} · ${Math.max(1,Math.round(f.sizeBytes/1024))} KB</span></a>`).join('')}</div>`:'<div class="empty">No asset files uploaded.</div>'}${can('assets.manage')?`<form id="asset-file-form" class="inline-upload"><select name="attachmentType"><option value="PHOTO">Photo</option><option value="MANUAL">Manual</option><option value="CERTIFICATE">Certificate</option><option value="INSPECTION_EVIDENCE">Inspection evidence</option><option value="MAINTENANCE_EVIDENCE">Maintenance evidence</option><option value="OTHER">Other</option></select><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain,.doc,.docx" required /><button type="submit" class="secondary">Upload file</button></form>`:''}</section>
          <section class="task-section"><h4>History</h4><div class="timeline">${(d.events||[]).map((e)=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.',' '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt,true))}</p></div></div>`).join('')}</div></section>
        </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div>
      </div></div>`;
  }

  if (state.modal.type === 'incident-create') {
    const now = toDateTimeLocal(new Date().toISOString());
    return `
      <div class="modal-backdrop"><div class="modal corrective-modal">
        <div class="modal-head"><div><h3>Create incident</h3><p class="muted">Create the controlled investigation record. Employee hazard reporting remains available separately.</p></div><button class="close-btn" data-close-modal>×</button></div>
        <form id="incident-create-form"><div class="modal-body"><div id="modal-error"></div>
          <div class="form-grid">
            <div class="field"><label>Facility</label><select name="facilityId" required>${incidentFacilityOptions()}</select></div>
            <div class="field"><label>Incident type</label><select name="incidentType">${Object.entries(INCIDENT_TYPE_LABELS).map(([v,l])=>`<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
            <div class="field span-2"><label>Title</label><input name="title" maxlength="180" required placeholder="Machine hand injury" /></div>
            <div class="field span-2"><label>Description</label><textarea name="description" rows="4" maxlength="10000" required></textarea></div>
            <div class="field"><label>Occurred</label><input type="datetime-local" name="occurredAt" value="${now}" required /></div>
            <div class="field"><label>Employer learned of event</label><input type="datetime-local" name="employerLearnedAt" value="${now}" required /></div>
            <div class="field"><label>Location / work area</label><input name="locationText" maxlength="500" /></div>
            <div class="field"><label>Assigned investigator</label><select name="assignedToUserId">${incidentAssigneeOptions()}</select></div>
            <div class="field"><label>Affected person</label><input name="affectedPersonName" autocapitalize="words" maxlength="180" /></div>
            <div class="field"><label>Job title</label><input name="affectedPersonJobTitle" maxlength="180" /></div>
            <div class="field span-2"><label>Injury / illness description</label><textarea name="injuryIllnessDescription" rows="2" maxlength="5000"></textarea></div>
            <div class="field"><label>Body part</label><input name="bodyPart" maxlength="500" /></div>
            <div class="field"><label>Treatment</label><input name="treatmentDescription" maxlength="5000" /></div>
            <div class="field span-2 checkbox-stack"><strong>Potential severe-event indicators</strong>
              <label><input type="checkbox" name="fatality" /> Fatality</label>
              <label><input type="checkbox" name="inpatientHospitalization" /> In-patient hospitalization</label>
              <label><input type="checkbox" name="amputation" /> Amputation</label>
              <label><input type="checkbox" name="lossOfEye" /> Loss of an eye</label>
              <label><input type="checkbox" name="privacyCase" /> Treat as OSHA privacy case where applicable</label>
            </div>
          </div>
          <div class="alert info">Severe-event flags create an 8-hour or 24-hour review deadline from the employer-learned time. The platform does not transmit a report to OSHA automatically.</div>
        </div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Create incident</button></div></form>
      </div></div>`;
  }

  if (state.modal.type === 'incident-detail') {
    const d=state.modal.detail, i=d.incident, inv=d.investigation||{}; const edit=can('incidents.investigate'), rk=can('incidents.recordkeeping');
    const severeAlert=i.severeReportingStatus==='PENDING_REVIEW'?`<div class="alert ${i.severeDeadlinePassed?'error':'warning'}"><strong>Potential severe-event reporting review.</strong> Review the facts immediately. Internal deadline: ${escapeHtml(formatDate(i.severeReportingDeadline,true))}. This timer is decision support; a designated employer representative must determine and perform any required regulatory report.</div>`:'';
    return `
      <div class="modal-backdrop"><div class="modal corrective-modal document-modal">
        <div class="modal-head"><div><h3>${escapeHtml(i.publicId)} · ${escapeHtml(i.title)}</h3><div class="task-detail-badges">${incidentStatusBadge(i.status)}${recordabilityBadge(i.recordabilityStatus)}${i.severeReportingStatus!=='NOT_REQUIRED'?severeReportingBadge(i.severeReportingStatus,i.severeDeadlinePassed):''}</div></div><button class="close-btn" data-close-modal>×</button></div>
        <div class="modal-body"><div id="modal-error"></div>${severeAlert}<div class="workflow-next-callout"><span>Next step</span><strong>${escapeHtml(safetyWorkNextStep('INCIDENT', i.status, i))}</strong></div>
          <div class="task-summary-grid"><div><span>Facility</span><strong>${escapeHtml(i.facilityName||'—')}</strong></div><div><span>Type</span><strong>${escapeHtml(INCIDENT_TYPE_LABELS[i.incidentType]||i.incidentType)}</strong></div><div><span>Occurred</span><strong>${escapeHtml(formatDate(i.occurredAt,true))}</strong></div><div><span>Assigned</span><strong>${escapeHtml(i.assignedToName||'Unassigned')}</strong></div></div>
          ${edit?`<form id="incident-detail-form"><div class="task-section"><h4>Incident & investigation</h4><div class="form-grid">
            <div class="field"><label>Status</label><select name="status">${Object.entries(INCIDENT_STATUS_LABELS).map(([v,l])=>`<option value="${v}" ${i.status===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div>
            <div class="field"><label>Type</label><select name="incidentType">${Object.entries(INCIDENT_TYPE_LABELS).map(([v,l])=>`<option value="${v}" ${i.incidentType===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div>
            <div class="field span-2"><label>Title</label><input name="title" value="${escapeHtml(i.title)}" maxlength="180" required /></div>
            <div class="field span-2"><label>Description</label><textarea name="description" rows="4" maxlength="10000">${escapeHtml(i.description)}</textarea></div>
            <div class="field"><label>Occurred</label><input type="datetime-local" name="occurredAt" value="${escapeHtml(toDateTimeLocal(i.occurredAt))}" /></div>
            <div class="field"><label>Employer learned</label><input type="datetime-local" name="employerLearnedAt" value="${escapeHtml(toDateTimeLocal(i.employerLearnedAt))}" /></div>
            <div class="field"><label>Location</label><input name="locationText" value="${escapeHtml(i.locationText)}" /></div>
            <div class="field"><label>Assigned investigator</label><select name="assignedToUserId">${incidentAssigneeOptions(i.assignedToUserId||'')}</select></div>
            <div class="field"><label>Affected person</label><input name="affectedPersonName" autocapitalize="words" value="${escapeHtml(i.affectedPersonName)}" /></div>
            <div class="field"><label>Job title</label><input name="affectedPersonJobTitle" value="${escapeHtml(i.affectedPersonJobTitle)}" /></div>
            <div class="field span-2"><label>Injury / illness description</label><textarea name="injuryIllnessDescription" rows="2">${escapeHtml(i.injuryIllnessDescription)}</textarea></div>
            <div class="field"><label>Body part</label><input name="bodyPart" value="${escapeHtml(i.bodyPart)}" /></div>
            <div class="field"><label>Treatment</label><input name="treatmentDescription" value="${escapeHtml(i.treatmentDescription)}" /></div>
            <div class="field span-2 checkbox-stack"><label><input type="checkbox" name="fatality" ${i.fatality?'checked':''}/> Fatality</label><label><input type="checkbox" name="inpatientHospitalization" ${i.inpatientHospitalization?'checked':''}/> In-patient hospitalization</label><label><input type="checkbox" name="amputation" ${i.amputation?'checked':''}/> Amputation</label><label><input type="checkbox" name="lossOfEye" ${i.lossOfEye?'checked':''}/> Loss of an eye</label><label><input type="checkbox" name="privacyCase" ${i.privacyCase?'checked':''}/> Privacy case where applicable</label></div>
            <div class="field span-2"><label>Immediate causes</label><textarea name="immediateCauses" rows="3">${escapeHtml(inv.immediateCauses||'')}</textarea></div>
            <div class="field span-2"><label>Root causes</label><textarea name="rootCauses" rows="3">${escapeHtml(inv.rootCauses||'')}</textarea></div>
            <div class="field span-2"><label>Contributing factors</label><textarea name="contributingFactors" rows="3">${escapeHtml(inv.contributingFactors||'')}</textarea></div>
            <div class="field span-2"><label>Corrective-action summary</label><textarea name="correctiveSummary" rows="3">${escapeHtml(inv.correctiveSummary||'')}</textarea></div>
            <div class="field span-2 checkbox-stack"><label><input type="checkbox" name="investigationCompleted" ${inv.completedAt?'checked':''}/> Investigation completed</label></div>
          </div></div>
          <div class="task-section"><h4>Severe-event reporting review</h4><div class="form-grid"><div class="field"><label>Status</label><select name="severeReportingStatus" ${rk?'':'disabled'}>${Object.entries(SEVERE_REPORTING_LABELS).map(([v,l])=>`<option value="${v}" ${i.severeReportingStatus===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Internal deadline</label><input value="${escapeHtml(i.severeReportingDeadline?formatDate(i.severeReportingDeadline,true):'Not indicated')}" disabled /></div><div class="field span-2"><label>Review/reporting notes</label><textarea name="severeReportingNotes" rows="3">${escapeHtml(i.severeReportingNotes)}</textarea></div></div></div>
          <div class="task-section"><h4>OSHA recordability review</h4>${rk?`<div class="form-grid"><div class="field"><label>Decision</label><select name="recordabilityStatus">${Object.entries(RECORDABILITY_LABELS).map(([v,l])=>`<option value="${v}" ${i.recordabilityStatus===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Case classification</label><select name="caseClassification">${Object.entries(CASE_CLASSIFICATION_LABELS).map(([v,l])=>`<option value="${v}" ${i.caseClassification===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Days away</label><input name="daysAway" type="number" min="0" value="${i.daysAway}" /></div><div class="field"><label>Restricted / transfer days</label><input name="daysRestricted" type="number" min="0" value="${i.daysRestricted}" /></div><div class="field"><label>Outcome category</label><select name="healthOutcomeType">${Object.entries(HEALTH_OUTCOME_LABELS).map(([v,l])=>`<option value="${v}" ${i.healthOutcomeType===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field span-2"><label>Decision rationale</label><textarea name="recordabilityRationale" rows="3">${escapeHtml(i.recordabilityRationale)}</textarea></div></div>`:`<div class="alert info">Final OSHA recordability decisions are restricted to authorized EHS/recordkeeping roles.</div>`}</div>
          <button class="primary" type="submit">Save incident</button></form>`:`<div class="task-description">${escapeHtml(i.description)}</div>`}
          <div class="task-section"><div class="panel-head"><h4>Witnesses</h4></div>${(d.witnesses||[]).length?`<div class="task-list">${d.witnesses.map((w)=>`<div class="task-row static-row"><div class="task-row-main"><strong>${escapeHtml(w.name)}</strong><span>${escapeHtml(w.contact||'No contact entered')}</span><span>${escapeHtml(w.statement||'No statement entered')}</span></div></div>`).join('')}</div>`:'<div class="empty compact">No witnesses recorded.</div>'}${edit?`<form id="incident-witness-form" class="form-grid"><div class="field"><label>Name</label><input name="name" required /></div><div class="field"><label>Contact / shift</label><input name="contact" /></div><div class="field span-2"><label>Statement</label><textarea name="statement" rows="2"></textarea></div><button class="secondary" type="submit">Add witness</button></form>`:''}</div>
          <div class="task-section"><h4>Evidence</h4>${(d.attachments||[]).length?`<div class="attachment-list">${d.attachments.map((a)=>`<a class="attachment-item" href="${escapeHtml(a.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(a.fileName)}</strong><span>${Math.max(1,Math.round(a.sizeBytes/1024))} KB</span></a>`).join('')}</div>`:'<div class="empty compact">No evidence uploaded.</div>'}${edit?`<form id="incident-evidence-form" class="inline-upload"><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" required/><button class="secondary" type="submit">Add evidence</button></form>`:''}${i.recordabilityStatus==='RECORDABLE'?'<button type="button" class="secondary" id="osha-301-download">Download OSHA 301 data CSV</button>':''}</div>
          <div class="task-section"><h4>History</h4><div class="timeline">${(d.events||[]).map((e)=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.',' '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt,true))}</p></div></div>`).join('')}</div></div>
        </div><div class="modal-foot"><button class="secondary" type="button" data-close-modal>Close</button></div>
      </div></div>`;
  }

  if (state.modal.type === 'osha-summary') {
    const d=state.modal.summary; const currentYear=new Date().getFullYear();
    if(!d) return `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><div><h3>OSHA annual recordkeeping</h3><p class="muted">Review recordable-case totals by establishment and year.</p></div><button class="close-btn" data-close-modal>×</button></div><form id="osha-summary-form"><div class="modal-body"><div id="modal-error"></div><div class="field"><label>Facility / establishment</label><select name="facilityId" required>${incidentFacilityOptions()}</select></div><div class="field"><label>Calendar year</label><input name="year" type="number" min="1900" max="2200" value="${currentYear}" required /></div><div class="alert info">Exports are structured data for employer review and recordkeeping workflow. They are not a substitute for reviewing OSHA's current forms, instructions, coverage, privacy, and electronic-submission requirements.</div></div><div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Load summary</button></div></form></div></div>`;
    const s=d.summary,a=d.annualData||{};
    return `<div class="modal-backdrop"><div class="modal corrective-modal"><div class="modal-head"><div><h3>OSHA annual summary · ${escapeHtml(d.facility.name)} · ${escapeHtml(d.year)}</h3><p class="muted">Human-reviewed recordable cases only.</p></div><button class="close-btn" data-close-modal>×</button></div><div class="modal-body"><div id="modal-error"></div>
      <div class="cards task-stats report-stats"><div class="stat-card"><div class="label">Recordable cases</div><div class="value">${s.totalRecordable}</div></div><div class="stat-card"><div class="label">Deaths</div><div class="value">${s.deaths}</div></div><div class="stat-card"><div class="label">Days-away cases</div><div class="value">${s.daysAwayCases}</div></div><div class="stat-card"><div class="label">Restricted/transfer cases</div><div class="value">${s.jobTransferRestrictionCases}</div></div></div>
      <div class="task-summary-grid"><div><span>Total days away</span><strong>${s.totalDaysAway}</strong></div><div><span>Total restricted days</span><strong>${s.totalDaysRestricted}</strong></div><div><span>Other recordable cases</span><strong>${s.otherRecordableCases}</strong></div><div><span>Injuries</span><strong>${s.injuries}</strong></div></div>
      ${can('incidents.recordkeeping')?`<div class="task-section"><h4>Establishment annual data</h4><form id="osha-annual-form"><div class="form-grid"><div class="field"><label>Annual average employees</label><input name="annualAverageEmployees" type="number" min="0" value="${a.annualAverageEmployees??''}" /></div><div class="field"><label>Total hours worked</label><input name="totalHoursWorked" type="number" min="0" step="0.1" value="${a.totalHoursWorked??''}" /></div><div class="field"><label>Certifier title</label><input name="certificationTitle" value="${escapeHtml(a.certificationTitle||'')}" /></div><div class="field checkbox-stack"><label><input type="checkbox" name="certify" /> Record certification now</label></div></div><button class="secondary" type="submit">Save annual data</button></form></div>`:''}
      <div class="button-row"><button class="secondary" id="osha-300-download">Download OSHA 300 data CSV</button><button class="secondary" id="osha-300a-download">Download OSHA 300A data CSV</button></div>
      <div class="alert info">These CSVs provide the data fields needed for employer recordkeeping review. Use the current official OSHA forms/instructions and applicable ITA requirements for formal submission.</div>
    </div><div class="modal-foot"><button class="secondary" type="button" data-close-modal>Close</button></div></div></div>`;
  }

  if (state.modal.type === 'inspection-template-create') {
    return `
      <div class="modal-backdrop"><div class="modal corrective-modal">
        <div class="modal-head"><div><h3>Create inspection template</h3><p class="muted">Each line becomes a Compliant / Finding / N/A checklist item.</p></div><button class="close-btn" data-close-modal>×</button></div>
        <form id="inspection-template-form">
          <div class="modal-body"><div id="modal-error"></div>
            <div class="form-grid">
              <div class="field span-2"><label>Template name</label><input name="name" maxlength="180" required placeholder="Monthly Facility Safety Inspection" /></div>
              <div class="field"><label>Category</label><input name="category" maxlength="80" value="FACILITY" /></div>
              <div class="field"><label>Facility restriction</label><select name="facilityId"><option value="">Any accessible facility</option>${(state.data.inspections?.facilities || []).map((f)=>`<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)}</option>`).join('')}</select></div>
              <div class="field span-2"><label>Description</label><textarea name="description" rows="3" maxlength="5000" placeholder="Plant walkthrough checklist"></textarea></div>
              <div class="field"><label>Section title</label><input name="sectionTitle" maxlength="180" value="General" /></div>
              <div class="field"><label>Default finding priority</label><select name="defaultPriority">${Object.entries(TASK_PRIORITY_LABELS).map(([v,l])=>`<option value="${v}" ${v==='MEDIUM'?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div>
              <div class="field span-2"><label>Section instructions</label><input name="sectionInstructions" maxlength="3000" placeholder="Optional guidance for the inspector" /></div>
              <div class="field span-2"><label>Checklist items · one per line</label><textarea name="items" rows="10" required placeholder="Aisles and walking surfaces are clear.&#10;Emergency exits are unobstructed.&#10;Electrical panels have required clearance."></textarea></div>
              <div class="field span-2"><label><input type="checkbox" name="requiresVerification" checked /> Require manager/EHS verification after inspector submission</label></div>
            </div>
          </div>
          <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Create template</button></div>
        </form>
      </div></div>`;
  }

  if (state.modal.type === 'inspection-schedule-create') {
    const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
    return `
      <div class="modal-backdrop"><div class="modal">
        <div class="modal-head"><div><h3>Schedule inspection</h3><p class="muted">Creates controlled inspection work and future recurring runs.</p></div><button class="close-btn" data-close-modal>×</button></div>
        <form id="inspection-schedule-form">
          <div class="modal-body"><div id="modal-error"></div>
            <div class="field"><label>Template</label><select name="templateId" required>${inspectionTemplateOptions()}</select></div>
            <div class="field"><label>Facility</label><select name="facilityId" required>${inspectionFacilityOptions()}</select></div>
            <div class="field"><label>Assigned inspector</label><select name="assignedToUserId">${inspectionAssigneeOptions()}</select></div>
            <div class="field"><label>First due date</label><input type="date" name="nextDueDate" value="${tomorrow}" required /></div>
            <div class="form-grid">
              <div class="field"><label>Recurrence</label><select name="recurrenceType">${Object.entries(INSPECTION_RECURRENCE_LABELS).map(([v,l])=>`<option value="${v}" ${v==='MONTHLY'?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div>
              <div class="field"><label>Interval</label><input name="recurrenceInterval" type="number" min="1" max="3650" value="1" required /><small>Example: 2 + Weekly = every two weeks.</small></div>
            </div>
          </div>
          <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Create schedule</button></div>
        </form>
      </div></div>`;
  }

  if (state.modal.type === 'inspection-run') {
    const detail=state.modal.detail;
    const r=detail.run;
    const editable=['SCHEDULED','IN_PROGRESS'].includes(r.status) && (can('inspections.perform') || can('inspections.manage'));
    const responseByItem=new Map((detail.responses||[]).map((x)=>[x.itemId,x]));
    const attachmentsByResponse=new Map();
    for(const a of detail.attachments||[]){ if(!attachmentsByResponse.has(a.response_id))attachmentsByResponse.set(a.response_id,[]); attachmentsByResponse.get(a.response_id).push(a); }
    const sectionsHtml=(detail.sections||[]).map((section)=>`<div class="inspection-section"><div class="panel-head"><div><h4>${escapeHtml(section.title)}</h4>${section.instructions?`<p class="muted">${escapeHtml(section.instructions)}</p>`:''}</div></div>${section.items.map((item)=>{ const resp=responseByItem.get(item.id)||{}; const files=attachmentsByResponse.get(resp.id)||[]; return `<div class="inspection-item" data-inspection-item="${escapeHtml(item.id)}"><div class="inspection-question"><strong>${escapeHtml(item.prompt)}</strong>${item.guidance?`<p class="muted">${escapeHtml(item.guidance)}</p>`:''}${item.required?'<span class="badge">Required</span>':''}</div>${editable?`<div class="form-grid"><div class="field"><label>Result</label><select name="result"><option value="">Select result</option>${Object.entries(INSPECTION_RESULT_LABELS).map(([v,l])=>`<option value="${v}" ${resp.result===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field"><label>Finding priority</label><select name="priority">${Object.entries(TASK_PRIORITY_LABELS).map(([v,l])=>`<option value="${v}" ${(resp.priority||item.defaultPriority)===v?'selected':''}>${escapeHtml(l)}</option>`).join('')}</select></div><div class="field span-2"><label>Notes</label><textarea name="notes" rows="2" maxlength="5000">${escapeHtml(resp.notes||'')}</textarea></div></div>`:`<div class="task-summary-grid"><div><span>Result</span><strong>${inspectionResultBadge(resp.result)}</strong></div><div><span>Priority</span><strong>${escapeHtml(resp.priority||item.defaultPriority)}</strong></div></div>${resp.notes?`<div class="task-description">${escapeHtml(resp.notes)}</div>`:''}`}${resp.correctiveActionId?`<div class="alert info">Corrective action <strong>${escapeHtml(resp.correctivePublicId||'created')}</strong> was opened from this finding. <button type="button" class="ghost" data-open-inspection-corrective="${escapeHtml(resp.correctiveActionId)}">Open corrective action</button></div>`:''}${files.length?`<div class="attachment-list">${files.map((a)=>`<a class="attachment-item" href="${escapeHtml(a.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(a.file_name||a.fileName||'Evidence')}</strong><span>${Math.max(1,Math.round(Number(a.size_bytes||a.sizeBytes||0)/1024))} KB</span></a>`).join('')}</div>`:''}${editable&&item.allowAttachment&&resp.id?`<form class="inline-upload" data-inspection-upload="${escapeHtml(resp.id)}"><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" required /><button type="submit" class="secondary">Add evidence</button></form>`:''}</div>`; }).join('')}</div>`).join('');
    return `
      <div class="modal-backdrop"><div class="modal corrective-modal">
        <div class="modal-head"><div><h3>${escapeHtml(r.templateName)}</h3><div class="task-detail-badges">${inspectionStatusBadge(r.status,r.overdue)}${r.findingCount?`<span class="badge red">${r.findingCount} finding${r.findingCount===1?'':'s'}</span>`:''}</div></div><button class="close-btn" data-close-modal>×</button></div>
        <div class="modal-body"><div id="modal-error"></div><div class="workflow-next-callout"><span>Next step</span><strong>${escapeHtml(safetyWorkNextStep('INSPECTION', r.status, r))}</strong></div>
          <div class="task-summary-grid"><div><span>Facility</span><strong>${escapeHtml(r.facilityName||'—')}</strong></div><div><span>Assigned inspector</span><strong>${escapeHtml(r.assignedToName||'Unassigned')}</strong></div><div><span>Due date</span><strong>${escapeHtml(formatDate(r.dueDate))}</strong></div><div><span>Performed by</span><strong>${escapeHtml(r.performedByName||'Not yet completed')}</strong></div></div>
          <div class="field"><label>Inspection notes</label><textarea id="inspection-run-notes" rows="3" maxlength="5000" ${editable?'':'disabled'}>${escapeHtml(r.notes||'')}</textarea></div>
          ${sectionsHtml || '<div class="empty">This template has no checklist items.</div>'}
          ${editable?`<div class="button-row sticky-actions"><button type="button" class="secondary" data-inspection-save="IN_PROGRESS">Save progress</button><button type="button" class="primary" data-inspection-save="SUBMITTED">Submit inspection</button></div>`:''}
          ${r.status==='SUBMITTED'&&can('inspections.verify')?`<div class="task-section"><h4>Verification</h4><form id="inspection-verify-form"><div class="field"><label>Verification notes</label><textarea name="verificationNotes" rows="3" maxlength="5000" placeholder="Confirm the checklist and findings were reviewed."></textarea></div><button type="submit" class="primary">Verify inspection</button></form></div>`:''}
          ${r.status==='VERIFIED'?`<div class="alert success"><strong>Verified</strong>${r.verifiedByName?` by ${escapeHtml(r.verifiedByName)}`:''}${r.verifiedAt?` on ${escapeHtml(formatDate(r.verifiedAt,true))}`:''}.${r.verificationNotes?` ${escapeHtml(r.verificationNotes)}`:''}</div>`:''}
          <div class="task-section"><h4>History</h4><div class="timeline">${(detail.events||[]).map((e)=>`<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.',' '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt,true))}</p></div></div>`).join('')}</div></div>
        </div>
        <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div>
      </div></div>`;
  }
  if (state.modal.type === 'document-create') {
    return `
      <div class="modal-backdrop"><div class="modal corrective-modal">
        <div class="modal-head"><div><h3>Create controlled document</h3><p class="muted">Starts as immutable-history draft version 1.</p></div><button class="close-btn" data-close-modal>×</button></div>
        <form id="document-create-form">
          <div class="modal-body"><div id="modal-error"></div>
            <div class="form-grid">
              <div class="field span-2"><label>Document title</label><input name="title" maxlength="180" required placeholder="Lockout Tagout Program" /></div>
              <div class="field"><label>Document type</label><select name="documentType">${Object.entries(DOCUMENT_TYPE_LABELS).map(([v,l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
              <div class="field"><label>Document number</label><input name="documentNumber" spellcheck="false" maxlength="80" placeholder="EHS-LOTO-001" /></div>
              <div class="field"><label>Facility</label><select name="facilityId">${documentFacilityOptions()}</select></div>
              <div class="field"><label>Document owner</label><select name="ownerUserId" required>${documentOwnerOptions(state.me.user.id)}</select></div>
              <div class="field span-2"><label>Description</label><textarea name="description" rows="3" maxlength="5000"></textarea></div>
              <div class="field"><label>Review every (months)</label><input name="reviewIntervalMonths" type="number" min="1" max="120" value="12" /></div>
              <div class="field"><label>Acknowledgment due in days</label><input name="acknowledgmentDueDays" type="number" min="0" max="3650" value="14" /></div>
              <div class="field span-2 checkbox-stack"><label><input type="checkbox" name="acknowledgmentRequired" checked /> Require employee acknowledgment on publication</label><label><input type="checkbox" name="retrainingOnChange" /> Trigger retraining when a later version is published</label></div>
              <div class="field span-2"><label>Affected roles</label><div class="checkbox-stack role-check-grid">${documentRoleCheckboxes(['EMPLOYEE'])}</div></div>
              <div class="field span-2"><label>Linked retraining course</label><select name="linkedTrainingCourseId">${documentCourseOptions()}</select><small>Optional. When retraining-on-change is enabled, publishing revision 2+ creates real training assignments for affected users.</small></div>
              <div class="field span-2"><label>Initial controlled content</label><textarea name="contentText" rows="10" maxlength="100000" placeholder="Enter the controlled policy/procedure content or attach a file after creation."></textarea></div>
              <div class="field span-2"><label>Change summary</label><input name="changeSummary" maxlength="5000" value="Initial issue" /></div>
            </div>
          </div>
          <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Create draft</button></div>
        </form>
      </div></div>`;
  }

  if (state.modal.type === 'document-detail') {
    const detail = state.modal.detail;
    const d = detail.document;
    const versions = detail.versions || [];
    const current = versions.find((v) => v.id === d.currentPublishedVersionId) || versions.find((v) => v.status === 'PUBLISHED') || null;
    const openVersion = versions.find((v) => ['DRAFT','IN_REVIEW','APPROVED'].includes(v.status)) || null;
    const displayVersion = openVersion || current || versions[0] || null;
    const versionAttachments = displayVersion ? (detail.attachments || []).filter((a) => a.versionId === displayVersion.id) : [];
    const ownAck = (detail.acknowledgments || []).find((a) => a.userId === state.me.user.id && a.versionId === d.currentPublishedVersionId && a.status === 'ASSIGNED');
    const manager = can('documents.manage');
    let statusOptions = '';
    if (openVersion) {
      const values = openVersion.status === 'DRAFT' ? ['DRAFT','IN_REVIEW'] : openVersion.status === 'IN_REVIEW' ? ['IN_REVIEW','DRAFT', ...(can('documents.approve') ? ['APPROVED'] : [])] : ['APPROVED','IN_REVIEW', ...(can('documents.approve') ? ['PUBLISHED'] : [])];
      statusOptions = values.map((v) => `<option value="${v}" ${v === openVersion.status ? 'selected' : ''}>${escapeHtml(DOCUMENT_VERSION_STATUS_LABELS[v])}</option>`).join('');
    }
    return `
      <div class="modal-backdrop"><div class="modal corrective-modal document-modal">
        <div class="modal-head"><div><h3>${escapeHtml(d.title)}</h3><p class="muted">${escapeHtml(d.documentNumber || 'No document number')} · ${escapeHtml(documentTypeLabel(d.documentType))} · ${escapeHtml(d.facilityName || 'Organization-wide')}</p></div><button class="close-btn" data-close-modal>×</button></div>
        <div class="modal-body"><div id="modal-error"></div>
          <div class="task-summary-grid">
            <div><span>Current published</span><strong>${d.currentVersionNumber ? `Version ${d.currentVersionNumber}` : 'Not published'}</strong></div>
            <div><span>Status</span><strong>${d.currentVersionStatus ? DOCUMENT_VERSION_STATUS_LABELS[d.currentVersionStatus] : 'Draft only'}</strong></div>
            <div><span>Owner</span><strong>${escapeHtml(d.ownerName || 'Unassigned')}</strong></div>
            <div><span>Next review</span><strong>${d.nextReviewDate ? escapeHtml(formatDate(d.nextReviewDate)) : 'Not scheduled'}</strong></div>
          </div>
          ${ownAck ? `<div class="alert info"><strong>Your acknowledgment is required for version ${ownAck.versionNumber}.</strong> Review the published content and attachments below before attesting.</div>` : ''}

          ${manager ? `<div class="task-section"><h4>Document controls</h4>
            <form id="document-metadata-form"><div class="form-grid">
              <div class="field span-2"><label>Title</label><input name="title" maxlength="180" value="${escapeHtml(d.title)}" required /></div>
              <div class="field"><label>Type</label><select name="documentType">${Object.entries(DOCUMENT_TYPE_LABELS).map(([v,l]) => `<option value="${v}" ${v === d.documentType ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></div>
              <div class="field"><label>Document number</label><input name="documentNumber" spellcheck="false" maxlength="80" value="${escapeHtml(d.documentNumber || '')}" /></div>
              <div class="field"><label>Facility</label><select name="facilityId">${documentFacilityOptions(d.facilityId || '')}</select></div>
              <div class="field"><label>Owner</label><select name="ownerUserId">${documentOwnerOptions(d.ownerUserId || '')}</select></div>
              <div class="field span-2"><label>Description</label><textarea name="description" rows="2" maxlength="5000">${escapeHtml(d.description || '')}</textarea></div>
              <div class="field"><label>Review every (months)</label><input name="reviewIntervalMonths" type="number" min="1" max="120" value="${d.reviewIntervalMonths ?? ''}" /></div>
              <div class="field"><label>Acknowledgment due days</label><input name="acknowledgmentDueDays" type="number" min="0" max="3650" value="${d.acknowledgmentDueDays ?? 14}" /></div>
              <div class="field span-2 checkbox-stack"><label><input type="checkbox" name="acknowledgmentRequired" ${d.acknowledgmentRequired ? 'checked' : ''} /> Require acknowledgment on publication</label><label><input type="checkbox" name="retrainingOnChange" ${d.retrainingOnChange ? 'checked' : ''} /> Trigger retraining when later versions publish</label><label><input type="checkbox" name="active" ${d.active ? 'checked' : ''} /> Document is active</label></div>
              <div class="field span-2"><label>Affected roles</label><div class="checkbox-stack role-check-grid">${documentRoleCheckboxes(d.acknowledgmentRoles || [])}</div></div>
              <div class="field span-2"><label>Linked retraining course</label><select name="linkedTrainingCourseId">${documentCourseOptions(d.linkedTrainingCourseId || '')}</select></div>
            </div><button class="secondary" type="submit">Save document controls</button></form>
          </div>` : ''}

          <div class="task-section"><div class="panel-head"><div><h4>Version history</h4><p class="muted">Published versions cannot be edited or overwritten.</p></div>${manager && d.currentPublishedVersionId && !openVersion ? '<button class="secondary" id="document-new-version">Start new version</button>' : ''}</div>
            <div class="table-wrap"><table><thead><tr><th>Version</th><th>Status</th><th>Effective</th><th>Change summary</th><th>Approved</th></tr></thead><tbody>
              ${versions.map((v) => `<tr><td><strong>v${v.versionNumber}</strong></td><td>${documentStatusBadge(v.status)}</td><td>${v.effectiveDate ? escapeHtml(formatDate(v.effectiveDate)) : '—'}</td><td>${escapeHtml(v.changeSummary || '—')}</td><td>${v.approvedAt ? `${escapeHtml(v.approvedByName || 'Authorized approver')} · ${escapeHtml(formatDate(v.approvedAt, true))}` : '—'}</td></tr>`).join('') || '<tr><td colspan="5">No versions.</td></tr>'}
            </tbody></table></div>
          </div>

          ${openVersion && manager ? `<div class="task-section"><h4>Work on version ${openVersion.versionNumber}</h4>
            <form id="document-version-form" data-version-id="${escapeHtml(openVersion.id)}" data-current-status="${escapeHtml(openVersion.status)}"><div class="form-grid">
              ${['DRAFT','IN_REVIEW'].includes(openVersion.status) ? `<div class="field span-2"><label>Version title</label><input name="titleSnapshot" maxlength="180" value="${escapeHtml(openVersion.titleSnapshot)}" /></div><div class="field span-2"><label>Controlled content</label><textarea name="contentText" rows="12" maxlength="100000">${escapeHtml(openVersion.contentText || '')}</textarea></div><div class="field span-2"><label>Change summary</label><textarea name="changeSummary" rows="2" maxlength="5000">${escapeHtml(openVersion.changeSummary || '')}</textarea></div>` : `<div class="field span-2"><label>Approved content</label><pre class="document-content">${escapeHtml(openVersion.contentText || '(No text content; see attachments.)')}</pre></div>`}
              <div class="field"><label>Effective date</label><input name="effectiveDate" type="date" value="${escapeHtml(openVersion.effectiveDate || '')}" /></div>
              <div class="field"><label>Workflow status</label><select name="status">${statusOptions}</select></div>
            </div><button class="primary" type="submit">${openVersion.status === 'APPROVED' ? 'Apply workflow action' : 'Save version'}</button></form>
            ${['DRAFT','IN_REVIEW'].includes(openVersion.status) ? `<form id="document-attachment-form" data-version-id="${escapeHtml(openVersion.id)}" class="inline-upload"><input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp,text/plain,.doc,.docx,.xls,.xlsx" required /><button class="secondary" type="submit">Attach file to version ${openVersion.versionNumber}</button></form>` : ''}
          </div>` : ''}

          ${!openVersion && current ? `<div class="task-section"><h4>Published version ${current.versionNumber}</h4><pre class="document-content">${escapeHtml(current.contentText || '(No text content; see attachments.)')}</pre></div>` : ''}
          ${displayVersion ? `<div class="task-section"><h4>Files for version ${displayVersion.versionNumber}</h4>${versionAttachments.length ? `<div class="attachment-list">${versionAttachments.map((a) => `<a class="attachment-item" href="${escapeHtml(a.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(a.fileName)}</strong><span>${Math.max(1,Math.round(a.sizeBytes/1024))} KB</span></a>`).join('')}</div>` : '<div class="empty compact">No files attached to this version.</div>'}</div>` : ''}

          ${ownAck ? `<div class="task-section"><h4>Acknowledge published version ${ownAck.versionNumber}</h4><form id="document-ack-form" data-ack-id="${escapeHtml(ownAck.id)}"><div class="field"><label>Your acknowledgment</label><textarea name="acknowledgmentText" rows="3" maxlength="2000" required>I have reviewed and understand this controlled document version.</textarea></div><button class="primary" type="submit">Acknowledge exact version</button></form></div>` : ''}

          ${manager && d.periodicReviewTaskId ? `<div class="task-section"><h4>Periodic review</h4><form id="document-review-form"><div class="form-grid"><div class="field"><label>Review outcome</label><select name="outcome"><option value="NO_CHANGE">No change — remains current</option><option value="REVISION_REQUIRED">Revision required — create new draft</option><option value="RETIRE">Retire document</option></select></div><div class="field span-2"><label>Review notes</label><textarea name="notes" rows="3" maxlength="5000"></textarea></div></div><button class="secondary" type="submit">Complete periodic review</button></form></div>` : ''}

          ${manager ? `<div class="task-section"><h4>Acknowledgments</h4>${documentAcknowledgmentTableHtml(detail.acknowledgments || [])}</div>
          <div class="task-section"><h4>Retraining triggers</h4>${(detail.retrainingTriggers || []).length ? `<div class="table-wrap"><table><thead><tr><th>Employee</th><th>Status</th><th>Course</th><th>Training assignment</th></tr></thead><tbody>${detail.retrainingTriggers.map((r) => `<tr><td>${escapeHtml(r.userName)}</td><td><span class="badge">${escapeHtml(r.status)}</span></td><td>${escapeHtml(r.trainingCourseTitle || 'Training review required')}</td><td>${r.trainingAssignmentId ? 'Created' : 'Pending EHS decision'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty compact">No retraining triggers.</div>'}</div>
          <div class="task-section"><h4>Periodic review history</h4>${(detail.reviews || []).length ? `<div class="timeline">${detail.reviews.map((r) => `<div class="timeline-item"><span></span><div><strong>${escapeHtml(r.outcome.replaceAll('_',' '))}</strong><p>${escapeHtml(r.reviewedByName)} · ${escapeHtml(formatDate(r.reviewedAt,true))}${r.notes ? ` · ${escapeHtml(r.notes)}` : ''}</p></div></div>`).join('')}</div>` : '<div class="empty compact">No completed periodic reviews.</div>'}</div>` : ''}
        </div>
        <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div>
      </div></div>`;
  }

  if (state.modal.type === 'training-course') return trainingCourseMarkup(state.modal);
  if (state.modal.type === 'training-requirement') return trainingRequirementMarkup(state.modal);
  if (state.modal.type === 'training-profile') return trainingProfileMarkup(state.modal);
  if (state.modal.type === 'training-assignment-create') return trainingAssignmentCreateMarkup(state.modal);
  if (state.modal.type === 'training-assignment') return trainingAssignmentMarkup(state.modal);
  if (state.modal.type === 'training-list-item') return trainingListItemMarkup(state.modal);
  if (state.modal.type === 'training-sync') return syncSourceMarkup(state.modal);
  if (state.modal.type === 'training-sync-preview') return syncPreviewMarkup(state.modal);
  if (state.modal.type === 'training-rollback') return rollbackMarkup(state.modal);
  if (state.modal.type === 'training-role-rule') return roleRuleMarkup(state.modal);
  if (state.modal.type === 'training-rules-apply') return rulesApplyMarkup(state.modal);
  if (state.modal.type === 'training-import') return importMarkup(state.modal);
  if (state.modal.type === 'training-person-match') return personMatchMarkup(state.modal);
  if (state.modal.type === 'training-invited') return invitedMarkup(state.modal);
  if (state.modal.type === 'training-link') return trainingLinkMarkup(state.modal);
  if (state.modal.type === 'training-quiz-edit') return quizEditorMarkup(state.modal);
  if (state.modal.type === 'training-quiz-result') return quizResultMarkup(state.modal);
  if (state.modal.type === 'training-certificate') return certificateModalMarkup(state.modal.detail.certification);

  if (state.modal.type === 'training-certification') {
    const detail = state.modal.detail;
    const c = detail?.certification || null;
    const isNew = !c;
    const canEdit = can('training.manage');
    return `
      <div class="modal-backdrop"><div class="modal task-modal">
        <div class="modal-head"><h3>${isNew ? 'Add certification / credential' : escapeHtml(c.title)}</h3><button class="close-btn" data-close-modal>×</button></div>
        <div class="modal-body">${modalNotice(state.modal)}
          ${canEdit ? `<form id="training-certification-form" data-guard>
            <div class="form-grid">
              <div class="field"><label>Employee</label><select name="userId" ${isNew ? '' : 'disabled'}>${isNew ? trainingAssigneeOptions() : `<option value="${escapeHtml(c.userId)}" selected>${escapeHtml(c.userName || 'Employee')}</option>`}</select>${!isNew ? `<input type="hidden" name="userId" value="${escapeHtml(c.userId)}" />` : ''}</div>
              <div class="field"><label>Facility</label><select name="facilityId">${trainingFacilityOptions(c?.facilityId || '')}</select></div>
              <div class="field span-2"><label>Credential title</label><input name="title" maxlength="180" value="${escapeHtml(c?.title || '')}" required /></div>
              <div class="field"><label>Issuer</label><input name="issuer" maxlength="180" value="${escapeHtml(c?.issuer || '')}" /></div>
              <div class="field"><label>Credential number</label><input name="credentialNumber" spellcheck="false" maxlength="180" value="${escapeHtml(c?.credentialNumber || '')}" /></div>
              <div class="field"><label>Issued date</label><input name="issuedDate" type="date" value="${escapeHtml(c?.issuedDate || '')}" /></div>
              <div class="field"><label>Expiration date</label><input name="expirationDate" type="date" value="${escapeHtml(c?.expirationDate || '')}" /></div>
              ${c ? `<div class="field"><label>Status</label><select name="status">${Object.entries(CERT_STATUS_LABELS).map(([v,l]) => `<option value="${v}" ${v === c.status ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></div>` : ''}
              <div class="field ${c ? '' : 'span-2'} checkbox-stack"><label><input type="checkbox" name="renewalRequired" ${c?.renewalRequired !== false ? 'checked' : ''} /> Create/maintain renewal work when an expiration date exists</label></div>
              <div class="field span-2"><label>Notes</label><textarea name="notes" rows="3" maxlength="5000">${escapeHtml(c?.notes || '')}</textarea></div>
            </div>
            <button class="primary" type="submit">${isNew ? 'Add certification' : 'Save certification'}</button>
          </form>` : `<div class="task-summary-grid"><div><span>Employee</span><strong>${escapeHtml(c.userName || 'Employee')}</strong></div><div><span>Status</span><strong>${escapeHtml(CERT_STATUS_LABELS[c.status] || c.status)}</strong></div><div><span>Issuer</span><strong>${escapeHtml(c.issuer || '—')}</strong></div><div><span>Expiration</span><strong>${c.expirationDate ? escapeHtml(formatDate(c.expirationDate)) : 'No expiration'}</strong></div></div>`}
          ${c ? `<div class="task-section"><h4>Credential evidence</h4>${(detail.attachments || []).length ? `<div class="attachment-list">${detail.attachments.map((e) => `<a class="attachment-item" href="${escapeHtml(e.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(e.fileName)}</strong><span>${Math.max(1, Math.round(e.sizeBytes / 1024))} KB</span></a>`).join('')}</div>` : '<div class="empty compact">No credential evidence uploaded.</div>'}${canEdit ? `<form id="training-certification-evidence-form" class="inline-upload" data-guard><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" required /><button class="secondary" type="submit">Upload credential</button></form>` : ''}</div>` : ''}
        </div>
        <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div>
      </div></div>`;
  }

  if (state.modal.type === 'compliance-requirement') {
    const r = state.modal.requirement || {};
    const isNew = !r.id;
    return `
      <div class="modal-backdrop"><div class="modal task-modal">
        <div class="modal-head"><h3>${isNew ? 'Add compliance requirement' : `Edit ${escapeHtml(r.citation)}`}</h3><button class="close-btn" data-close-modal>×</button></div>
        <form id="compliance-requirement-form">
          <div class="modal-body"><div id="modal-error"></div>
            <div class="alert info">Requirements do not become applicable automatically. Each facility must record an applicability decision before calendar work is generated.</div>
            ${r.libraryManaged ? `<div class="alert ${r.reviewStatus === 'REVIEWED' ? 'success' : 'warning'}"><strong>Managed regulatory source · ${escapeHtml(r.libraryRelease || '')}</strong><br>Source checked ${escapeHtml(r.sourceCheckedAt ? formatDate(r.sourceCheckedAt) : '—')} · ${escapeHtml(r.reviewStatus === 'REVIEWED' ? 'Human source review recorded.' : 'Human source review still required.')}${r.sourceUrl ? ` · <a href="${escapeHtml(r.sourceUrl)}" target="_blank" rel="noopener">Open official source</a>` : ''}</div>` : ''}
            <div class="form-grid">
              <div class="field"><label>Agency / source</label><input name="agency" maxlength="80" value="${escapeHtml(r.agency || '')}" placeholder="OSHA, EPA, DOT, Internal" required /></div>
              <div class="field"><label>Jurisdiction</label><input name="jurisdiction" maxlength="120" value="${escapeHtml(r.jurisdiction || 'Federal')}" required /></div>
              <div class="field"><label>Citation / reference</label><input name="citation" maxlength="160" value="${escapeHtml(r.citation || '')}" placeholder="29 CFR ..." required /></div>
              <div class="field"><label>Version</label><input name="versionLabel" maxlength="120" value="${escapeHtml(r.versionLabel || 'Current')}" /></div>
              <div class="field span-2"><label>Requirement title</label><input name="title" maxlength="240" value="${escapeHtml(r.title || '')}" required /></div>
              <div class="field span-2"><label>Description</label><textarea name="description" rows="4" maxlength="5000">${escapeHtml(r.description || '')}</textarea></div>
              <div class="field span-2"><label>Official / authoritative source URL</label><input name="sourceUrl" type="url" maxlength="1200" value="${escapeHtml(r.sourceUrl || '')}" placeholder="https://..." /></div>
              <div class="field"><label>Effective date</label><input name="effectiveDate" type="date" value="${escapeHtml(r.effectiveDate || '')}" /></div>
              <div class="field"><label>Default priority</label><select name="defaultPriority">${Object.entries(TASK_PRIORITY_LABELS).map(([v,l]) => `<option value="${v}" ${v === (r.defaultPriority || 'MEDIUM') ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></div>
              <div class="field"><label>Recurrence</label><select name="recurrenceType">${Object.entries(RECURRENCE_LABELS).map(([v,l]) => `<option value="${v}" ${v === (r.recurrenceType || 'ANNUAL') ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></div>
              <div class="field"><label>Recurrence interval</label><input name="recurrenceInterval" type="number" min="1" max="3650" value="${escapeHtml(r.recurrenceInterval || 1)}" /><small>Example: MONTHLY + 2 = every 2 months.</small></div>
              <div class="field span-2"><label>Applicability review question</label><textarea name="applicabilityQuestion" rows="3" maxlength="2000">${escapeHtml(r.applicabilityQuestion || '')}</textarea></div>
              <div class="field span-2"><label>Evidence requirement</label><textarea name="evidenceDescription" rows="3" maxlength="3000">${escapeHtml(r.evidenceDescription || '')}</textarea></div>
              <div class="field span-2 checkbox-stack"><label><input type="checkbox" name="evidenceRequired" ${r.evidenceRequired !== false ? 'checked' : ''} /> Completion evidence is required</label><label><input type="checkbox" name="active" ${r.active !== false ? 'checked' : ''} /> Requirement is active in the library</label></div>
            </div>
          </div>
          <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button>${!isNew && r.libraryManaged && r.reviewStatus !== 'REVIEWED' ? '<button type="button" class="secondary" id="regulatory-mark-reviewed">Mark source reviewed</button>' : ''}<button class="primary" type="submit">${isNew ? 'Add requirement' : 'Save requirement'}</button></div>
        </form>
      </div></div>`;
  }

  if (state.modal.type === 'compliance-applicability') {
    const a = state.modal.applicability;
    const r = state.modal.requirement;
    const suggestion = a.suggestion === 'LIKELY_APPLICABLE' ? 'Facility profile suggests this deserves an applicability review.' : a.suggestion === 'LIKELY_NOT_APPLICABLE' ? 'Facility profile currently suggests it may not apply; confirm before marking it not applicable.' : 'No profile-based suggestion is available.';
    return `
      <div class="modal-backdrop"><div class="modal task-modal">
        <div class="modal-head"><div><h3>Applicability review</h3><p class="muted">${escapeHtml(a.facilityName)} · ${escapeHtml(r.citation)}</p></div><button class="close-btn" data-close-modal>×</button></div>
        <form id="compliance-applicability-form">
          <div class="modal-body"><div id="modal-error"></div>
            <div class="task-description"><strong>${escapeHtml(r.title)}</strong><br>${escapeHtml(r.applicabilityQuestion || r.description || 'Review this requirement against facility operations.')}</div>
            <div class="alert info">${escapeHtml(suggestion)} This signal is only a review aid and is not a legal applicability determination.</div>
            <div class="form-grid">
              <div class="field"><label>Decision</label><select name="status">${Object.entries(APPLICABILITY_LABELS).map(([v,l]) => `<option value="${v}" ${v === a.status ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></div>
              <div class="field"><label>Responsible person</label><select name="assignedToUserId">${complianceAssigneeOptions(a.assignedToUserId || '')}</select></div>
              <div class="field"><label>First due / schedule start</label><input type="date" name="startDate" value="${escapeHtml(a.startDate || '')}" /><small>Used only when marked Applicable.</small></div>
              <div class="field span-2"><label>Applicability rationale</label><textarea name="rationale" rows="4" maxlength="5000" placeholder="Document why this requirement applies or does not apply to this facility.">${escapeHtml(a.rationale || '')}</textarea></div>
            </div>
          </div>
          <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Save decision</button></div>
        </form>
      </div></div>`;
  }

  if (state.modal.type === 'compliance-profile') {
    const p = state.modal.profile;
    return `
      <div class="modal-backdrop"><div class="modal task-modal">
        <div class="modal-head"><h3>Compliance profile · ${escapeHtml(p.facilityName)}</h3><button class="close-btn" data-close-modal>×</button></div>
        <form id="compliance-profile-form">
          <div class="modal-body"><div id="modal-error"></div>
            <div class="form-grid">
              <div class="field"><label>NAICS code</label><input name="naicsCode" spellcheck="false" maxlength="20" value="${escapeHtml(p.naicsCode || '')}" /></div>
              <div class="field"><label>Employee count</label><input name="employeeCount" type="number" min="0" value="${p.employeeCount ?? ''}" /></div>
              <div class="field span-2"><label>Facility operations / hazard attributes</label><div class="checkbox-stack">${Object.entries(PROFILE_ATTRIBUTE_LABELS).map(([key,label]) => `<label><input type="checkbox" name="${escapeHtml(key)}" ${(p.attributes || {})[key] === true ? 'checked' : ''} /> ${escapeHtml(label)}</label>`).join('')}</div></div>
              <div class="field span-2"><label>Profile notes</label><textarea name="notes" rows="4" maxlength="5000">${escapeHtml(p.notes || '')}</textarea></div>
            </div>
            <div class="alert info">Profile attributes only help prioritize applicability reviews. They do not automatically activate or deactivate a requirement.</div>
          </div>
          <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Save profile</button></div>
        </form>
      </div></div>`;
  }

  if (state.modal.type === 'compliance-instance') {
    const detail = state.modal.detail;
    const i = detail.instance;
    const canWork = can('compliance.work');
    const canManage = can('compliance.manage');
    const allowedStatuses = canManage
      ? Object.entries(COMPLIANCE_STATUS_LABELS).filter(([v]) => v !== 'VERIFIED' || can('compliance.verify'))
      : Object.entries(COMPLIANCE_STATUS_LABELS).filter(([v]) => ['PENDING','IN_PROGRESS','COMPLETED'].includes(v));
    const sourceLink = i.sourceUrl && /^https?:\/\//i.test(i.sourceUrl) ? `<a class="secondary link-button" href="${escapeHtml(i.sourceUrl)}" target="_blank" rel="noopener">Open source</a>` : '';
    return `
      <div class="modal-backdrop"><div class="modal task-modal task-detail-modal">
        <div class="modal-head"><div><h3>${escapeHtml(i.citation)} · ${escapeHtml(i.title)}</h3><div class="task-detail-badges">${taskPriorityBadge(i.priority)}${complianceStatusBadge(i.status, i.overdue)}</div></div><button class="close-btn" data-close-modal>×</button></div>
        <div class="modal-body"><div id="modal-error"></div>
          <div class="task-summary-grid">
            <div><span>Agency</span><strong>${escapeHtml(i.agency)}</strong></div><div><span>Facility</span><strong>${escapeHtml(i.facilityName)}</strong></div>
            <div><span>Due date</span><strong>${escapeHtml(formatDate(i.dueDate))}</strong></div><div><span>Assigned to</span><strong>${escapeHtml(i.assignedToName || 'Unassigned')}</strong></div>
          </div>
          ${i.evidenceDescription ? `<div class="report-note"><span>Expected evidence</span><p>${escapeHtml(i.evidenceDescription)}</p></div>` : ''}
          <div class="button-row">${sourceLink}</div>
          ${canWork ? `<div class="task-section"><h4>Work / verification state</h4><form id="compliance-instance-form"><div class="form-grid">
            <div class="field"><label>Status</label><select name="status">${allowedStatuses.map(([v,l]) => `<option value="${v}" ${v === i.status ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></div>
            ${canManage ? `<div class="field"><label>Assigned to</label><select name="assignedToUserId">${complianceAssigneeOptions(i.assignedToUserId || '')}</select></div><div class="field"><label>Due date</label><input type="date" name="dueDate" value="${escapeHtml(i.dueDate)}" /></div>` : ''}
            <div class="field span-2"><label>Evidence / completion notes</label><textarea name="evidenceNotes" rows="4" maxlength="5000">${escapeHtml(i.evidenceNotes || '')}</textarea></div>
          </div><button class="primary" type="submit">Save compliance item</button></form></div>` : `<div class="task-section"><div class="report-note"><span>Evidence / completion notes</span><p>${escapeHtml(i.evidenceNotes || 'No notes recorded.')}</p></div></div>`}
          <div class="task-section"><h4>Evidence files</h4>
            ${(detail.attachments || []).length ? `<div class="attachment-list">${detail.attachments.map((a) => `<a class="attachment-item" href="${escapeHtml(a.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(a.fileName)}</strong><span>${escapeHtml(a.contentType)} · ${Math.max(1, Math.round(a.sizeBytes / 1024))} KB</span></a>`).join('')}</div>` : '<div class="empty compact">No evidence files uploaded yet.</div>'}
            ${canWork ? `<form id="compliance-evidence-form" class="inline-upload"><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" required /><button class="secondary" type="submit">Upload evidence</button></form>` : ''}
          </div>
          <div class="task-section"><h4>History</h4><div class="timeline">${(detail.events || []).map((e) => `<div class="timeline-item"><span></span><div><strong>${escapeHtml(e.eventType.replaceAll('.', ' '))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt, true))}</p></div></div>`).join('')}</div></div>
        </div>
        <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div>
      </div></div>`;
  }

  if (state.modal.type === 'report-create') {
    return `
      <div class="modal-backdrop"><div class="modal task-modal">
        <div class="modal-head"><h3>Report a safety concern</h3><button class="close-btn" data-close-modal>×</button></div>
        <form id="report-create-form">
          <div class="modal-body">
            <div id="modal-error"></div>
            <div class="form-grid">
              <div class="field"><label>Type of concern</label><select name="reportType">${reportTypeOptions()}</select></div>
              <div class="field"><label>Facility</label><select name="facilityId">${reportFacilityOptions()}</select></div>
              <div class="field span-2"><label>What happened or what did you notice?</label><textarea name="description" rows="6" minlength="10" maxlength="5000" required></textarea></div>
              <div class="field"><label>Area / location</label><input name="locationText" maxlength="240" placeholder="Example: Line 4, north loading dock" /></div>
              <div class="field"><label>Machine / equipment</label><input name="equipmentText" maxlength="240" /></div>
              <div class="field"><label>When did it happen?</label><input type="datetime-local" name="occurredAt" /></div>
              <div class="field"><label>Photo or PDF evidence</label><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" /><small>Optional · up to 10 MB</small></div>
              <div class="field span-2 checkbox-stack"><label><input type="checkbox" name="immediateDanger" /> There may be an immediate danger requiring urgent attention</label><label><input type="checkbox" name="injuryOccurred" /> An injury or illness occurred</label></div>
              <div class="field span-2"><label>Suggested fix</label><textarea name="suggestedFix" rows="3" maxlength="2000"></textarea></div>
            </div>
            <div class="alert info">The original submission is preserved. Management can add triage and corrective-action information later without overwriting what you reported.</div>
          </div>
          <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Submit report</button></div>
        </form>
      </div></div>`;
  }

  if (state.modal.type === 'report-detail') {
    const detail = state.modal.detail;
    const r = detail.report;
    const manage = can('reports.manage');
    const riskOption = (value, selected) => `<option value="${value}" ${Number(selected) === value ? 'selected' : ''}>${value}</option>`;
    return `
      <div class="modal-backdrop"><div class="modal task-modal task-detail-modal">
        <div class="modal-head"><div><h3>${escapeHtml(r.publicId)}</h3><div class="task-detail-badges">${reportRiskBadge(r.riskLevel)}${reportStatusBadge(r.status)}${r.anonymous ? '<span class="badge">Anonymous</span>' : ''}</div></div><button class="close-btn" data-close-modal>×</button></div>
        <div class="modal-body">
          <div id="modal-error"></div>
          <div class="report-original">
            <div class="panel-head"><h4>Original submission</h4><span class="muted">Preserved · ${escapeHtml(formatDate(r.submittedAt, true))}</span></div>
            <div class="task-summary-grid">
              <div><span>Type</span><strong>${escapeHtml(REPORT_TYPE_LABELS[r.reportType] || r.reportType)}</strong></div>
              <div><span>Facility</span><strong>${escapeHtml(r.facilityName || 'Not specified')}</strong></div>
              <div><span>Reporter</span><strong>${r.anonymous ? 'Anonymous' : escapeHtml(r.reporterName || 'Employee')}</strong></div>
              <div><span>Occurred</span><strong>${r.occurredAt ? escapeHtml(formatDate(r.occurredAt, true)) : 'Not specified'}</strong></div>
              <div><span>Area / location</span><strong>${escapeHtml(r.locationText || 'Not specified')}</strong></div>
              <div><span>Machine / equipment</span><strong>${escapeHtml(r.equipmentText || 'Not specified')}</strong></div>
            </div>
            <div class="task-description">${escapeHtml(r.description)}</div>
            ${r.suggestedFix ? `<div class="report-note"><span>Suggested fix</span><p>${escapeHtml(r.suggestedFix)}</p></div>` : ''}
            <div class="report-flags">${r.immediateDanger ? '<span class="badge red">Immediate danger reported</span>' : ''}${r.injuryOccurred ? '<span class="badge amber">Injury / illness reported</span>' : ''}</div>
          </div>

          ${manage && !['CORRECTED','VERIFIED','CLOSED'].includes(r.status) ? `
            <div class="task-section">
              <h4>Management triage</h4>
              <form id="report-triage-form">
                <div class="form-grid">
                  <div class="field"><label>Status</label><select name="status">${reportStatusOptions(r.status)}</select></div>
                  <div class="field"><label>Assigned reviewer</label><select name="assignedToUserId">${reportAssigneeOptions(r.assignedToUserId || '')}</select></div>
                  <div class="field"><label>Severity (1–5)</label><select name="severity"><option value="">Unassessed</option>${[1,2,3,4,5].map((v) => riskOption(v, r.severity)).join('')}</select></div>
                  <div class="field"><label>Likelihood (1–5)</label><select name="likelihood"><option value="">Unassessed</option>${[1,2,3,4,5].map((v) => riskOption(v, r.likelihood)).join('')}</select></div>
                  <div class="field"><label>Exposure (1–5)</label><select name="exposure"><option value="">Unassessed</option>${[1,2,3,4,5].map((v) => riskOption(v, r.exposure)).join('')}</select></div>
                  <div class="field"><label>Current score</label><input value="${r.riskScore ?? 'Unassessed'}${r.riskScore != null ? ` · ${escapeHtml(REPORT_RISK_LABELS[r.riskLevel])}` : ''}" disabled /></div>
                </div>
                <div class="alert info">Risk score = severity × likelihood × exposure. This is an internal prioritization tool, not a legal compliance determination.</div>
                <button class="primary" type="submit">Save triage</button>
              </form>
            </div>` : manage ? `<div class="task-section"><div class="alert info">Correction and verification are now controlled by the linked corrective action so closure evidence and reinspection requirements cannot be bypassed.</div></div>` : ''}

          ${detail.followupTask ? `<div class="task-section"><div class="panel-head"><h4>Linked follow-up work</h4>${can('tasks.manage') ? `<button class="secondary" data-open-followup-task="${escapeHtml(detail.followupTask.id)}">Open task</button>` : ''}</div><div class="task-summary-grid"><div><span>Task</span><strong>${escapeHtml(detail.followupTask.title)}</strong></div><div><span>Status</span><strong>${escapeHtml(TASK_STATUS_LABELS[detail.followupTask.status] || detail.followupTask.status)}</strong></div><div><span>Priority</span><strong>${escapeHtml(TASK_PRIORITY_LABELS[detail.followupTask.priority] || detail.followupTask.priority)}</strong></div><div><span>Assigned to</span><strong>${escapeHtml(detail.followupTask.assignedToName || 'Unassigned')}</strong></div></div></div>` : manage ? '<div class="task-section"><h4>Linked follow-up work</h4><p class="muted">A linked corrective-action or incident follow-up task is created automatically when management first triages this report.</p></div>' : ''}

          ${detail.correctiveAction ? `<div class="task-section"><div class="panel-head"><h4>Corrective action</h4><button class="secondary" data-open-report-corrective="${escapeHtml(detail.correctiveAction.id)}">Open corrective action</button></div><div class="task-summary-grid"><div><span>Action</span><strong>${escapeHtml(detail.correctiveAction.publicId)}</strong></div><div><span>Status</span><strong>${escapeHtml(CORRECTIVE_STATUS_LABELS[detail.correctiveAction.status] || detail.correctiveAction.status)}</strong></div><div><span>Control</span><strong>${escapeHtml(CONTROL_TYPE_LABELS[detail.correctiveAction.controlType] || detail.correctiveAction.controlType)}</strong></div><div><span>Target</span><strong>${detail.correctiveAction.targetDate ? escapeHtml(formatDate(detail.correctiveAction.targetDate)) : 'Not set'}</strong></div></div></div>` : manage ? '<div class="task-section"><h4>Corrective action</h4><p class="muted">A corrective action is created automatically when management triages this report.</p></div>' : ''}
          ${detail.recurrence?.count ? `<div class="task-section"><div class="alert warning"><strong>Recurring hazard signal:</strong> ${detail.recurrence.count} other report${detail.recurrence.count === 1 ? '' : 's'} with the same normalized equipment/location signature were submitted in the last 365 days.</div></div>` : ''}

          <div class="task-section">
            <h4>Evidence</h4>
            ${(detail.attachments || []).length ? `<div class="attachment-list">${detail.attachments.map((a) => `<a class="attachment-item" href="${escapeHtml(a.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(a.fileName)}</strong><span>${escapeHtml(a.contentType)} · ${Math.max(1, Math.round(a.sizeBytes / 1024))} KB</span></a>`).join('')}</div>` : '<div class="empty compact">No attachments yet.</div>'}
            ${can('reports.create') ? `<form id="report-attachment-form" class="inline-upload"><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" required /><button class="secondary" type="submit">Add evidence</button></form>` : ''}
          </div>

          <div class="task-section">
            <h4>History</h4>
            <div class="timeline">${(detail.events || []).map((e) => `<div class="timeline-item"><span></span><div><strong>${escapeHtml(reportEventLabel(e.eventType))}</strong><p>${escapeHtml(e.userName || 'System')} · ${escapeHtml(formatDate(e.createdAt, true))}</p></div></div>`).join('')}</div>
          </div>
        </div>
        <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div>
      </div></div>`;
  }


  if (state.modal.type === 'corrective-create') {
    return `
      <div class="modal-backdrop"><div class="modal task-modal">
        <div class="modal-head"><h3>Create corrective action</h3><button class="close-btn" data-close-modal>×</button></div>
        <form id="corrective-create-form">
          <div class="modal-body">
            <div id="modal-error"></div>
            <div class="field"><label>Title</label><input name="title" maxlength="180" required placeholder="Example: Replace damaged machine guard" /></div>
            <div class="field"><label>Hazard / finding</label><textarea name="hazardDescription" rows="4" maxlength="5000" required placeholder="Describe the condition that must be corrected."></textarea></div>
            <div class="form-grid">
              <div class="field"><label>Facility</label><select name="facilityId">${taskFacilityOptions()}</select></div>
              <div class="field"><label>Assigned to</label><select name="assignedToUserId">${correctiveAssigneeOptions()}</select></div>
              <div class="field"><label>Priority</label><select name="priority">${taskPriorityOptions()}</select></div>
              <div class="field"><label>Target date</label><input type="date" name="targetDate" /></div>
              <div class="field span-2"><label>Primary hierarchy-of-controls category</label><select name="controlType">${controlTypeOptions()}</select></div>
              <div class="field span-2"><label>Interim controls</label><textarea name="interimControls" rows="3" maxlength="5000" placeholder="What protects people until the permanent correction is complete?"></textarea></div>
            </div>
            <div class="alert info">The corrective action creates a synchronized work item for ownership, reminders, due dates, and escalation. Verification and closure remain in the corrective-action record.</div>
          </div>
          <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Create corrective action</button></div>
        </form>
      </div></div>`;
  }

  if (state.modal.type === 'corrective-detail') {
    const detail = state.modal.detail;
    const a = detail.correctiveAction;
    const manage = can('corrective.manage');
    const work = manage || (can('corrective.work') && a.assignedToUserId === state.me.user.id);
    const verify = can('corrective.verify');
    const recurrence = detail.recurrence || { count: 0, related: [] };
    const costDollars = a.costCents == null ? '' : (a.costCents / 100).toFixed(2);
    return `
      <div class="modal-backdrop"><div class="modal task-modal task-detail-modal corrective-modal">
        <div class="modal-head"><div><h3>${escapeHtml(a.publicId)} · ${escapeHtml(a.title)}</h3><div class="task-detail-badges">${taskPriorityBadge(a.priority)}${correctiveStatusBadge(a.status, a.overdue)}${a.reportPublicId ? `<span class="badge">${escapeHtml(a.reportPublicId)}</span>` : ''}</div></div><button class="close-btn" data-close-modal>×</button></div>
        <div class="modal-body">
          <div id="modal-error"></div>
          <div class="workflow-next-callout"><span>Next step</span><strong>${escapeHtml(safetyWorkNextStep('CORRECTIVE', a.status, a))}</strong></div>
          ${detail.report ? `<div class="alert info"><strong>Source safety report:</strong> ${escapeHtml(detail.report.publicId)} · ${escapeHtml(REPORT_TYPE_LABELS[detail.report.reportType] || detail.report.reportType)} <button type="button" class="ghost" data-open-corrective-report="${escapeHtml(detail.report.id)}">Open report</button></div>` : ''}
          ${recurrence.count ? `<div class="alert warning"><strong>Recurring hazard signal:</strong> ${recurrence.count} other report${recurrence.count === 1 ? '' : 's'} with the same normalized equipment/location signature were submitted in the last 365 days.</div>` : ''}

          ${work ? `<form id="corrective-edit-form">
            ${manage ? `<div class="field"><label>Title</label><input name="title" maxlength="180" value="${escapeHtml(a.title)}" required /></div><div class="field"><label>Hazard / finding</label><textarea name="hazardDescription" rows="4" maxlength="5000">${escapeHtml(a.hazardDescription)}</textarea></div><div class="field"><label>Root cause</label><textarea name="rootCause" rows="3" maxlength="5000" placeholder="What allowed this condition to exist or recur?">${escapeHtml(a.rootCause)}</textarea></div>` : `<div class="task-description">${escapeHtml(a.hazardDescription)}</div>`}
            <div class="field"><label>Interim controls</label><textarea name="interimControls" rows="3" maxlength="5000">${escapeHtml(a.interimControls)}</textarea></div>
            <div class="form-grid">
              <div class="field"><label>Hierarchy of controls</label><select name="controlType">${controlTypeOptions(a.controlType)}</select></div>
              <div class="field"><label>Implementation date</label><input type="date" name="implementationDate" value="${escapeHtml(a.implementationDate || '')}" /></div>
              ${manage ? `<div class="field"><label>Priority</label><select name="priority">${taskPriorityOptions(a.priority)}</select></div><div class="field"><label>Assigned to</label><select name="assignedToUserId">${correctiveAssigneeOptions(a.assignedToUserId || '')}</select></div><div class="field"><label>Target date</label><input type="date" name="targetDate" value="${escapeHtml(a.targetDate || '')}" /></div><div class="field"><label>Cost</label><input type="number" min="0" step="0.01" name="costDollars" value="${escapeHtml(costDollars)}" placeholder="0.00" /></div>` : ''}
              <div class="field span-2"><label>Permanent corrective action</label><textarea name="permanentAction" rows="4" maxlength="5000" placeholder="Describe what was permanently changed.">${escapeHtml(a.permanentAction)}</textarea></div>
              ${manage ? `<div class="field span-2"><label>Verification notes</label><textarea name="verificationNotes" rows="3" maxlength="5000">${escapeHtml(a.verificationNotes)}</textarea></div><div class="field"><label><input type="checkbox" name="reinspectionRequired" ${a.reinspectionRequired ? 'checked' : ''}/> Reinspection required</label></div><div class="field"><label>Reinspection due</label><input type="date" name="reinspectionDueDate" value="${escapeHtml(a.reinspectionDueDate || '')}" /></div><div class="field"><label>Reinspection result</label><select name="reinspectionResult">${reinspectionOptions(a.reinspectionResult)}</select></div>` : ''}
              <div class="field"><label>Status</label><select name="status">${correctiveStatusOptions(a.status, verify)}</select></div>
            </div>
            <div class="alert info">Submitting <strong>Ready for verification</strong> requires a permanent corrective action and at least one evidence file. Only authorized safety roles can verify or close the action.</div>
            <button class="primary" type="submit">Save corrective action</button>
          </form>` : `
            <div class="task-summary-grid">
              <div><span>Facility</span><strong>${escapeHtml(a.facilityName || 'Organization-wide')}</strong></div><div><span>Assigned to</span><strong>${escapeHtml(a.assignedToName || 'Unassigned')}</strong></div>
              <div><span>Control</span><strong>${escapeHtml(CONTROL_TYPE_LABELS[a.controlType] || a.controlType)}</strong></div><div><span>Target</span><strong>${a.targetDate ? escapeHtml(formatDate(a.targetDate)) : 'No target date'}</strong></div>
              <div><span>Reinspection</span><strong>${escapeHtml(REINSPECTION_LABELS[a.reinspectionResult] || a.reinspectionResult)}</strong></div><div><span>Verified</span><strong>${a.verifiedAt ? escapeHtml(formatDate(a.verifiedAt, true)) : 'Not verified'}</strong></div>
            </div><div class="task-description">${escapeHtml(a.hazardDescription)}</div>${a.permanentAction ? `<div class="report-note"><span>Permanent action</span><p>${escapeHtml(a.permanentAction)}</p></div>` : ''}`}

          <div class="task-section">
            <h4>Corrective-action evidence</h4>
            ${(detail.attachments || []).length ? `<div class="attachment-list">${detail.attachments.map((e) => `<a class="attachment-item" href="${escapeHtml(e.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(e.fileName)}</strong><span>${escapeHtml(e.evidenceStage)} · ${Math.max(1, Math.round(e.sizeBytes / 1024))} KB</span></a>`).join('')}</div>` : '<div class="empty compact">No corrective-action evidence yet.</div>'}
            ${work ? `<form id="corrective-evidence-form" class="inline-upload"><select name="evidenceStage"><option value="INTERIM">Interim control</option><option value="IMPLEMENTATION" selected>Implementation</option><option value="VERIFICATION">Verification</option><option value="REINSPECTION">Reinspection</option></select><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" required /><button class="secondary" type="submit">Add evidence</button></form>` : ''}
          </div>

          ${recurrence.related?.length ? `<div class="task-section"><h4>Related recurring reports</h4><div class="task-list">${recurrence.related.map((r) => `<button class="task-row" data-open-report="${escapeHtml(r.id)}"><div class="task-row-main"><strong>${escapeHtml(r.publicId)}</strong><span>${escapeHtml(r.equipmentText || r.locationText || r.facilityName || 'Related report')} · ${escapeHtml(formatDate(r.submittedAt, true))}</span></div><div class="task-row-meta">${reportRiskBadge(r.riskLevel)}${reportStatusBadge(r.status)}</div></button>`).join('')}</div></div>` : ''}

          <div class="task-section"><h4>History</h4><div class="timeline">${(detail.events || []).map((e) => `<div class="timeline-item"><span></span><div><strong>${escapeHtml(correctiveEventLabel(e.eventType))}</strong><p>${escapeHtml(e.userName || 'System')} · ${escapeHtml(formatDate(e.createdAt, true))}</p></div></div>`).join('')}</div></div>
        </div>
        <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div>
      </div></div>`;
  }

  if (state.modal.type === 'task-create') {
    return `
      <div class="modal-backdrop"><div class="modal task-modal">
        <div class="modal-head"><div><h3>Add other follow-up</h3><p class="muted">Only use this when the work does not belong to another safety record.</p></div><button class="close-btn" data-close-modal>×</button></div>
        <form id="task-create-form">
          <div class="modal-body">
            <div id="modal-error"></div>
            <div class="field"><label>Title</label><input name="title" maxlength="180" required placeholder="Example: Complete monthly fire extinguisher inspection" /></div>
            <div class="field"><label>Description</label><textarea name="description" rows="4" maxlength="5000" placeholder="What needs to be completed, checked, or documented?"></textarea></div>
            <div class="form-grid">
              <div class="field"><label>Category</label><select name="category">${taskCategoryOptions()}</select></div>
              <div class="field"><label>Priority</label><select name="priority">${taskPriorityOptions()}</select></div>
              <div class="field"><label>Facility</label><select name="facilityId">${taskFacilityOptions()}</select></div>
              <div class="field"><label>Assigned to</label><select name="assignedToUserId">${taskAssigneeOptions()}</select></div>
              <div class="field"><label>Due date</label><input type="date" name="dueDate" /></div>
            </div>
            <div class="alert info">A due date automatically schedules due-soon, due-day, and overdue-escalation records. Delivery requires a configured notification provider. Until then, due dates and escalation records are still tracked here.</div>
          </div>
          <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">Add follow-up</button></div>
        </form>
      </div></div>`;
  }

  if (state.modal.type === 'task-detail') {
    const detail = state.modal.detail;
    const t = detail.task;
    const linkedCorrective = detail.linkedCorrectiveAction;
    const linkedCompliance = detail.linkedComplianceInstance;
    const linkedCertification = detail.linkedCertification;
    const linkedDocument = detail.linkedDocument;
    const linkedInspection = detail.linkedInspection;
    const linkedIncident = detail.linkedIncident;
    const controlled = linkedCorrective || linkedCompliance || linkedCertification || linkedDocument || linkedInspection || linkedIncident;
    const canManage = can('tasks.manage') && !controlled;
    const assigneeCanChange = !controlled && can('tasks.complete') && t.assignedToUserId === state.me.user.id && !['COMPLETED','VERIFIED','CANCELLED'].includes(t.status);
    const canChangeStatus = canManage || assigneeCanChange;
    return `
      <div class="modal-backdrop"><div class="modal task-modal task-detail-modal">
        <div class="modal-head"><div><h3>${escapeHtml(t.title)}</h3><div class="task-detail-badges">${taskPriorityBadge(t.priority)}${taskStatusBadge(t.status, t.overdue)}</div></div><button class="close-btn" data-close-modal>×</button></div>
        <div class="modal-body">
          <div id="modal-error"></div>
          ${linkedCorrective ? `<div class="alert info">This work item is controlled by corrective action <strong>${escapeHtml(linkedCorrective.publicId)}</strong>. Update the corrective action so evidence, verification, reinspection, and task status remain synchronized. <button type="button" class="ghost" data-open-task-corrective="${escapeHtml(linkedCorrective.id)}">Open corrective action</button></div>` : ''}
          ${linkedCompliance ? `<div class="alert info">This work item is controlled by compliance item <strong>${escapeHtml(linkedCompliance.citation)}</strong>. Evidence, completion, and verification are managed from the Compliance workspace. <button type="button" class="ghost" data-open-task-compliance="${escapeHtml(linkedCompliance.id)}">Open compliance item</button></div>` : ''}
          ${linkedCertification ? `<div class="alert info">This work item is controlled by certification <strong>${escapeHtml(linkedCertification.title)}</strong>. Renewal evidence, expiration, and status are managed from Training & qualifications. <button type="button" class="ghost" data-open-task-certification="${escapeHtml(linkedCertification.id)}">Open certification</button></div>` : ''}
          ${linkedDocument ? `<div class="alert info">This work item is controlled by <strong>${escapeHtml(linkedDocument.documentNumber || linkedDocument.title)}</strong> ${linkedDocument.sourceType === 'ACKNOWLEDGMENT' ? `version ${linkedDocument.versionNumber} acknowledgment` : 'periodic review'}. Complete it from Documents & SOPs so the controlled history stays synchronized. <button type="button" class="ghost" data-open-task-document="${escapeHtml(linkedDocument.id)}">Open document</button></div>` : ''}
          ${linkedInspection ? `<div class="alert info">This work item is controlled by inspection <strong>${escapeHtml(linkedInspection.title)}</strong>. Complete it from Inspections & audits so checklist responses, evidence, findings, and verification remain synchronized. <button type="button" class="ghost" data-open-task-inspection="${escapeHtml(linkedInspection.id)}">Open inspection</button></div>` : ''}
          ${linkedIncident ? `<div class="alert info">This work item is controlled by incident <strong>${escapeHtml(linkedIncident.publicId)}</strong>. Update it from Incidents & OSHA logs so investigation, recordability, severe-event review, and task state remain synchronized. <button type="button" class="ghost" data-open-task-incident="${escapeHtml(linkedIncident.id)}">Open incident</button></div>` : ''}
          ${canManage ? `
            <form id="task-edit-form">
              <div class="field"><label>Title</label><input name="title" maxlength="180" value="${escapeHtml(t.title)}" required /></div>
              <div class="field"><label>Description</label><textarea name="description" rows="4" maxlength="5000">${escapeHtml(t.description || '')}</textarea></div>
              <div class="form-grid">
                <div class="field"><label>Category</label><select name="category">${taskCategoryOptions(t.category)}</select></div>
                <div class="field"><label>Priority</label><select name="priority">${taskPriorityOptions(t.priority)}</select></div>
                <div class="field"><label>Facility</label><select name="facilityId">${taskFacilityOptions(t.facilityId || '')}</select></div>
                <div class="field"><label>Assigned to</label><select name="assignedToUserId">${taskAssigneeOptions(t.assignedToUserId || '')}</select></div>
                <div class="field"><label>Due date</label><input type="date" name="dueDate" value="${escapeHtml(t.dueDate || '')}" /></div>
              </div>
              <button class="secondary" type="submit">Save task details</button>
            </form>
          ` : `
            <div class="task-summary-grid">
              <div><span>Category</span><strong>${escapeHtml(TASK_CATEGORY_LABELS[t.category] || t.category)}</strong></div>
              <div><span>Facility</span><strong>${escapeHtml(t.facilityName || 'Organization-wide')}</strong></div>
              <div><span>Assigned to</span><strong>${escapeHtml(t.assignedToName || 'Unassigned')}</strong></div>
              <div><span>Due date</span><strong>${t.dueDate ? escapeHtml(formatDate(t.dueDate)) : 'No due date'}</strong></div>
            </div>
            ${t.description ? `<div class="task-description">${escapeHtml(t.description)}</div>` : ''}
          `}

          ${canChangeStatus ? `
            <div class="task-section">
              <h4>Status</h4>
              <form id="task-status-form" class="inline-form">
                <select name="status">${taskStatusOptions(t.status)}</select>
                <button class="primary" type="submit">Update status</button>
              </form>
            </div>
          ` : ''}

          <div class="task-section">
            <h4>Comments</h4>
            ${(detail.comments || []).length ? `<div class="comments">${detail.comments.map((c) => `<div class="comment"><div><strong>${escapeHtml(c.userName)}</strong><time>${escapeHtml(formatDate(c.createdAt, true))}</time></div><p>${escapeHtml(c.body)}</p></div>`).join('')}</div>` : '<div class="empty compact">No comments yet.</div>'}
            ${can('tasks.comment') ? `<form id="task-comment-form" class="comment-form"><textarea name="body" rows="3" maxlength="4000" placeholder="Add a work note or handoff comment" required></textarea><button class="secondary" type="submit">Add comment</button></form>` : ''}
          </div>

          <div class="task-section">
            <h4>History</h4>
            <div class="timeline">${(detail.events || []).map((e) => `<div class="timeline-item"><span></span><div><strong>${escapeHtml(taskEventLabel(e.eventType))}</strong><p>${escapeHtml(e.userName)} · ${escapeHtml(formatDate(e.createdAt, true))}</p></div></div>`).join('')}</div>
          </div>
        </div>
        <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Close</button></div>
      </div></div>`;
  }
  if (state.modal.type === 'facility') {
    const f = state.modal.facility || {};
    return `
      <div class="modal-backdrop"><div class="modal">
        <div class="modal-head"><h3>${f.id ? 'Edit facility' : 'Add facility'}</h3><button class="close-btn" data-close-modal>×</button></div>
        <form id="facility-form">
          <div class="modal-body">
            <div id="modal-error"></div>
            <div class="form-grid">
              <div class="field span-2"><label>Facility name</label><input name="name" value="${escapeHtml(f.name || '')}" required /></div>
              <div class="field"><label>Internal code</label><input name="code" spellcheck="false" value="${escapeHtml(f.code || '')}" /></div>
              <div class="field"><label>Country</label><input name="country" value="${escapeHtml(f.country || 'US')}" maxlength="2" /></div>
              <div class="field span-2"><label>Street address</label><input name="addressLine1" value="${escapeHtml(f.address_line1 || '')}" /></div>
              <div class="field"><label>City</label><input name="city" value="${escapeHtml(f.city || '')}" /></div>
              <div class="field"><label>State / region</label><input name="state" spellcheck="false" value="${escapeHtml(f.state || '')}" /></div>
              <div class="field"><label>Postal code</label><input name="postalCode" spellcheck="false" value="${escapeHtml(f.postal_code || '')}" /></div>
              ${f.id ? `<div class="field"><label><input type="checkbox" name="active" ${f.active ? 'checked' : ''}/> Active facility</label></div>` : ''}
            </div>
          </div>
          <div class="modal-foot"><button type="button" class="secondary" data-close-modal>Cancel</button><button class="primary" type="submit">${f.id ? 'Save' : 'Create facility'}</button></div>
        </form>
      </div></div>`;
  }

  return '';
}


function notificationStatusBadge(status) {
  const cls = status === 'DELIVERED' || status === 'SUCCEEDED' ? 'green'
    : status === 'FAILED' || status === 'DEAD_LETTER' ? 'red'
      : status === 'PARTIAL' ? 'amber' : '';
  const label = String(status || 'UNKNOWN').replaceAll('_', ' ').toLowerCase().replace(/^./, (m) => m.toUpperCase());
  return `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
}

function renderNotificationsAutomation() {
  const data = state.data.notifications;
  if (!data) return shell('<div class="loading"><div class="spinner"></div></div>');
  const settings = data.settings || {};
  const counts = data.counts || {};
  const providers = data.providers || {};
  const history = data.history || [];
  const runs = data.runs || [];
  const editable = can('notifications.manage');
  const roles = [
    ['OWNER','Organization Owner'], ['ADMIN','Corporate Administrator'], ['EHS_ADMIN','EHS Administrator'],
    ['SAFETY_MANAGER','Facility Safety Manager'], ['SUPERVISOR','Supervisor']
  ];
  const providerCard = (label, provider) => `<div class="stat-card"><div class="label">${escapeHtml(label)}</div><div class="value" style="font-size:1.15rem">${provider?.configured ? '<span class="badge green">Configured</span>' : '<span class="badge amber">Not configured</span>'}</div><div class="sub">${escapeHtml(provider?.provider || 'Provider')}</div></div>`;
  shell(`
    <div class="page-head">
      <div><h2>Notifications & automation</h2><p>Scheduled work generation, task reminders, delivery retries, failure handling, and delivery evidence for this organization.</p></div>
      <div class="page-actions">${editable ? '<button class="primary" id="notifications-run-now">Run automation now</button>' : ''}</div>
    </div>

    <div class="cards task-stats">
      <div class="stat-card"><div class="label">Queued</div><div class="value">${Number(counts.queued || 0)}</div><div class="sub">Pending or currently processing</div></div>
      <div class="stat-card"><div class="label">Delivered · 7 days</div><div class="value">${Number(counts.delivered7d || 0)}</div><div class="sub">Confirmed provider deliveries</div></div>
      <div class="stat-card"><div class="label">Retrying</div><div class="value ${counts.failed ? 'danger-text' : ''}">${Number(counts.failed || 0)}</div><div class="sub">Failed but still eligible for retry</div></div>
      <div class="stat-card"><div class="label">Dead letter</div><div class="value ${counts.deadLetter ? 'danger-text' : ''}">${Number(counts.deadLetter || 0)}</div><div class="sub">Requires configuration or manual retry</div></div>
    </div>

    <div class="cards task-stats">
      ${providerCard('Email provider', providers.email)}
      ${providerCard('SMS architecture', providers.sms)}
      ${providerCard('Push architecture', providers.push)}
    </div>

    <section class="panel">
      <div class="panel-head"><div><h3>Delivery policy</h3><p>Controls which scheduled task events create notifications and how failed deliveries retry.</p></div></div>
      <form id="notification-settings-form">
        <div class="form-grid">
          <div class="field"><label><input type="checkbox" name="emailEnabled" ${settings.emailEnabled ? 'checked' : ''} ${editable ? '' : 'disabled'} /> Email delivery</label><small>Requires the configured email provider shown above.</small></div>
          <div class="field"><label><input type="checkbox" name="smsEnabled" ${settings.smsEnabled ? 'checked' : ''} ${editable ? '' : 'disabled'} /> SMS delivery</label><small>Uses verified SMS endpoints and the optional webhook provider.</small></div>
          <div class="field"><label><input type="checkbox" name="pushEnabled" ${settings.pushEnabled ? 'checked' : ''} ${editable ? '' : 'disabled'} /> Push delivery</label><small>Uses verified push endpoints and the optional webhook provider.</small></div>
          <div class="field"><label><input type="checkbox" name="dueSoonEnabled" ${settings.dueSoonEnabled ? 'checked' : ''} ${editable ? '' : 'disabled'} /> Due-soon reminders</label></div>
          <div class="field"><label><input type="checkbox" name="dueTodayEnabled" ${settings.dueTodayEnabled ? 'checked' : ''} ${editable ? '' : 'disabled'} /> Due-today reminders</label></div>
          <div class="field"><label><input type="checkbox" name="overdueEscalationEnabled" ${settings.overdueEscalationEnabled ? 'checked' : ''} ${editable ? '' : 'disabled'} /> Overdue escalations</label></div>
          <div class="field"><label>Maximum delivery attempts</label><input name="maxAttempts" type="number" min="1" max="10" value="${Number(settings.maxAttempts || 5)}" ${editable ? '' : 'disabled'} /></div>
          <div class="field"><label>Base retry delay · minutes</label><input name="retryBaseMinutes" type="number" min="1" max="1440" value="${Number(settings.retryBaseMinutes || 15)}" ${editable ? '' : 'disabled'} /><small>Retries back off exponentially, capped at 24 hours.</small></div>
          <div class="field span-2"><label>Overdue escalation roles</label><div class="role-check-grid">${roles.map(([value,label]) => `<label><input type="checkbox" name="escalationRole" value="${value}" ${(settings.escalationRoles || []).includes(value) ? 'checked' : ''} ${editable ? '' : 'disabled'} /> ${escapeHtml(label)}</label>`).join('')}</div></div>
        </div>
        ${editable ? '<div class="panel-actions"><button class="primary" type="submit">Save delivery policy</button></div>' : ''}
      </form>
    </section>

    <section class="panel">
      <div class="panel-head"><div><h3>Recent delivery history</h3><p>Each notification stays within its organization and keeps delivery-attempt evidence.</p></div></div>
      ${history.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Status</th><th>Channel</th><th>Recipient</th><th>Notification</th><th>Attempts</th><th>Created</th><th></th></tr></thead><tbody>${history.map((row) => `<tr><td>${notificationStatusBadge(row.status)}</td><td>${escapeHtml(row.channel)}</td><td><strong>${escapeHtml(row.recipientName || row.recipientAddress)}</strong><br><small>${escapeHtml(row.recipientAddress)}</small></td><td><strong>${escapeHtml(row.subject || row.notificationType)}</strong>${row.lastError ? `<br><small class="danger-text">${escapeHtml(row.lastError)}</small>` : ''}</td><td>${Number(row.attemptCount || 0)} / ${Number(row.maxAttempts || 0)}</td><td>${escapeHtml(formatDate(row.createdAt, true))}</td><td>${editable && ['FAILED','DEAD_LETTER'].includes(row.status) ? `<button class="secondary compact" data-retry-notification="${escapeHtml(row.id)}">Retry</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty compact">No notifications have been queued yet.</div>'}
    </section>

    <section class="panel">
      <div class="panel-head"><div><h3>Automation runs</h3><p>Scheduled and authorized manual runs use the same automation workflow and audit history.</p></div></div>
      ${runs.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Status</th><th>Trigger</th><th>Generated</th><th>Reminders</th><th>Delivery</th><th>Started</th></tr></thead><tbody>${runs.map((run) => `<tr><td>${notificationStatusBadge(run.status)}${run.errorMessage ? `<br><small class="danger-text">${escapeHtml(run.errorMessage)}</small>` : ''}</td><td>${escapeHtml(run.triggerType)}</td><td>Compliance ${run.complianceCreated}<br>Training ${run.trainingCreated}<br>Inspections ${run.inspectionsCreated}</td><td>${run.remindersProcessed} processed<br>${run.notificationsQueued} queued</td><td>${run.deliveriesSucceeded} delivered<br>${run.deliveriesFailed} failed</td><td>${escapeHtml(formatDate(run.startedAt, true))}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty compact">No automation run has executed yet.</div>'}
    </section>
  `);

  document.querySelector('#notification-settings-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!editable) return;
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    const fd = new FormData(form);
    try {
      await api('/api/notifications/settings', { method:'PATCH', body:JSON.stringify({
        emailEnabled: fd.has('emailEnabled'), smsEnabled: fd.has('smsEnabled'), pushEnabled: fd.has('pushEnabled'),
        dueSoonEnabled: fd.has('dueSoonEnabled'), dueTodayEnabled: fd.has('dueTodayEnabled'), overdueEscalationEnabled: fd.has('overdueEscalationEnabled'),
        escalationRoles: fd.getAll('escalationRole'), maxAttempts:Number(fd.get('maxAttempts')), retryBaseMinutes:Number(fd.get('retryBaseMinutes'))
      }) });
      state.data.notifications = await api('/api/notifications');
      state.flash = { type:'success', message:'Notification policy saved.' };
      render();
    } catch (err) { state.flash = { type:'error', message:err.message }; render(); }
  });

  document.querySelector('#notifications-run-now')?.addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    try {
      const result = await api('/api/notifications/run', { method:'POST' });
      state.data.notifications = await api('/api/notifications');
      state.flash = { type: result.result?.status === 'FAILED' ? 'error' : 'success', message:`Automation run ${String(result.result?.status || 'completed').toLowerCase()}.` };
      render();
    } catch (err) { state.flash = { type:'error', message:err.message }; render(); }
  });

  document.querySelectorAll('[data-retry-notification]').forEach((button) => button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await api(`/api/notifications/${encodeURIComponent(button.dataset.retryNotification)}/retry`, { method:'POST' });
      state.data.notifications = await api('/api/notifications');
      state.flash = { type:'success', message:'Notification returned to the delivery queue.' };
      render();
    } catch (err) { state.flash = { type:'error', message:err.message }; render(); }
  }));
}


offlineClient.init();
window.addEventListener('popstate', () => {
  if (!state.me?.authenticated) return;
  if (hasUnsavedWork(state.modal)) {
    history.pushState({ page: state.page }, '', pageUrl(state.page));
    closeModal();
    return;
  }
  const take = trainingFromUrl();
  loadPage(requestedPageFromUrl(), { historyMode: 'none' }).then(() => (take ? openTrainingAssignment(take, { push: false }) : undefined)).catch((err) => setFlash('error', err.message));
});

window.addEventListener('safety-offline-synced', () => { if (state.me && state.page && !hasUnsavedWork(state.modal) && !state.taking) loadPage(state.page).catch(() => {}); });
boot();
