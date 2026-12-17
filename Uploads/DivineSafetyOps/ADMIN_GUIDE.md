# Safety Platform 1.0 — Administrator Guide

## Purpose

This guide covers the minimum operational path for an organization owner, administrator, EHS administrator, or safety manager to configure and operate Safety Platform 1.0. It is not legal advice and does not replace qualified EHS, privacy, security, or regulatory review.

## Initial organization setup

1. Create the organization owner account and configure facilities.
2. Add your employees, or connect your HR system or a shared spreadsheet. Choose who each one reports to and give the least-privileged role appropriate to their job. See **People** and **Employee sync** below.
3. Configure facility compliance profiles, including NAICS, employee count, and applicable operational attributes.
4. Review the regulatory library and applicability decisions; do not treat automated applicability signals as legal determinations.
5. Configure training, controlled documents, inspection templates, emergency plans, chemicals/SDS, JSA templates, permits, and environmental/DOT obligations as applicable.
6. Configure MFA/security policy, retention, enterprise integrations, notification provider, and production secrets.
7. Complete the Production Operations & Security Validation controls before external pilot use.

## Daily administration

Use the Dashboard and workspaces to review safety reports, corrective actions, compliance items, training assignments, inspections, incidents, permits, environmental obligations, and overdue tasks. Verify closed-loop work rather than merely changing status values.

Evidence uploaded to the platform should be job-relevant and appropriate for the organization's data-retention policy. Restricted occupational-health/medical records should remain in authorized restricted systems/workflows.

## Notifications and automation

The Notifications & automation workspace shows queued, delivered, failed, and dead-letter notification history plus scheduled automation runs. Production email/SMS/push behavior depends on the deployed provider configuration. Failed items should be investigated rather than repeatedly retried without understanding the cause.

## Offline field use

Install the PWA on supported devices where appropriate. Existing corrective actions, inspections, JSA/permit field work, and supported evidence uploads can queue offline. Reconnect synchronization uses idempotency receipts and revision conflict protection; conflicts require human review rather than silent overwrite.

## Security and production operations

Use Security & retention to record production readiness, security validation evidence, incidents, recovery exercises, retention policy, legal holds, and backup/restore manifests. Never mark an external validation PASS unless the evidence actually exists.

## Pilot and 1.0 acceptance

1. Create the manufacturer pilot in **Pilot readiness**.
2. Initialize the live pilot profile in **Pilot operations** and complete the go-live checklist.
3. Capture manufacturer feedback and convert material defects into controlled triage/tasks.
4. Open **1.0 acceptance** and initialize the acceptance run.
5. Complete all HUMAN/EVIDENCE scenarios with a real tester name and evidence notes.
6. Record production validation evidence in Security & retention for AUTO scenarios.
7. Resolve HIGH/CRITICAL pilot triage and SEV1/SEV2 operational incidents.
8. Record manufacturer EHS and platform-owner sign-offs.
9. Export the acceptance CSV for the release record.
10. Freeze Safety Platform 1.0 only after the acceptance run reaches ACCEPTED.

## Regulatory content

The regulatory library provides sourced, versioned references and applicability-review support. It is not an automatic legal conclusion engine. State Plan overlays, facility facts, exemptions, interpretations, and later rule changes require qualified review.

## People

**People & Training → People** lists everyone, with or without a login.

**Add employee.** First name, last name, and who they report to are required. Managers can report to another manager; choose **Nobody** only for the top of the company. **Team chart** shows the result.

- **Location** is both where someone works and what they see in the app. Company-wide roles, such as Corporate Administrator or Auditor, see every location. **Several locations** is for people who work at more than one.
- **Job type**, **Department**, and **Equipment** are lists. Whoever may change them can choose **Add a new one** right in the form, or open **Lists** to rename and remove entries.
- **Other equipment they use** is for what one person uses besides what comes with their job. It is picked from the same equipment list, and they are assigned its training. Equipment added here joins the list for everyone; say who else uses it and which training it has under **Lists**.
- **Last day.** Access ends when that date begins, in your company's time zone. The person comes off the list, unfinished training is closed, and the people who reported to them move up to the next manager. Finished training and certificates are kept. Turn on **Show people who left** to bring someone back.
- **First sign-in**, for people with a work email:
  - *Temporary password* makes their login right away. They do not have to accept anything. Give them the password; they choose their own when they first sign in.
  - *Invitation link* waits until they accept. Use this when the email address already has an account with another organization.
  - *No login yet* keeps them on the list. They can still take in-person training with a sign-in code.

