# Legal drafts: privacy policy and terms of use

**Status: draft for a lawyer's review. This is not legal advice and must not be published as it stands.**

Written for the founder, to hand to legal counsel. The two documents describe what the apps really do (checked against
the database schema and the architecture notes on 12 December 2026), in plain words for residents, office staff and
service providers.

- [`privacy-policy.md`](privacy-policy.md)
- [`terms-of-use.md`](terms-of-use.md)

## Things only you can fill in

Every `[IN BRACKETS]` in the two documents is a gap. Nothing was guessed.

| # | Decision | Needed by |
|---|---|---|
| 1 | Legal name, registered address and contact email of the company or person running Amigo OS | Both documents |
| 2 | **Grievance officer**: name, email, response time (the DPDP Act and IT Rules expect one to be named) | Privacy policy |
| 3 | How long each kind of record is kept (complaints, private neighbour cases, photos, audit logs, closed accounts) | Privacy policy. Open decision in the MVP plan: "Data retention periods", owner: legal counsel |
| 4 | Breach response: who owns it, and the notification timelines | Privacy policy. Open decision in the MVP plan |
| 5 | Which vendors you actually use: hosting, database, file storage, SMS sender | Privacy policy, section 6 |
| 6 | Governing city for courts | Terms |
| 7 | Whether Amigo is the data fiduciary for society records, or acts for each society (see the lawyer questions) | Both |

## Questions for the lawyer

1. **Roles under the DPDP Act 2023.** Is Amigo the data fiduciary for everything, or is each society (its committee) the
   fiduciary and Amigo its processor for complaints, notices and member lists? The draft says Amigo decides for account
   data and the society office decides for what it does with its own society's records. Confirm or correct.
2. **Consent and notice.** The sign-in screen says "By continuing you agree to the Terms and Privacy Policy" with no links
   yet. Does a notice with links plus the code step meet the consent rules, or is a separate tick box needed?
3. **Private neighbour complaints.** Reports can name a flat (never shown to that flat's residents) and the open decision
   on anonymous reporting is unresolved. Check the wording in privacy policy section 4 and terms section 7.
4. **Retention and deletion on request.** The product has no deletion or retention job yet. Agree the periods, then the
   deletion path can be built to match.
5. **Children.** The draft says the account holder must be 18 or older. Confirm.
6. **Provider verification notes** are internal notes on service providers. Confirm what must be disclosed to a provider
   about their own record.
7. **Limitation of liability** and the emergency disclaimer in the terms.

## When the text is final

The apps need pages for these (the sign-in line mentions both, with no links yet), and the sign-in line should link to
them. That is a small change, but it must wait for the final wording.
