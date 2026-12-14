# Compliance notes

This document explains why the real-money rail ships disabled, and what has to be true before anyone opens it. It is engineering context, not legal advice. Regulators differ by jurisdiction and change their positions; engage counsel in every market you intend to serve.

## 1. The product category is restricted

Vela implements fixed-time (binary) options: a contract that pays a fixed amount if a price is above or below a level at a fixed time. Several major regulators have concluded this structure is unsuitable for retail distribution:

| Market | Position commonly cited |
| --- | --- |
| European Union / EEA | ESMA product-intervention measures on binary options (2018), renewed and adopted permanently by national regulators |
| United Kingdom | FCA permanent prohibition on the sale, marketing and distribution of binary options to retail clients (from April 2019) |
| United States | Retail binary options are generally unlawful off designated contract markets; the CFTC and NFA permit them only on a regulated exchange |
| Australia | ASIC product-intervention order restricting binary options to wholesale clients |
| Canada | Provincial regulators prohibited short-term binary options |
| Israel | Binary options trading prohibited by law since 2017 |
| Pakistan | SECP and SBP have repeatedly warned against unlicensed online forex/binary trading and unlicensed deposit-taking; no binary-options licence exists |

Verify the current position in your target market before doing anything else. In several of these markets there is no licensing pathway for the retail product at all, which means "getting licensed" is not a matter of paperwork.

## 2. What the code does about it

Three server-side gates, read from the environment on every request:

```
REAL_TRADING_ENABLED=false
REAL_DEPOSITS_ENABLED=false
REAL_WITHDRAWALS_ENABLED=false
```

They are enforced in `apps/api/src/services/compliance.ts` and checked in:

- `POST /api/trades` when `mode = REAL` → `403 REAL_TRADING_DISABLED`
- `POST /api/wallet/deposits` → `403 DEPOSITS_DISABLED`
- `POST /api/wallet/withdrawals` → `403 WITHDRAWALS_DISABLED`

Independently of the gates, a real trade also requires all of the following, evaluated per request:

1. `KYC.status = APPROVED` for that user
2. `sanctionsResult = CLEAR` recorded on the KYC record
3. Age ≥ 18 derived from the submitted date of birth
4. Country not on the blocked-jurisdiction list
5. Account not locked
6. Instrument explicitly enabled for real trading by an administrator
7. The entry tick is from a **verified** provider, not the synthetic demo feed

Any one failing produces a specific, non-leaky error code.

## 3. The gate is not a switch you flip casually

Turning `REAL_TRADING_ENABLED=true` without the groundwork below would let the API accept money it is not allowed to hold. The gates exist so that the engineering and the legal work are decoupled, not so that the legal work can be skipped.

Before opening any gate you need, at minimum:

- **Licensing** — a permission that covers the exact product in the exact jurisdiction, or a documented legal opinion that none is required.
- **Corporate structure** — an entity that can lawfully hold client money, with segregated client funds.
- **Payment provider** — a PSP that has explicitly approved binary/fixed-time trading. Most mainstream processors prohibit it in their terms. This is usually the hardest gate, not the licence.
- **AML/CFT programme** — a nominated officer, risk assessment, CDD/EDD procedures, transaction monitoring, sanctions screening with a real provider, suspicious-activity reporting, record retention (typically 5–7 years).
- **KYC vendor** — document verification and liveness, not the manual attestation this demo uses.
- **Consumer protection** — appropriateness assessment, risk warnings, loss limits, a complaints procedure and an ombudsman route where applicable.
- **Marketing review** — financial promotions rules. Testimonials, profit claims and "guaranteed" language are restricted in most markets.
- **Data protection** — lawful basis for processing identity documents, retention limits, breach procedure, and a processor agreement with every vendor.
- **Tax and accounting** — how client deposits, house revenue and payouts are recognised.
- **Operational resilience** — backups with tested restores, incident runbook, monitoring and an audit trail that survives a database restore.

## 4. What is deliberately not implemented

So nobody mistakes scaffolding for compliance:

- **No payment provider is integrated.** The sandbox provider signs and verifies its own webhooks; it moves no money.
- **No automated sanctions screening.** Submission records `NOT_RUN`. An administrator must record a `CLEAR` result to approve, which is an explicit human attestation, not a check.
- **No liveness or document forensics.** Files are stored and hashed; a duplicate document number is rejected. That is not identity verification.
- **No tax reporting, no statements of fiduciary duty, no investor categorisation.**
- **No admin route can alter a trade outcome.** This is intentional and should stay that way.

## 5. Data handling in this build

- Passwords: bcrypt, cost 10.
- Identity documents: stored under `STORAGE_DIR` with hashed filenames; never served by a public URL. On a real deployment put them in an encrypted bucket with object-level access logs and a retention policy.
- Session tokens: opaque, hashed at rest, revocable individually.
- Access tokens: short-lived JWTs (15 minutes).
- Audit log: append-only rows for privileged actions, including actor, IP and target.
- Card data: never stored, never received. A real integration must use provider-hosted fields so the platform stays out of PCI scope.

## 6. If you are evaluating this for a client

The honest summary to give them: the demo desk is a complete, testable product. The real-money rail is a reference implementation of the mechanics — ledger, settlement, webhooks, KYC workflow, admin review — that must not be connected to real funds until the list in section 3 is closed in writing.
