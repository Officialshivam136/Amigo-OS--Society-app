# AMIGO OS
## Technical Product Specification & Engineering Implementation Plan

**Document:** Technical Requirements and Development Blueprint  
**Version:** 1.0  
**Date:** 6 December 2026  
**Status:** Approved product direction; pending engineering review  
**Product:** Residential Community Operating System  
**Initial platform:** Android  
**Market:** India

---

# PART 1 — PRODUCT AND SYSTEM DEFINITION

## 1. Product overview

Amigo OS is a multi-tenant residential community management and problem-resolution platform.

It connects four types of users:

1. Residents who report problems and request services.
2. Society administrators who manage complaints and operations.
3. Society-approved service providers who complete maintenance jobs.
4. Security personnel who handle assigned parking and security-related tasks.

The system will support multiple residential societies on one centralized platform, with strict separation of their data.

### Core product modules

| Module | MVP status |
|---|---|
| Authentication and user management | P0 |
| Society and flat management | P0 |
| Complaint management | P0 |
| Parking management | P0 |
| Neighbour complaint management | P0 |
| Home service management | P0 |
| Service provider management | P0 |
| Admin dashboard | P0 |
| Notifications | P0 |
| Reports and audit logs | P0 |
| Announcements | P1 |
| Online payments | P2 |
| Visitor management | P2 |
| Community marketplace | P3 |
| AI assistant | P3 |

P0 = required for launch. P1 = useful early enhancement. P2/P3 = future development.

## 2. System architecture

### 2.1 High-level architecture

The system consists of three main applications and a centralized backend.

- Android resident application.
- Web-based administration dashboard.
- Web-based service provider portal.
- Backend API and centralized database.

Security staff will initially use a restricted interface within the admin web application.

### 2.2 Technology stack

| Layer | Technology |
|---|---|
| Android application | React Native + TypeScript |
| Android native capabilities | Kotlin modules when required |
| Admin dashboard | Next.js + TypeScript |
| Provider portal | Next.js + TypeScript |
| Backend | NestJS + TypeScript |
| API format | REST API |
| API documentation | OpenAPI / Swagger |
| Database | PostgreSQL |
| ORM | Prisma |
| Authentication | OTP + access and refresh tokens |
| File storage | AWS S3-compatible storage |
| Push notifications | Firebase Cloud Messaging |
| Background jobs | Redis + BullMQ |
| Cache | Redis |
| Error monitoring | Sentry |
| Product analytics | PostHog |
| Deployment | Docker + AWS |
| CI/CD | GitHub Actions |

### 2.3 Architecture diagram

```text
                  AMIGO OS
                      |
        +-------------+-------------+
        |             |             |
   Android App    Admin Web     Provider Web
        |             |             |
        +-------------+-------------+
                      |
                 API Gateway
                      |
                 NestJS Backend
                      |
    +-----------------+------------------+
    |          |          |              |
 Auth      Complaints   Parking       Services
    |          |          |              |
    +----------+----------+--------------+
                      |
                 PostgreSQL
                      |
          +-----------+-----------+
          |           |           |
        Redis       S3 Storage  FCM
          |
     Background Jobs
```

### 2.4 Architectural requirements

- Backend must be modular.
- All applications must communicate through authenticated APIs.
- All society-owned records must contain a society identifier.
- Tenant isolation must be enforced server-side.
- No society may access another society's residents, complaints, providers, or documents.
- Modules must be independently maintainable.
- The system should initially use a modular monolith rather than microservices.
- API versioning must use `/api/v1`.
- All application timestamps must be stored in UTC and displayed in the relevant society's timezone.

A modular monolith will reduce development and infrastructure complexity for the first release while retaining clean module boundaries.

---

# PART 2 — USER ROLES AND PERMISSIONS

## 3. User role definitions

### 3.1 Super Admin

Amigo OS internal platform administrator.

Permissions:

- Create societies.
- Activate and deactivate societies.
- Create initial society administrators.
- Manage platform-level configurations.
- Monitor platform health.
- View platform-wide subscription information.
- Manage platform support requests.

Super Admin should not automatically have unrestricted access to private resident complaints. Any exceptional access must be authorized, justified, and audited.

### 3.2 Society Admin

Permissions:

- Manage society information.
- Manage buildings and flats.
- Invite and verify residents.
- Manage parking records.
- View and assign complaints.
- Manage service providers.
- Manage bookings.
- View society reports.
- Send announcements.
- Manage security staff access.

### 3.3 Resident

Permissions:

- View personal profile and flat information.
- Create complaints.
- View own complaints.
- Create parking reports.
- Submit confidential complaints.
- Book approved home services.
- Approve quotations.
- Track bookings.
- Rate completed services.
- Receive notifications.

### 3.4 Service Provider

Permissions:

- View assigned or eligible service requests.
- Accept or reject requests.
- Submit quotations.
- Update booking progress.
- Upload completion evidence.
- View own job history.
- Manage service availability.

Providers must not access resident information unrelated to their assigned jobs.

### 3.5 Security Staff

Permissions:

- View parking complaints assigned to security.
- Update investigation status.
- Add internal observations.
- Upload authorized evidence.
- View relevant vehicle and parking records.
- Mark assigned tasks as completed.

Security staff must not access confidential neighbour complaints unless explicitly authorized for a specific task.

## 4. Role-permission matrix

