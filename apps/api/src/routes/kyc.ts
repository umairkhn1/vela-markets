import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { sha256 } from '../lib/crypto.js';
import { saveDataUrlImage, readPrivate } from '../lib/storage.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { rateLimit } from '../lib/rateLimit.js';
import { audit } from '../lib/audit.js';
import { notify } from '../lib/notify.js';
import { ageFromDob, isJurisdictionEligible, MIN_AGE, screenIdentity, checkRealMoneyEligibility, RESTRICTED_COUNTRIES } from '../services/compliance.js';
import { syncRealAccountLock } from '../services/accounts.js';

export const kycRouter = Router();
kycRouter.use(requireAuth);

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

kycRouter.get('/', async (req, res, next) => {
  try {
    const record = await prisma.kycRecord.findFirst({ where: { userId: req.user!.id }, orderBy: { createdAt: 'desc' } });
    const eligibility = await checkRealMoneyEligibility(req.user!.id);
    res.json({
      record: record
        ? {
            ...record,
            // document number and file paths are never returned to the client
            documentNumberHash: undefined,
            documentFrontPath: record.documentFrontPath ? 'stored' : null,
            documentBackPath: record.documentBackPath ? 'stored' : null,
            selfiePath: record.selfiePath ? 'stored' : null,
          }
        : null,
      eligibility,
      policy: { minAge: MIN_AGE, restrictedCountries: [...RESTRICTED_COUNTRIES].sort() },
    });
  } catch (e) {
    next(e);
  }
});