**New password** replaces a lost password. **Create logins** appears when people on the list have a work email but no login, for example after a sync. It gives you a file with a temporary password for each.

**Employee IDs.** **Employee ID** is the ID from your HR system. It is optional and can be added or changed at any time. Until it is filled in, the app shows its own number, such as `SO-00012`, which is stored separately. If the ID you enter is on someone else, the app says who and offers to move it. Training records belong to the person's record, not to the ID, so moving an ID does not move training.

**A new name or email.** Edit the employee's record. Administrators can also change the **Sign-in email** there; the password and all records stay. Earlier names and addresses are remembered, so the sync and the sign-in code still recognize the person by them.

**The same person twice.** Open the extra record and choose **Join this record into another one**. This cannot be undone. It is refused when the two have different HR employee IDs.

**View as.** Owners and administrators can open the app as someone else. Training works exactly as it does for that person: everything has to be read or watched, and quizzes are graded with the same rules and passing score. Nothing is recorded and each use is written to the audit log. You can view people whose role allows the same as yours or less.

**Role rules.** Under **People → Role rules**, administrators say which role imported employees get, so nobody has to be changed one by one. A rule has a role and what has to be true: somebody reports to them, their job type, department, or location, or several of these together. The first rule that fits, from the top, decides; move a rule up to give it priority. If none fits, they are an Employee.

- The rules are used at every import and sync, for the people in it and whoever they report to, and when an administrator adds or changes an employee. The preview of an import shows the roles, and so does the import history. A rollback takes them back.
- **Use for current employees** shows who would get another role, then changes them.
- You can still choose a role by hand on an employee's record. It stays, whatever the rules say, until you set it to **Automatic** again. The organization owner is never changed.
- People without a login keep the role for when they get one. A role that looks after the whole company sees every location; the others see their own.

**Spelling.** The app checks the spelling of every free text field, names included, in any browser, on pages that need a sign-in and on public ones such as safety reports and training sign-in. Misspelled words get a red line that stays when you go on to the next field. Click the word for suggestions, or choose **Ignore**, which only counts on that device. There is no word list to look after: trade words made of other words, such as tagout or jobsite, are recognized. Emails, IDs, codes, and web addresses are not checked.

## Importing a file

Employees are imported on **People → Import a file**. Departments, job types, and equipment each have **Import a file** next to their list under **Settings → Lists**. CSV and Excel files up to 15 MB and 20,000 rows work.

1. Choose the file. The columns can have any names and be in any order.
2. Under **Match the columns**, say which column is what. Examples from the file help. Your choices are remembered for everyone in your organization, by column name, so the next file is matched already. If the file has no column names, turn off **The first row has the column names**; then the position of the columns is remembered.
3. Look over what changes, then import. Nothing is saved before that. For employees, you can settle the rows under **to review** now, or import and do it later under **Employees to review**. **Leave out** next to anybody in the list keeps that row out of this import.

- Importing adds and updates. It never removes anybody or anything that is not in the file, and importing the same file twice changes nothing.
- **Equipment** can come with the department and job type that use it and the training that goes with it. Use one row per combination, or several values in a cell with semicolons between them. Departments and job types that are not on your lists yet are added. Training has to exist already. Training that is for everyone is not limited by an import.
- **Employees** are matched the same way as in a sync, described below. Rows that are not certain, or cannot be used, go to **Employees to review**.
- Every import is in the **Import history** and can be rolled back. See below.

## Employee sync

**People → Employee sync** keeps the list up to date from one or more sources. Owners and administrators can set it up.

| Source | What IT provides |
| --- | --- |
| Spreadsheet, shared link | A link that opens for anyone who has it: Google Sheets, OneDrive, SharePoint, Dropbox, or any https address of an Excel or CSV file |
| Spreadsheet in SharePoint or OneDrive, private | The link, and a Microsoft Entra app with the application permission `Files.Read.All` (or `Sites.Selected`) |
| Spreadsheet in Google Drive, private | The link shared with a Google service account, and that account's key file |
| Spreadsheet at another web address | An https address that returns the file, such as a company file server, Box, Amazon S3, or Azure, and its password, token, or key if it has one |
| BambooHR, Rippling, HiBob, Okta, Microsoft Entra ID | An API key, token, or app |
| Another HR system | A report address that returns CSV, Excel, or JSON. Workday, ADP, UKG, Paylocity, Paycom, and Dayforce can provide one, or can schedule a report to a shared spreadsheet |