| Function | Super Admin | Society Admin | Resident | Provider | Security |
|---|---|---|---|---|---|
| Manage societies | Yes | No | No | No | No |
| Manage flats | Support | Yes | Own flat view | No | Limited |
| Create complaint | No | Yes | Yes | No | Assigned tasks only |
| View all complaints | Restricted | Yes | No | No | Assigned only |
| View own complaints | No | Yes | Yes | No | No |
| Manage parking | No | Yes | Own reports | No | Assigned duties |
| Manage providers | Platform support | Yes | No | Own profile | No |
| Accept service jobs | No | No | No | Yes | No |
| Approve quotations | No | No | Yes | No | No |
| View reports | Platform metrics | Society reports | Personal history | Own history | Assigned history |

Every API must check both role permissions and resource ownership.

---

# PART 3 — SCREEN-LEVEL REQUIREMENTS

## 5. Android resident application

### 5.1 Application navigation

The primary bottom navigation will contain:

1. Home
2. My Requests
3. Services
4. Notifications
5. Profile

Parking and neighbour complaints will be accessible through Home and My Requests.

### 5.2 Screen 01 — Splash screen

**Purpose:** Display Amigo OS branding during initialization.

Components:

- Amigo OS logo.
- Brand background.
- Loading indicator.
- Application version.

Behaviour:

- Check authentication state.
- Check token validity.
- Redirect to login or home screen.
- Handle mandatory application updates.

### 5.3 Screen 02 — Login

Fields:

| Field | Type | Validation |
|---|---|---|
| Mobile number | Numeric input | Valid Indian mobile number |
| Country code | Selector | Default +91 |

Actions:

- Continue.
- Privacy policy.
- Terms and conditions.

Behaviour:

- Request OTP.
- Display appropriate error messages.
- Apply OTP request rate limits.

### 5.4 Screen 03 — OTP verification

Components:

- Six-digit OTP field.
- Resend OTP countdown.
- Change mobile number.
- Verify button.

Requirements:

- OTP expiration.
- Attempt limits.
- Resend cooldown.
- Secure token issuance.
- No permanent session based solely on client-side state.

### 5.5 Screen 04 — Society registration or joining

Fields:

- Society invitation code.
- Society name.
- Building/tower.
- Flat number.
- Resident name.
- Resident relationship to flat.

Behaviour:

- Match invitation code to society.
- Validate building and flat.
- Submit resident verification request.
- Wait for admin approval where required.

Residents must not be able to self-register into arbitrary societies simply by entering a society name.

### 5.6 Screen 05 — Home dashboard

Display:

- Greeting.
- Society and flat information.
- Notification icon.
- Quick action cards.
- Active complaints.
- Active service bookings.
- Society announcements.
- Recent activity.

Quick action cards:

- Report maintenance issue.
- Report parking issue.
- Neighbour complaint.
- Book home service.

The dashboard must prioritize actions rather than showing too much information.

### 5.7 Screen 06 — Create maintenance complaint

Fields:

| Field | Type | Required |
|---|---|---|
| Category | Dropdown | Yes |
| Issue title | Text | Yes |
| Description | Multiline text | Yes |
| Location | Selection | Yes |
| Priority | Selection | Yes |
| Photos | Upload | No |
| Video | Upload | No |
| Preferred access time | Date/time | No |

Location choices:

- Inside my flat.
- Common area.
- Lift.
- Parking area.
- Garden.
- Other authorized location.

Priority choices:

- Normal.
- High.
- Urgent.

Residents can flag an emergency, but this must trigger an appropriate escalation message and not imply that Amigo OS provides emergency response services.

Behaviour:

- Validate inputs.
- Upload attachments securely.
- Create complaint.
- Generate complaint number.
- Show confirmation.
- Notify society admin.

### 5.8 Screen 07 — Complaint details

Display:

- Complaint ID.
- Category.
- Title and description.
- Submission date.
- Priority.
- Status.
- Assigned person/team where disclosure is appropriate.
- Attachments.
- Status history.
- Resident comments.

Actions:

- Add comment.
- Upload additional evidence.
- Reopen complaint when eligible.
- Confirm resolution.
- Submit feedback.

Internal admin notes must never be returned through resident-facing APIs.

### 5.9 Screen 08 — My requests

Tabs:

- All.
- Open.
- In progress.
- Resolved.
- Closed.

Filters:

- Date.
- Category.
- Status.

Each request card should show:

- Complaint number.
- Category.
- Title.
- Submission date.
- Status.

### 5.10 Screen 09 — Parking dashboard

Display:

- Registered vehicles.
- Allocated parking slots.
- Parking complaints.
- Active reports.

Actions:

- Add vehicle.
- View assigned slot.
- Report wrongly parked vehicle.
- Report blocked parking.
- Report visitor parking issue.

Vehicle registration fields:

- Registration number.
- Vehicle type.
- Make/model.
- Colour.
- Assigned parking slot, if applicable.

### 5.11 Screen 10 — Create parking complaint

Fields:

- Issue category.
- Parking location.
- Vehicle registration, if known.
- Description.
- Photo evidence.
- Preferred contact method.

Categories:

- Wrong parking.
- Blocked parking.
- Unauthorized parking.
- Visitor parking issue.
- Other.

Behaviour:

- Submit report.
- Generate report ID.
- Notify authorized admin/security personnel.
- Allow tracking.

Avoid publicly identifying or shaming vehicle owners.

### 5.12 Screen 11 — Neighbour complaint

Fields:

- Complaint category.
- Location or relevant flat, where known.
- Description.
- Evidence.
- Confidentiality preference.

Categories:

- Noise.
- Garbage.
- Pet-related concern.
- Water leakage.
- Common-area misuse.
- Other.

Behaviour:

- Restrict complaint visibility.
- Route to authorized admin.
- Allow admin to request additional information.
- Allow confidential communication.
- Record the final resolution.

The UI must clearly explain what confidential means and who may access the complaint.

### 5.13 Screen 12 — Home services

Display categories:

- Plumbing.
- Electrical.
- Carpentry.
- AC servicing.
- Cleaning.
- Appliance repair.
- Pest control.

Each service category opens a service listing containing only society-approved and currently available providers.

Provider card fields:

- Provider name/business.
- Verification status.
- Service category.
- Service coverage.
- Rating, when available.
- Contact/booking action.

### 5.14 Screen 13 — Service request

Fields:

- Service category.
- Problem description.
- Flat/location.
- Photo attachments.
- Preferred date.
- Preferred time window.
- Access instructions.

Behaviour:

- Validate request.
- Check provider availability or route to admin.
- Create service request.
- Notify authorized provider/admin.
- Show booking status.

### 5.15 Screen 14 — Quotation approval

Display:

- Provider name.
- Service description.
- Labour charges.
- Material charges, if specified.
- Taxes, if applicable.
- Total estimated amount.
- Quotation expiry.
- Notes.

Actions:

- Approve quotation.
- Reject quotation.
- Request clarification.

A quotation must not be silently changed after resident approval. Any revised amount must require renewed approval.

### 5.16 Screen 15 — Service booking tracking

Status display:

- Requested.
- Provider assigned.
- Quotation submitted.
- Awaiting resident approval.
- Confirmed.
- In progress.
- Completed.
- Cancelled.

Actions:

- View quotation.
- Contact provider through permitted channels.
- Reschedule, subject to policy.
- Confirm completion.
- Report a problem.
- Rate provider.

### 5.17 Screen 16 — Notifications

Notification types:

- Complaint status.
- Admin comment.
- Parking updates.
- Booking confirmation.
- Quotation.
- Service completion.
- Announcements.

Requirements:

- Read/unread status.
- Deep links to relevant screens.
- Notification preferences.
- Duplicate notification prevention.

### 5.18 Screen 17 — Profile

Display:

- Resident name.
- Mobile number.
- Society.
- Building.
- Flat.
- Registered vehicles.
- Household members, if permitted.

Actions:

- Edit permitted profile information.
- Manage notification preferences.
- View privacy policy.
- Contact support.
- Logout.
- Request account deletion/deactivation.

---

## 6. Admin web dashboard screens

### 6.1 Admin login

- Email or mobile login.
- Password or secure OTP flow.
- Role verification.
- Session management.
- Optional MFA for privileged accounts.

### 6.2 Overview dashboard

KPI cards:

- Total flats.
- Registered residents.
- Open complaints.
- Overdue complaints.
- Resolved complaints.
- Active service requests.
- Pending provider approvals.

Charts:

- Complaints by category.
- Complaints by status.
- Complaint trends.
- Average resolution time.

All statistics must be scoped to the administrator's authorized society.

### 6.3 Complaint management

Table columns:

- Complaint ID.
- Resident.
- Building/flat.
- Category.
- Priority.
- Assigned staff.
- Created date.
- Due date.
- Status.

Filters:

- Status.
- Category.
- Priority.
- Building.
- Date range.
- Assigned staff.

Actions:

- View details.
- Assign.
- Reassign.
- Change priority.
- Add internal note.
- Respond to resident.
- Update status.
- Close or reopen according to permissions.

### 6.4 Complaint detail page

Sections:

1. Complaint information.
2. Resident information.
3. Location.
4. Attachments.
5. Conversation.
6. Assignment.
7. Status timeline.
8. Internal notes.
9. Audit history.

### 6.5 Parking administration

Features:

- Register parking slots.
- Map slots to flats.
- Manage vehicles.
- View parking complaints.
- Assign investigation tasks.
- Record findings.
- Close parking cases.

### 6.6 Neighbour complaint administration

Features:

- Confidential complaint queue.
- Restricted complaint details.
- Authorized case assignment.
- Private communication.
- Mediation notes.
- Resolution records.
- Access audit history.

### 6.7 Service provider administration

Features:

- Add provider.
- Review provider applications.
- Verify documentation.
- Assign service categories.
- Configure coverage.
- Activate/deactivate provider.
- View performance.
- View complaints against providers.

### 6.8 Service booking administration

Features:

- View all bookings.
- Assign provider.
- Review quotations.
- Handle disputes.
- Cancel bookings with reason.
- Track completion.
- Review provider performance.

### 6.9 Society and flat management

Hierarchy:

Society → Building/Tower → Floor → Flat → Residents.

Actions:

- Create buildings.
- Create floors.
- Create flats.
- Invite residents.
- Approve membership.
- Deactivate access.
- Manage vehicle/parking allocation.

### 6.10 Reports and audit logs

Reports:

- Complaint volume.
- Complaint resolution.
- Overdue requests.
- Provider performance.
- Parking complaints.
- Resident participation.

Audit logs:

- User.
- Action.
- Resource.
- Timestamp.
- IP/device metadata where appropriate.
- Previous and updated values for sensitive changes.

---

## 7. Service provider portal screens

The provider interface should be responsive web initially.

Required screens:

1. Provider login.
2. Provider profile.
3. Verification status.
4. Assigned jobs.
5. Job details.
6. Accept/reject request.
7. Submit quotation.
8. Update job progress.
9. Upload completion evidence.
10. Job history.
11. Performance and feedback.

