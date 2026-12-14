import { prisma } from '../db.js';
import { ApiError } from '../lib/errors.js';

/**
 * Jurisdiction policy for the fixed-time trading product.
 *
 * Fixed-time (binary) options are restricted or prohibited for retail clients in a
 * number of markets — notably the EEA/UK (permanent retail bans), the United States,
 * Canada, Australia, Israel, Turkey and others — and offering them without a local
 * licence is unlawful in most countries. This list is intentionally conservative and
 * must be reviewed by local counsel before any real-money activation.
 */
export const RESTRICTED_COUNTRIES = new Set([
  'US', 'CA', 'GB', 'AU', 'IL', 'TR', 'BE', 'FR', 'DE', 'ES', 'IT', 'NL', 'CY', 'MT', 'IE',
  'JP', 'KR', 'SG', 'HK', 'CN', 'AE', 'SA', 'QA', 'KW', 'BH', 'OM', 'NZ', 'CH', 'NO', 'SE',
  'DK', 'FI', 'PL', 'PT', 'GR', 'AT', 'LU', 'CZ', 'HU', 'RO', 'BG', 'HR', 'SK', 'SI', 'EE',
  'LV', 'LT', 'BR', 'MX', 'ZA', 'RU', 'BY', 'IR', 'KP', 'SY', 'CU', 'MM', 'AF', 'YE', 'LY',
  'SD', 'SS', 'SO', 'VE', 'ZW',
]);

export const MIN_AGE = 18;

export function ageFromDob(dob: Date): number {
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age -= 1;
  return age;
}

export function isJurisdictionEligible(country?: string | null) {
  if (!country) return false;
  return !RESTRICTED_COUNTRIES.has(country.toUpperCase());
}

/**
 * Sanctions / PEP screening hook.
 *
 * A real deployment must call a screening provider (Refinitiv World-Check, Dow Jones,
 * ComplyAdvantage, Sumsub, Sanction Scanner...) and store the signed result. No such
 * provider is configured here, so screening returns NOT_RUN and blocks real money —
 * we never pretend a check happened.
 */
export async function screenIdentity(_input: { legalName: string; country?: string | null; dob?: Date | null }) {
  const providerConfigured = Boolean(process.env.SANCTIONS_PROVIDER_API_KEY);
  if (!providerConfigured) {
    return { result: 'NOT_RUN' as const, provider: null, checkedAt: new Date(), note: 'No screening provider configured' };
  }
  return { result: 'NOT_RUN' as const, provider: null, checkedAt: new Date(), note: 'Provider adapter not implemented' };
}

export interface RealMoneyEligibility {
  eligible: boolean;
  reasons: string[];
  kycStatus: string;
  ageVerified: boolean;
  jurisdictionOk: boolean;
  sanctions: string;
  country: string | null;
}

export async function checkRealMoneyEligibility(userId: string): Promise<RealMoneyEligibility> {
  const [user, kyc] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, include: { profile: true } }),
    prisma.kycRecord.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } }),
  ]);
  const country = kyc?.country ?? user?.profile?.country ?? null;
  const ageVerified = Boolean(kyc?.ageVerified);
  const jurisdictionOk = kyc?.jurisdictionOk ?? isJurisdictionEligible(country);
  const sanctions = kyc?.sanctionsResult ?? 'NOT_RUN';
  const kycStatus = kyc?.status ?? 'NOT_STARTED';

  const reasons: string[] = [];
  if (kycStatus !== 'APPROVED') reasons.push('KYC_NOT_APPROVED');
  if (!ageVerified) reasons.push('AGE_NOT_VERIFIED');
  if (!jurisdictionOk) reasons.push('JURISDICTION_RESTRICTED');
  if (sanctions !== 'CLEAR') reasons.push('SANCTIONS_SCREENING_INCOMPLETE');

  return { eligible: reasons.length === 0, reasons, kycStatus, ageVerified, jurisdictionOk, sanctions, country };
}

export function assertRealMoneyEligible(elig: RealMoneyEligibility) {
  if (!elig.eligible) {
    throw new ApiError(403, 'NOT_ELIGIBLE_FOR_REAL_MONEY', 'Real-money access requires completed verification', {
      reasons: elig.reasons,
    });
  }
}