**Where the spreadsheet is kept** is a setting. Choose the place when you add the source, and change it later under **Edit**: another link, another service, or a protected web address. Everyone stays matched. A saved password or key is not sent to a new address; enter it again. The app can only read places that open over the internet with https. A drive inside your network has to be copied or synced to one of the places above first.

1. Save the employee list, or your HR system's scheduled export, in the place you chose, with the column headings in the first row. **Download a template** gives you a file with the right ones.
2. Open **People → Employee sync**, choose **Add a source**, pick the place, and paste the link.
3. Choose **Check**, look over the changes, settle what needs a person now if you like, then **Save and sync**.

After that it syncs by itself, as often as you chose. **Sync now** runs it right away. **Preview changes** shows first what a sync would do, and lets you settle entries before it runs.

Common column headings are recognized; open **Columns** to match the others. Useful columns are employee ID, first, middle and last name, work email, job type, department, location, who they report to, start date, and last day. **Include employee ID and start date**: they are what tells people with the same name apart, and what proves that a new name belongs to the same person. An empty cell leaves what is already in the app.

### How people are matched

An entry is matched by itself only when the signs agree:

| The entry has | Result |
| --- | --- |
| The same employee ID, and the same full name or a matching email | Matched |
| The same employee ID and start date, from the same source as before, with a new name and email | Matched |
| The same email and full name, or the same email and first name after a change of last name | Matched |
| The same full name and start date | Matched |
| Another middle name or initial, such as Employee B Test and Employee C Test, and neither the same ID nor the same email | Added as a new employee |
| A full name that matches and nothing else, or signs that contradict each other | **You decide** |
| Nothing in common with anyone | Added as a new employee |

### Employees to review

Entries from a sync or a file that need a person are on **People → Employees to review**, together with people who signed in with a code and could not be placed. A notice on **People** links there. Each entry shows what the list says next to the employees it could be, and why it is not certain.

- Correct what is wrong in the entry, such as a missing last name or an ID that Excel shortened.
- Choose **Same as …**, search for anybody else who is here, or choose **Someone new**. Then choose **Confirm**. It takes effect right away.
- Corrections are remembered. The next sync or file does not bring the mistake back, until the list says something else in that place.
- **Leave out** passes over an entry for as long as you choose: **Just this time** (it is back when the list is read again), **Until a day**, or **Always**. Under **Left out**, at the bottom of the page, you can change that at any time, or choose **Review again**. Nobody loses access because their entry is left out. If the list or the employee's record changes so that the entry certainly is somebody who is here, it is matched again by itself. An entry that you left out although it was clear who it is stays out.

The same choices are offered before an import or sync, in the popup that shows what changes. What you do not settle there waits on this page afterwards.

Until you decide, nothing about that entry or those people changes, and nobody is taken off the list because of it. The usual cases are people you added by hand before the first sync, a new last name and email at the same time in a list without start dates, and a new employee ID under a name you already have.

No automatic match can be right every time. A wrong ID in the HR list, an ID or email address given out again, or a wrong answer here can connect an entry to the wrong person. The employee's record shows which entry it is matched to. If that is wrong, choose **Wrong person?**: the training stays on the record, and the entry is added as a separate employee at the next sync. Every decision is in the audit log. If training was completed under the wrong name, reopen or waive that record and assign the training to the right person.

- Two rows with the same employee ID and different names, or the same name and nothing to tell them apart, are not used. Both are on **Employees to review**.
- With more than one source, the first one that gave someone an ID keeps it. Another system's own numbers are only used to recognize people in that system.
- A new work email does not change the address someone signs in with. The notes say so, and an administrator changes it when the person is ready.
- New people are added without a login. New job types and departments join your lists. A location has to exist under **Settings → Facilities** first; unknown ones are reported.
- Somebody is active from their start date until their last day. Before the start date they cannot sign in; the employee list shows when they start. Their required training is assigned right away, with the time to do it counted from the start date. Without a start date they are active right away. Access ends when the last day begins. The organization owner is never locked out.
- A status column in a spreadsheet or report is not used, so add a last day for people who left. The notes tell you if a file says that somebody is not active and has no last day. HR platforms that are connected directly still report accounts they switched off.
- **When someone is no longer on the list** can end their access too. If many people disappear at once, nobody is removed and you are told, because that is usually a broken export.
- The sync runs every hour, 6 hours, day, or week. A failed sync changes nobody and shows the reason.

Keys and passwords are stored encrypted and are never shown again. They are encrypted with the deployment's `MFA_ENCRYPTION_KEY`, so changing that key means entering them again.