Provider onboarding must be controlled by the society administrator.

Verification records should have limited access, retention rules, and secure storage.

---

# PART 4 — DATABASE SPECIFICATION

## 8. Core database entities

Use PostgreSQL with UUID primary keys.

### 8.1 Society

`Society`

| Column | Type |
|---|---|
| id | UUID |
| name | VARCHAR |
| code | VARCHAR |
| address | TEXT |
| city | VARCHAR |
| state | VARCHAR |
| pincode | VARCHAR |
| timezone | VARCHAR |
| status | ENUM |
| created_at | TIMESTAMP |
| updated_at | TIMESTAMP |

### 8.2 Users

`Users`

| Column | Type |
|---|---|
| id | UUID |
| name | VARCHAR |
| mobile | VARCHAR |
| email | VARCHAR, nullable |
| profile_image | TEXT, nullable |
| status | ENUM |
| created_at | TIMESTAMP |
| updated_at | TIMESTAMP |

Mobile numbers should be stored in normalized international format and uniquely indexed where appropriate.

### 8.3 Society memberships

`SocietyMemberships`

| Column | Type |
|---|---|
| id | UUID |
| society_id | UUID |
| user_id | UUID |
| role | ENUM |
| flat_id | UUID, nullable |
| status | ENUM |
| approved_by | UUID, nullable |
| created_at | TIMESTAMP |

A user may have memberships in multiple societies, but each membership must have its own role and permissions.

### 8.4 Buildings and flats

`Buildings`

- id
- society_id
- name
- code
- created_at

`Flats`

- id
- society_id
- building_id
- floor_number
- flat_number
- status

`FlatOccupants`

- id
- society_id
- flat_id
- user_id
- relationship
- occupancy_status

### 8.5 Complaints

`Complaints`

- id
- society_id
- complaint_number
- resident_id
- flat_id
- category_id
- title
- description
- location_type
- location_reference
- priority
- status
- assigned_to
- due_at
- resolved_at
- closed_at
- created_at
- updated_at

### 8.6 Complaint attachments

`ComplaintAttachments`

- id
- society_id
- complaint_id
- file_key
- file_type
- file_size
- uploaded_by
- created_at

### 8.7 Complaint comments

`ComplaintComments`

- id
- society_id
- complaint_id
- user_id
- comment
- visibility
- created_at

Visibility values:

- RESIDENT_VISIBLE
- ADMIN_INTERNAL

### 8.8 Complaint status history

`ComplaintStatusHistory`

- id
- society_id
- complaint_id
- previous_status
- new_status
- changed_by
- reason
- created_at

### 8.9 Parking entities

`Vehicles`

- id
- society_id
- owner_id
- flat_id
- registration_number
- vehicle_type
- make_model
- colour
- status

`ParkingSlots`

- id
- society_id
- building_id
- slot_number
- assigned_flat_id
- status

`ParkingReports`

- id
- society_id
- reporter_id
- category
- location
- vehicle_id, nullable
- description
- status
- assigned_to
- created_at

### 8.10 Service provider entities

`ServiceProviders`

- id
- society_id
- business_name
- contact_name
- phone
- verification_status
- active_status
- created_at

`ProviderCategories`

- id
- society_id
- provider_id
- category_id

`ServiceRequests`

- id
- society_id
- resident_id
- provider_id, nullable
- category_id
- description
- preferred_date
- preferred_time_window
- status
- created_at

`Quotations`

- id
- society_id
- service_request_id
- provider_id
- labour_amount
- material_amount
- tax_amount
- total_amount
- notes
- valid_until
- status
- created_at

`ServiceBookings`

- id
- society_id
- service_request_id
- quotation_id
- resident_id
- provider_id
- status
- scheduled_at
- completed_at
- created_at

### 8.11 Notifications and audit

`Notifications`

- id
- society_id
- user_id
- type
- title
- message
- reference_type
- reference_id
- read_at
- created_at

`AuditLogs`

- id
- society_id, nullable
- actor_id
- action
- entity_type
- entity_id
- metadata
- created_at

### 8.12 Additional tables

- ComplaintCategories
- ServiceCategories
- ProviderAvailability
- ProviderDocuments
- ResidentInvitations
- Announcements
- DeviceTokens
- NotificationPreferences
- IdempotencyKeys
- SupportTickets

### 8.13 Database rules

1. Use foreign keys wherever applicable.
2. Add indexes on `society_id`, `status`, `created_at`, and commonly filtered columns.
3. Enforce unique society complaint numbers.
4. Enforce unique vehicle registration within the relevant society according to product policy.
5. Store monetary values using integer minor units or an exact decimal type, never floating-point arithmetic.
6. Use soft deletion only where appropriate; retain required audit and financial records according to policy.
7. Avoid storing confidential information in unprotected JSON metadata.
8. Apply database-level tenant isolation policies as an additional security layer.
9. Validate that all referenced objects belong to the same society.

---

# PART 5 — API SPECIFICATION

## 9. API standards

Base URL:

`https://api.amigoos.in/api/v1`

All endpoints must use JSON unless file upload is involved.

### Standard success response

```json
{
  "success": true,
  "data": {},
  "meta": {
    "request_id": "uuid"
  }
}
```