kycRouter.post(
  '/submit',
  rateLimit({ key: 'kyc-submit', limit: 5, windowSeconds: 3600 }),
  validate(
    z.object({
      legalName: z.string().min(3).max(120),
      dateOfBirth: isoDate,
      country: z.string().length(2).toUpperCase(),
      documentType: z.enum(['PASSPORT', 'NATIONAL_ID', 'DRIVING_LICENCE']),
      documentNumber: z.string().min(4).max(40),
      frontImage: z.string().min(50),
      backImage: z.string().min(50).optional(),
      selfieImage: z.string().min(50).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const body = req.body as {
        legalName: string; dateOfBirth: string; country: string; documentType: 'PASSPORT' | 'NATIONAL_ID' | 'DRIVING_LICENCE';
        documentNumber: string; frontImage: string; backImage?: string; selfieImage?: string;
      };
      const dob = new Date(`${body.dateOfBirth}T00:00:00Z`);
      if (Number.isNaN(dob.getTime())) throw badRequest('INVALID_DOB', 'Enter a valid date of birth');
      const age = ageFromDob(dob);
      if (age < MIN_AGE) throw badRequest('UNDERAGE', `You must be at least ${MIN_AGE} to open a trading account`);
      const jurisdictionOk = isJurisdictionEligible(body.country);
      if (!jurisdictionOk) {
        throw badRequest('JURISDICTION_RESTRICTED', 'Fixed-time trading is not offered to residents of this country');
      }

      const documentNumberHash = sha256(`${body.documentType}:${body.documentNumber.replace(/\s+/g, '').toUpperCase()}`);
      const duplicate = await prisma.kycRecord.findFirst({
        where: { documentNumberHash, userId: { not: req.user!.id }, status: { in: ['PENDING', 'APPROVED'] } },
      });
      if (duplicate) throw conflict('DUPLICATE_DOCUMENT', 'This document is already linked to another account');

      const frontPath = await saveDataUrlImage(req.user!.id, body.frontImage, 'front');
      const backPath = body.backImage ? await saveDataUrlImage(req.user!.id, body.backImage, 'back') : null;
      const selfiePath = body.selfieImage ? await saveDataUrlImage(req.user!.id, body.selfieImage, 'selfie') : null;

      const screening = await screenIdentity({ legalName: body.legalName, country: body.country, dob });

      const existing = await prisma.kycRecord.findFirst({ where: { userId: req.user!.id }, orderBy: { createdAt: 'desc' } });
      const data = {
        legalName: body.legalName,
        dateOfBirth: dob,
        country: body.country,
        documentType: body.documentType,
        documentNumberHash,
        documentFrontPath: frontPath,
        documentBackPath: backPath,
        selfiePath,
        status: 'PENDING',
        ageVerified: age >= MIN_AGE,
        jurisdictionOk,
        sanctionsResult: screening.result,
        sanctionsCheckedAt: screening.checkedAt,
        submittedAt: new Date(),
        rejectionReason: null,
      };

      const record = existing
        ? await prisma.kycRecord.update({ where: { id: existing.id }, data })
        : await prisma.kycRecord.create({ data: { userId: req.user!.id, ...data } });

      await prisma.profile.upsert({
        where: { userId: req.user!.id },
        create: { userId: req.user!.id, country: body.country, dateOfBirth: dob },
        update: { country: body.country, dateOfBirth: dob },
      });

      await audit({ actorId: req.user!.id, action: 'kyc.submitted', targetType: 'kyc', targetId: record.id, ip: req.ip });
      await notify(req.user!.id, 'KYC', 'Verification submitted', 'Your documents are queued for review. This usually takes a few minutes in the sandbox.');

      res.status(201).json({ ok: true, status: record.status, sanctions: screening.result, note: screening.note });
    } catch (e) {
      next(e);
    }
  },
);

/** Admin-only: stream a stored document. Every read is audited. */
kycRouter.get('/:id/documents/:side', requireRole('ADMIN', 'COMPLIANCE'), async (req, res, next) => {
  try {
    const record = await prisma.kycRecord.findUnique({ where: { id: req.params.id } });
    if (!record) throw notFound('KYC_NOT_FOUND');
    const side = req.params.side;
    const rel = side === 'front' ? record.documentFrontPath : side === 'back' ? record.documentBackPath : side === 'selfie' ? record.selfiePath : null;
    if (!rel) throw notFound('DOCUMENT_NOT_FOUND');
    const buf = await readPrivate(rel);
    await audit({ actorId: req.user!.id, actorRole: req.user!.role, action: 'kyc.document_viewed', targetType: 'kyc', targetId: record.id, meta: { side }, ip: req.ip });
    res.setHeader('Cache-Control', 'no-store');
    res.type(rel.endsWith('.png') ? 'image/png' : rel.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
    res.send(buf);
  } catch (e) {
    next(e);
  }
});

/** Admin review: approve or reject. Approval unlocks the real account only if every gate passes. */
kycRouter.post(
  '/:id/review',
  requireRole('ADMIN', 'COMPLIANCE'),
  validate(
    z.object({
      decision: z.enum(['APPROVE', 'REJECT']),
      reason: z.string().max(300).optional(),
      // An approval must carry a sanctions screening attestation. With a screening
      // provider configured this is produced automatically; otherwise a compliance
      // officer records the manual result here.
      sanctionsResult: z.enum(['CLEAR', 'HIT']).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const { decision, reason, sanctionsResult } = req.body as {
        decision: 'APPROVE' | 'REJECT';
        reason?: string;
        sanctionsResult?: 'CLEAR' | 'HIT';
      };
      const record = await prisma.kycRecord.findUnique({ where: { id: req.params.id } });
      if (!record) throw notFound('KYC_NOT_FOUND');
      if (decision === 'REJECT' && !reason) throw badRequest('REASON_REQUIRED', 'A rejection reason is required');
      if (decision === 'APPROVE' && sanctionsResult !== 'CLEAR') {
        throw badRequest(
          'SANCTIONS_ATTESTATION_REQUIRED',
          'Approval requires a clear sanctions / PEP screening result',
        );
      }

      const updated = await prisma.kycRecord.update({
        where: { id: record.id },
        data: {
          status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          rejectionReason: decision === 'REJECT' ? reason : null,
          ...(sanctionsResult
            ? { sanctionsResult, sanctionsCheckedAt: new Date() }
            : {}),
          reviewedBy: req.user!.id,
          reviewedAt: new Date(),
        },
      });
      await syncRealAccountLock(record.userId);
      await audit({ actorId: req.user!.id, actorRole: req.user!.role, action: `kyc.${decision.toLowerCase()}`, targetType: 'kyc', targetId: record.id, meta: { reason, sanctionsResult }, ip: req.ip });
      await notify(record.userId, 'KYC', decision === 'APPROVE' ? 'Identity verified' : 'Verification rejected', decision === 'APPROVE' ? 'Your identity has been verified.' : reason ?? 'Please resubmit with clearer documents.');
      res.json({ ok: true, record: { id: updated.id, status: updated.status } });
    } catch (e) {
      next(e);
    }
  },
);