## Import history and rollback

**People → Import history** lists every import and sync, newest first: when it ran, whether it was **Automatic** or who started it, the file or source, the totals, and the reason if it failed. It is also linked from **Employee sync**, **Employees to review**, and **Settings → Lists**. Syncs that changed nothing are hidden until you check **Show syncs that changed nothing**.

**See changes** shows everything one import changed, with each value before and after. Filter by kind of change, search for a name or a value, or download it as a CSV file. Decisions made on **Employees to review** are in the history too.

**Roll back** takes one import back. You first see what will happen.

- Employees, job types, departments, equipment, and training links that it changed go back to how they were. Employees it added are removed, and people it took off the list are back with their training.
- Anything somebody changed since then is kept, and the app tells you what. Employees who meanwhile got a login, finished training, or have work assigned stay too.
- If the changes came from a connected source, that source is paused, so the next sync does not make the same changes again. Correct the list, then choose **Resume** under **Employee sync**.
- A rollback cannot be undone, but you can import the same file again.
- Imports from before this feature show only their totals and cannot be rolled back.

Owners and administrators see everything. People who only manage the lists see the imports of equipment, departments, and job types.

## Training

Training programs are listed on **People & Training**. Choose **Create training**, or open one to change it. Titles must be unique. A new training is a draft while you build it, and becomes active when you save it: **Training is active** is already checked. Uncheck it to keep the draft. If you close a draft that has files, the app asks whether to turn it on. Required people are assigned once the training is active, has at least one file, and says who must take it.

**Training type.** Instructor-led, toolbox talk, and on-the-job training are in person: employees type their first and last name to sign, and people without a login can use a sign-in code. For the other types, employees sign by checking a box.

**Opening a training.** Employees go straight into it, from a task, their list, or a link, and see nothing but the training. Managers who open in-person training get the manager's view, with the sign-in code, progress, and approval; **Take this training** is there when it is assigned to them too.

**Files and quizzes.** Employees go through the list one page at a time, top to bottom. Each file has its acknowledgment at the bottom of the page. It can be checked only after the whole document has been on screen or the whole video has played. The last page is also where they sign.

- **Add files** takes several files at once, up to 250 MB each. File types are Training Document, Training Video, Procedure / SOP, Instructor Guide, and Other Supporting Document.
- PDF, Word, text, images, and MP4 or WebM video show right on the page. PowerPoint does not, so the app cannot check that it was read: save it as PDF, or mark it Instructor Guide.
- An Instructor Guide is visible to trainers only. Choose **Show to employees** to make it a step.
- **Add quiz** on a file puts the quiz on the next page after that file, and it moves with the file. **Add final quiz** makes one that stands on its own.
- Jumping to the end of a document or video does not count, and a video cannot be skipped ahead or sped up. The server checks this too, and progress is saved, so people can stop and continue later. This shows that everything was displayed; use a quiz to check that it was understood. Use H.264 MP4 for the widest browser support.

**Revisions.** Versions are numbered automatically. Use **New revision**, or add a file with the same name.

| Everyone must do this training again | Already completed | Partway through |
| --- | --- | --- |
| Checked | Assigned again. Their current certificate expires 7 days after the revision, unless it already expires sooner. | Must read the new revision; the old one is no longer shown |
| Unchecked | Nothing changes | Must read the new revision; the old one is no longer shown |

**Completion and certificate.** Set the days to finish, the repeat interval (which also sets when certificates expire), whether proof must be attached, and whether passing the quizzes is enough or a person has to approve. Without a quiz, a person always approves. A passed quiz does not replace a hands-on evaluation: choose **Wait for a person to approve** for programs that need one, such as powered industrial trucks. Completion and certificate times are recorded automatically and cannot be edited.

**Who must take this training.** Choose one:

- **Certain people**: by job type, location, or equipment. A person must match each section you use, and any one choice within a section is enough. Use **Add another group** for "these people, and also those".
- **Everyone**: all employees, and everyone who joins later.
- **Only people I assign by hand.**

Until you choose, nobody has to take it. Required people are assigned when you save, when someone joins or changes job, and on the regular schedule. Anyone who already has the training is skipped. When it no longer applies to someone, because you changed who it is for or they changed jobs, it is taken back if they have not started. It stays on record as **No longer required** and is assigned again if they need it later. A waiver you give by hand lasts: that person is not assigned the training again.