### Standard error response

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Please check the submitted information",
    "details": []
  },
  "meta": {
    "request_id": "uuid"
  }
}
```

### Standard requirements

- HTTPS only.
- Authentication on protected endpoints.
- Authorization on every resource.
- Pagination on collection endpoints.
- Consistent validation errors.
- Request IDs for tracing.
- Rate limits on authentication and uploads.
- Idempotency support on critical creation operations.
- No sensitive data in application logs.

Use cursor pagination for large activity and complaint lists, with filtering and sorting parameters.

---

## 10. Authentication APIs

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/otp/request` | Request OTP |
| POST | `/auth/otp/verify` | Verify OTP |
| POST | `/auth/token/refresh` | Refresh token |
| POST | `/auth/logout` | Logout |
| GET | `/auth/me` | Current user |

Example:

`POST /auth/otp/request`

```json
{
  "mobile": "+919876543210"
}
```

`POST /auth/otp/verify`

```json
{
  "mobile": "+919876543210",
  "otp": "123456"
}
```

The OTP example is illustrative only. OTP values must never be stored in plaintext or returned by the API.

---

## 11. Society and membership APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/societies` | List user's societies |
| GET | `/societies/:id` | Society details |
| POST | `/societies/:id/invitations/validate` | Validate invitation |
| POST | `/societies/:id/memberships` | Request membership |
| GET | `/societies/:id/memberships/me` | Current membership |
| GET | `/societies/:id/buildings` | List buildings |
| GET | `/societies/:id/flats` | List permitted flats |
| PATCH | `/memberships/:id/approve` | Approve resident |
| PATCH | `/memberships/:id/reject` | Reject membership |

The society ID in a URL is not proof of access. The backend must independently verify membership and role.

---

## 12. Complaint APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/complaint-categories` | List categories |
| POST | `/complaints` | Create complaint |
| GET | `/complaints` | List authorized complaints |
| GET | `/complaints/:id` | Complaint details |
| POST | `/complaints/:id/comments` | Add comment |
| POST | `/complaints/:id/attachments` | Add evidence |
| PATCH | `/complaints/:id/assign` | Assign complaint |
| PATCH | `/complaints/:id/status` | Change status |
| PATCH | `/complaints/:id/priority` | Update priority |
| POST | `/complaints/:id/reopen` | Reopen |
| POST | `/complaints/:id/confirm-resolution` | Confirm resolution |
| POST | `/complaints/:id/feedback` | Submit feedback |
| GET | `/complaints/:id/history` | Status timeline |

Example:

`POST /complaints`

```json
{
  "category_id": "uuid",
  "title": "Water leakage in bathroom",
  "description": "Water is leaking from the bathroom ceiling",
  "location_type": "INSIDE_FLAT",
  "priority": "HIGH",
  "attachments": ["upload-token-1"]
}
```

The server must derive the authenticated resident, society, and authorized flat context rather than trusting client-supplied user IDs.

---

## 13. Parking APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/vehicles` | List authorized vehicles |
| POST | `/vehicles` | Register vehicle |
| PATCH | `/vehicles/:id` | Update vehicle |
| GET | `/parking-slots` | View parking slots |
| GET | `/parking-slots/my` | Resident's allocated slots |
| POST | `/parking-reports` | Create parking report |
| GET | `/parking-reports` | List authorized reports |
| GET | `/parking-reports/:id` | Report details |
| PATCH | `/parking-reports/:id/assign` | Assign investigation |
| PATCH | `/parking-reports/:id/status` | Update status |

Example:

`POST /parking-reports`

```json
{
  "category": "BLOCKED_PARKING",
  "location": "Basement B2, near slot 45",
  "description": "Vehicle is blocking access",
  "vehicle_registration": null,
  "attachments": []
}
```

---

## 14. Neighbour complaint APIs

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/neighbour-complaints` | Submit confidential complaint |
| GET | `/neighbour-complaints` | List permitted cases |
| GET | `/neighbour-complaints/:id` | Authorized case details |
| POST | `/neighbour-complaints/:id/comments` | Add private communication |
| PATCH | `/neighbour-complaints/:id/assign` | Assign authorized mediator |
| PATCH | `/neighbour-complaints/:id/status` | Update case status |
| POST | `/neighbour-complaints/:id/resolve` | Record resolution |

These endpoints must use a dedicated permission policy. Do not implement them as ordinary complaints with only a frontend visibility toggle.

---

## 15. Home service APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/service-categories` | List service categories |
| GET | `/service-providers` | List approved providers |
| GET | `/service-providers/:id` | Provider profile |
| POST | `/service-requests` | Create service request |
| GET | `/service-requests` | List authorized requests |
| GET | `/service-requests/:id` | Request details |
| PATCH | `/service-requests/:id/assign` | Admin assigns provider |
| PATCH | `/service-requests/:id/accept` | Provider accepts |
| PATCH | `/service-requests/:id/reject` | Provider rejects |
| POST | `/service-requests/:id/quotations` | Submit quotation |
| POST | `/quotations/:id/approve` | Resident approves |
| POST | `/quotations/:id/reject` | Resident rejects |
| PATCH | `/bookings/:id/status` | Update booking |
| POST | `/bookings/:id/complete` | Complete booking |
| POST | `/bookings/:id/feedback` | Submit rating |

Example:

`POST /service-requests`

```json
{
  "category_id": "uuid",
  "description": "Kitchen sink tap is leaking",
  "preferred_date": "2026-12-12",
  "preferred_time_window": "10:00-13:00",
  "attachments": []
}
```

Provider assignment must be validated against society approval, service category, provider status, and availability.

---

## 16. Provider management APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/admin/providers` | List providers |
| POST | `/admin/providers` | Create provider |
| GET | `/admin/providers/:id` | Provider details |
| PATCH | `/admin/providers/:id` | Edit provider |
| POST | `/admin/providers/:id/verify` | Verify provider |
| POST | `/admin/providers/:id/activate` | Activate provider |
| POST | `/admin/providers/:id/deactivate` | Deactivate provider |
| GET | `/provider/jobs` | Provider job list |
| GET | `/provider/jobs/:id` | Provider job details |

---

## 17. Admin and reporting APIs

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/admin/dashboard` | KPI summary |
| GET | `/admin/residents` | Resident directory |
| POST | `/admin/residents/invitations` | Invite resident |
| GET | `/admin/buildings` | Building management |
| POST | `/admin/buildings` | Create building |
| GET | `/admin/flats` | Flat management |
| POST | `/admin/flats` | Create flat |
| POST | `/admin/announcements` | Publish announcement |
| GET | `/admin/reports/complaints` | Complaint report |
| GET | `/admin/reports/providers` | Provider report |
| GET | `/admin/audit-logs` | Audit history |
| GET | `/notifications` | List notifications |
| PATCH | `/notifications/:id/read` | Mark notification read |
| POST | `/devices/register` | Register push token |

---

# PART 6 — BUSINESS LOGIC AND WORKFLOWS

## 18. Complaint lifecycle rules

Allowed transitions:

| Current status | Next status |
|---|---|
| SUBMITTED | UNDER_REVIEW |
| UNDER_REVIEW | ASSIGNED |
| UNDER_REVIEW | ON_HOLD |
| ASSIGNED | IN_PROGRESS |
| ASSIGNED | ON_HOLD |
| IN_PROGRESS | RESOLVED |
| IN_PROGRESS | ON_HOLD |
| RESOLVED | CLOSED |
| RESOLVED | REOPENED |
| REOPENED | UNDER_REVIEW |
| ON_HOLD | UNDER_REVIEW |
| SUBMITTED | REJECTED |
| UNDER_REVIEW | REJECTED |

Every transition must:

1. Check role permissions.
2. Validate the current state.
3. Validate required information.
4. Save the updated record.
5. Write a status history entry.
6. Write an audit entry.
7. Schedule notifications.

These operations must be transaction-safe.

## 19. Service booking lifecycle

| Status | Meaning |
|---|---|
| REQUESTED | Resident submitted request |
| ASSIGNED | Admin assigned approved provider |
| ACCEPTED | Provider accepted |
| QUOTATION_SUBMITTED | Provider submitted price |
| AWAITING_APPROVAL | Resident decision required |
| CONFIRMED | Resident approved quotation |
| IN_PROGRESS | Work started |
| COMPLETED | Provider marked work complete |
| CLOSED | Resident accepted completion |
| CANCELLED | Request cancelled |
| DISPUTED | Resident raised an issue |

Rules:

- Provider cannot start a paid job before the resident approves the quotation.
- Approved quotations must be immutable.
- Revised prices require a new quotation and renewed resident approval.
- Completion must be recorded with timestamps.
- Disputes must have a documented resolution process.
- Only authorized users can cancel a booking.

## 20. Complaint SLA configuration

Each society should be able to configure its own response and resolution targets.

Example starting defaults:

| Priority | Initial response target | Resolution target |
|---|---:|---:|
| Normal | 24 hours | 72 hours |
| High | 4 hours | 24 hours |
| Urgent | 30 minutes | 4 hours |

These are proposed operational targets, not guaranteed service commitments. Societies must configure their own service hours and emergency escalation rules.

The system should:

- Calculate due dates.
- Flag overdue requests.
- Notify assigned administrators.
- Escalate according to configured rules.
- Exclude paused periods only where an authorized hold policy allows it.

---

# PART 7 — SECURITY, PRIVACY AND RELIABILITY

## 21. Security requirements

Mandatory:

- HTTPS/TLS.
- Secure password/token handling.
- OTP rate limiting.
- Refresh token rotation.
- Role-based access control.
- Society-level authorization.
- Database tenant isolation.
- Private attachment storage.
- Short-lived signed download URLs.
- Input validation and sanitization.
- Protection against SQL injection and common web attacks.
- API rate limiting.
- Secure secrets management.
- Audit logging.
- Backup and recovery.

### 21.1 Multi-tenant isolation

This is a critical requirement.

Example:

Society A must never be able to retrieve Society B's complaints, flats, residents, vehicles, or providers.

Enforcement must occur in:

1. API authorization.
2. Service/repository queries.
3. Database constraints and row-level security where appropriate.
4. Automated security tests.

Never rely on a society ID supplied by the mobile app as the sole authorization mechanism.

### 21.2 Privacy-sensitive complaints

- Confidential cases require separate permissions.
- Attachments must be private.
- Every access to sensitive case details must be logged.
- Admin access must be limited to assigned or authorized personnel.
- Anonymous reporting must have clearly defined limitations.
- Do not disclose the complainant's identity unnecessarily.
- Provide retention and deletion rules consistent with applicable legal requirements.

### 21.3 Data protection

Before production:

- Publish a privacy policy.
- Define consent and notice flows.
- Define data-retention periods.
- Define data deletion procedures.
- Define breach response procedures.
- Review third-party processors.
- Review Indian data protection obligations.

### 21.4 Reliability targets

Initial engineering targets:

| Metric | Target |
|---|---|
| API availability | 99.5% monthly |
| API response time | p95 under 500 ms for ordinary reads |
| Complaint creation | p95 under 1 second, excluding file uploads |
| Push notification dispatch | 95% within 1 minute of successful event processing |
| Backup | Automated daily backups |
| Recovery testing | Quarterly |
| Critical data loss objective | RPO 24 hours or better |

Push delivery depends on external services and device connectivity. Delivery and read status must not be treated as guaranteed.

---

# PART 8 — DEVELOPMENT IMPLEMENTATION BACKLOG

## 22. Development epics

The engineering team should manage development through epics, user stories, tasks, and acceptance criteria.

### EPIC 01 — Project foundation

Priority: P0

- Create Git repositories.
- Configure development environments.
- Configure staging and production environments.
- Configure Docker.
- Configure CI/CD.
- Configure code formatting and linting.
- Set up error monitoring.
- Set up automated tests.
- Create API documentation.
- Establish database migration procedures.

Acceptance: A developer can clone the project, run it locally, and deploy a test build using documented instructions.

### EPIC 02 — Authentication and authorization

Priority: P0

- Implement OTP request.
- Implement OTP verification.
- Implement session management.
- Implement refresh token rotation.
- Implement logout.
- Implement role and permission management.
- Implement membership verification.
- Implement access control tests.

Acceptance: Unauthorized users cannot access protected resources or switch roles by manipulating client requests.

### EPIC 03 — Multi-society foundation

Priority: P0

- Create society management.
- Create building management.
- Create flat management.
- Create invitations.
- Implement resident approval.
- Implement society memberships.
- Implement tenant isolation.
- Implement society configuration.

Acceptance: Two test societies can use the same deployment without accessing one another's data.

### EPIC 04 — Android application foundation

Priority: P0

- Initialize React Native project.
- Implement navigation.
- Implement design system.
- Implement API client.
- Implement authentication screens.
- Implement secure token storage.
- Implement error and loading states.
- Implement Android permissions.
- Implement release build pipeline.

Acceptance: Resident can install the Android build, log in, and enter an authorized society.

### EPIC 05 — Complaint management

Priority: P0

- Create categories.
- Build complaint form.
- Implement attachment upload.
- Implement complaint creation.
- Implement complaint list.
- Implement complaint details.
- Implement comments.
- Implement assignment.
- Implement status workflow.
- Implement resolution confirmation.
- Implement feedback.
- Implement status history.

Acceptance: A complete complaint can be submitted, assigned, updated, resolved, and closed with a complete history.

### EPIC 06 — Parking management

Priority: P0

- Vehicle registration.
- Parking slot records.
- Vehicle-slot assignment.
- Parking issue reporting.
- Parking report listing.
- Admin assignment.
- Security staff task interface.
- Report resolution.

Acceptance: A resident can report a parking issue and authorized staff can record and close the investigation.

### EPIC 07 — Confidential neighbour complaints

Priority: P0

- Confidential complaint form.
- Restricted complaint APIs.
- Authorized admin queue.
- Private comments.
- Mediation workflow.
- Restricted attachment access.
- Access audit logging.

Acceptance: An unrelated resident cannot access confidential case data or infer private case details through list, search, or API responses.

### EPIC 08 — Home service management

Priority: P0

- Service category management.
- Provider registration.
- Provider verification.
- Provider assignment.
- Service request form.
- Provider job portal.
- Quotation submission.
- Resident quotation approval.
- Booking status.
- Completion confirmation.
- Rating and feedback.
- Dispute handling.

Acceptance: A resident can complete an end-to-end booking with a society-approved provider.

### EPIC 09 — Admin dashboard

Priority: P0

- Admin login.
- Overview dashboard.
- Complaint table.
- Complaint detail.
- Assignment interface.
- Parking interface.
- Neighbour complaint interface.
- Provider interface.
- Resident management.
- Building and flat management.
- Reports.
- Audit logs.

Acceptance: Admin can manage the core operational lifecycle without directly accessing the database.

### EPIC 10 — Notifications

Priority: P0

- Device registration.
- Notification creation.
- Notification preferences.
- FCM integration.
- In-app notification inbox.
- Deep linking.
- Retry queue.
- Duplicate prevention.

Acceptance: Relevant users receive notifications when meaningful events occur, with failures logged and retried.

### EPIC 11 — Testing and launch

Priority: P0

- Unit tests.
- API integration tests.
- Database isolation tests.
- Role-permission tests.
- Android device tests.
- Admin browser tests.
- Attachment security tests.
- Load testing.
- UAT.
- Production deployment.
- Pilot onboarding.
- Support documentation.

Acceptance: All launch-critical tests pass, no unresolved critical security issues remain, and the pilot society has completed onboarding.

---

# PART 9 — IMPLEMENTATION SPRINT PLAN

## 23. Suggested 12-week sprint schedule

| Sprint | Duration | Deliverables |
|---|---|---|
| Sprint 1 | Week 1 | Architecture, design system, project setup |
| Sprint 2 | Week 2 | Authentication, users, society onboarding |
| Sprint 3 | Weeks 3–4 | Complaint management |
| Sprint 4 | Week 5 | Parking management |
| Sprint 5 | Week 6 | Confidential neighbour complaints |
| Sprint 6 | Weeks 7–8 | Provider management and bookings |
| Sprint 7 | Week 9 | Admin dashboard completion |
| Sprint 8 | Week 10 | Notifications and reporting |
| Sprint 9 | Week 11 | Integration, security and QA |
| Sprint 10 | Week 12 | Pilot deployment and UAT |

Sprint durations are indicative. The engineering lead should estimate stories before committing to dates.

## 24. Suggested in-house team

| Role | Number |
|---|---:|
| Technical lead / architect | 1 |
| React Native developer | 1 |
| Backend developer | 1–2 |
| Web frontend developer | 1 |
| UI/UX designer | 1 |
| QA engineer | 1 |
| Product owner | 1 |

A lean team can combine roles, but the technical lead should remain responsible for architecture, code review, security, and release quality.

---

# PART 10 — TESTING AND ACCEPTANCE

## 25. Mandatory test scenarios

### Authentication

- Correct OTP.
- Incorrect OTP.
- Expired OTP.
- Too many OTP attempts.
- Expired access token.
- Revoked refresh token.
- Deactivated account.

### Multi-tenancy

- Resident of Society A attempts to read Society B complaint.
- Admin of Society A attempts to access Society B flat.
- Provider attempts to read an unassigned booking.
- User attempts to alter society identifiers.
- Cross-tenant attachment access attempt.

All must fail securely.

### Complaints

- Valid complaint creation.
- Missing required fields.
- Invalid category.
- Unauthorized status update.
- Resident tries to access another flat's complaint.
- Admin assignment.
- Complaint reopening.
- Resolution confirmation.

### Parking

- Duplicate vehicle registration.
- Invalid parking slot.
- Unauthorized slot assignment.
- Parking report submission.
- Security task completion.

### Home services

- Unapproved provider assignment.
- Provider rejection.
- Quotation submission.
- Resident approval.
- Quotation modification after approval.
- Booking cancellation.
- Completion and feedback.
- Dispute creation.

### Confidential complaints

- Unauthorized resident access.
- Unassigned administrator access.
- Unauthorized attachment download.
- Internal note exposure.
- Sensitive notification content leakage.

### Mobile application

- Slow internet.
- Offline state.
- API timeout.
- Duplicate submit.
- App backgrounding.
- App restart.
- File upload interruption.
- Notification deep links.

---

# PART 11 — DEFINITION OF MVP DONE

## 26. Production launch gate

Amigo OS is ready for pilot only when:

- All P0 modules are functional.
- Android application builds successfully.
- Admin dashboard is operational.
- Provider portal is operational.
- Two separate test societies pass tenant-isolation testing.
- Authentication and role permissions are tested.
- Complaint workflow works end-to-end.
- Parking workflow works end-to-end.
- Confidential complaint workflow passes security testing.
- Service booking works end-to-end.
- Notifications are functioning.
- Audit logs are available.
- Database backups are verified.
- Privacy policy and terms are published.
- Admin and resident onboarding instructions are ready.
- No unresolved critical or high-severity security defects remain.

## 27. Post-launch measurement

Track the following metrics:

- Number of registered societies.
- Number of active residents.
- Weekly active residents.
- Complaints submitted.
- Complaint resolution rate.
- Median resolution time.
- Overdue complaint rate.
- Service booking conversion.
- Provider acceptance rate.
- Booking completion rate.
- Resident satisfaction.
- Society admin weekly activity.

The most important initial metric is the percentage of real-world problems successfully resolved through Amigo OS.

---

# PART 12 — FINAL ENGINEERING DIRECTIVES

## 28. Non-negotiable development rules

1. Do not build features outside the agreed MVP scope without product-owner approval.
2. Never trust a society ID or user ID supplied by the client without authorization checks.
3. Never expose confidential complaint information through general APIs.
4. Every complaint and service request must have a traceable lifecycle.
5. Every important status transition must be recorded.
6. Do not allow providers to access unassigned jobs.
7. Do not allow quotation changes without renewed resident approval.
8. Do not store private attachments in publicly accessible buckets.
9. All API contracts must be documented.
10. All production database changes must use reviewed migrations.
11. Critical workflows must have automated tests.
12. Keep the backend modular and avoid premature microservices.
13. Use feature flags for controlled rollout.
14. Maintain staging and production separately.
15. Keep production secrets out of source control.

## 29. First development milestone

The first milestone is not the entire application.

It is a working vertical slice:

**Resident logs in → joins a society → submits a complaint → admin receives it → admin assigns it → complaint is resolved → resident confirms resolution.**

This single workflow must work end-to-end before expanding development into parking and service bookings.

It validates authentication, tenant isolation, database design, mobile UX, admin workflows, notifications, and complaint lifecycle architecture.

## 30. Expected engineering deliverables

Before the pilot, the development team must produce:

- Android application source code.
- Admin dashboard source code.
- Provider portal source code.
- Backend source code.
- PostgreSQL database schema.
- Database migration files.
- OpenAPI/Swagger API documentation.
- UI/UX design files.
- Automated test suite.
- Deployment configuration.
- CI/CD pipeline.
- Environment configuration guide.
- Technical architecture documentation.
- Admin operating manual.
- Resident onboarding guide.
- Production backup and recovery guide.
- Known issues and release notes.

**Final product direction**

Amigo OS should be built as a scalable, multi-society residential operations platform, starting with problem resolution, parking, neighbour complaints, and managed home services.

The first release should be deliberately focused. Its purpose is to demonstrate that Amigo OS can replace fragmented WhatsApp messages, phone calls, and manual registers with a measurable, transparent process for getting everyday residential problems solved.

**Document owner:** Amigo OS Product Team  
**Engineering approval:** Pending  
**Release target:** MVP Pilot V1.0