**Sign-in code.** For in-person training, **Show QR code and link** gives one code for the whole group. **Show full screen** puts it on a monitor, and **Print** makes a sheet to hang up. The same window is one click away with **Sign-in code** next to the training, and it lists who has signed in as they do. Employees scan the code, type their first and last name, and take the whole training on their phone, including quizzes and the certificate. It works like a sign-in sheet with the names already on it: only people this training is assigned to can sign in, and signing in never adds anybody to the employee list. If somebody is missing, choose **Assign it to them** under the code. Make a new code after a session to stop the old one working.

When one person with the training has the name, they go straight in. When several do, the app asks about themselves, one question at a time: middle name or initial, employee ID, department, job type, location, the day they started, manager, and work email. A full middle name fits an initial on record, and the other way around. Department, job type, and location are picked from your company's lists. They can answer **I don't know**. Nothing shows what is on record about anyone. A middle name, employee ID, exact start date, or work email that fits only one of them is enough; otherwise it takes two answers, or one when there is nothing left to ask, and they have to rule out the others. If it stays unclear, they are told to ask you, and nothing is recorded.

The name at the top of the training, with the middle name, shows whose record it is. **Not you?** signs them out, takes back what was done in that sign-in, and asks for the name again, with the middle name. If the training was already finished, it asks who took it. When it was somebody else, the training is open again for the person on record, the certificate is revoked, and the right person takes it under their own name. Once a trainer has approved it, only a trainer can change it. Because a name can be typed by anybody, check the list of who signed in against who was in the room.

**Quiz rules.** Each question is worth one point. "Select all that apply" gives part of the point for each right answer chosen: one of two right answers is half a point. Choosing any wrong answer gives none. Scores round down. Editing a published quiz creates a new version, and past results keep the version they were taken on. The passing score that counts is the one in place when the training is submitted. If you raise it, people who passed earlier but have not submitted have to take the quiz again; training already submitted keeps its result. When someone runs out of attempts, use **Allow one more attempt** on their training record. **Quiz attempts** on the record shows trainers every attempt with the answers given, the score, the passing score at that time, and the quiz version and file revisions it was about. Whoever takes the quiz sees only the score until they pass. After that they can look at their attempts and the right answers, and not again while they have to retake the training. This also goes for managers and their own training. People who used a sign-in code see only the attempts of that sign-in.

**Lists.** In **Settings → Lists**, owners, administrators, EHS administrators, and safety managers manage job types, departments, equipment, and training categories. Renaming an entry updates it everywhere. An entry in use cannot be removed.

**Equipment** is one shared list. For each piece, choose:

- **Who uses it**: one or more rows of department and job type. "Manufacturing" with "Press Operator" means press operators in Manufacturing; leave one on **Any** to include everyone in the other. **Specific employees** adds people one by one, and shows everyone who was given the equipment on their own record.
- **Training and safety procedures that come with it**: check trainings you already have, or check **Create a new training**. It is named after the equipment, such as "Hydraulic Metal Press Operation Training", unless you type another name. When you save, the new training opens so you can add its procedure, videos, and quiz. Add a written procedure as a **Procedure / SOP** file, so it has to be read and acknowledged.

Only the people who use the equipment are assigned its training: right away when it is active, and later when someone joins or changes department or job. If you add a training that was for everyone, the app asks first, then takes it back from anyone who does not use the equipment and has not started. To add equipment for just one person, use **Specific employees** here, or **Other equipment they use** on their record. Both are the same list.

**Certificates** cannot be edited, only revoked with a reason. Changing a verified record to another status revokes its certificate.

### Reporting on training data

Each choice is its own table, linked by foreign keys:

| Choice | Table | Linked from |
| --- | --- | --- |
| Category | `training_categories` | `training_courses.category_id` |
| Training type | `training_delivery_types` | `training_courses.delivery_type_code` |
| File type | `training_material_types` | `training_course_materials.material_type_code` |
| Job type | `training_job_types` | `employee_training_profiles.job_type_id`, `training_requirement_job_types` |
| Equipment | `training_equipment` | `training_equipment_users` (department and job type), `training_profile_equipment`, `training_requirement_equipment` |
| Location | `facilities` | `employee_training_profiles.primary_facility_id`, `training_requirement_facilities` |
| Department | `departments` | `employee_training_profiles.department_id` |
| Manager | `users` | `employee_training_profiles.manager_user_id` |

In `employee_training_profiles`, `employee_number` is the app's own ID and `hr_employee_id` is the HR system's. `training_material_reviews.view_ranges_json` holds which parts of a file were seen.
