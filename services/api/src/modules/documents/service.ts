import type { Readable } from 'node:stream';
import type { InsuranceDocument } from '@insurecore/shared';
import { queryOne, query } from '../../db/pool.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../lib/errors.js';
import { recordAuditStandalone, auditContextForService, type AuditContext } from '../../lib/audit.js';
import { sha256Hex } from '../../lib/crypto.js';
import { mapDocument, type DocumentRow } from '../../lib/serializers.js';
import type { AuthContext } from '../../lib/authContext.js';
import { buildStorageKey, storage } from '../../lib/storage.js';
import { config } from '../../config.js';
import { loadClaimRow, canAccessClaim, maybeAdvanceCompleteness } from '../claims/service.js';
import { loadPolicyById, canAccessPolicy } from '../policies/service.js';
import { enqueueDocumentScan } from '../../services/jobs/documentQueue.js';
import { logger } from '../../lib/logger.js';

export interface UploadInput {
  auth: AuthContext;
  file: Express.Multer.File;
  claimId?: string;
  policyId?: string;
  documentType: InsuranceDocument['documentType'];
  context: AuditContext;
}

function canUploadToClaim(auth: AuthContext, row: Awaited<ReturnType<typeof loadClaimRow>>): boolean {
  if (auth.role === 'admin' || auth.role === 'claims_officer') return true;
  if (auth.role === 'policyholder') return row.customer_user_id === auth.userId;
  if (auth.role === 'agent') return row.customer_agent_id === auth.userId;
  return false;
}

function canUploadToPolicy(auth: AuthContext, row: Awaited<ReturnType<typeof loadPolicyById>>): boolean {
  if (auth.role === 'admin' || auth.role === 'underwriter') return true;
  if (auth.role === 'policyholder') return row.customer_user_id === auth.userId;
  if (auth.role === 'agent') return row.customer_agent_id === auth.userId;
  return false;
}

export async function uploadDocument(input: UploadInput): Promise<InsuranceDocument> {
  const { auth, file, claimId, policyId, documentType, context } = input;
  if (!claimId && !policyId) throw new BadRequestError('Attach the document to a claim or policy');
  if (claimId && policyId) throw new BadRequestError('A document can only belong to one parent');

  if (claimId) {
    const claim = await loadClaimRow(claimId);
    if (!canUploadToClaim(auth, claim)) throw new ForbiddenError('You cannot upload evidence for this claim');
    if (['settled', 'closed', 'withdrawn'].includes(claim.status)) {
      throw new ConflictError('This claim no longer accepts new evidence');
    }
  }
  if (policyId) {
    const policy = await loadPolicyById(policyId);
    if (!canUploadToPolicy(auth, policy)) throw new ForbiddenError('You cannot upload documents for this policy');
  }

  const sha256 = sha256Hex(file.buffer);
  const existing = await queryOne<DocumentRow>(
    `SELECT * FROM documents
      WHERE sha256 = $1 AND claim_id IS NOT DISTINCT FROM $2 AND policy_id IS NOT DISTINCT FROM $3
      LIMIT 1`,
    [sha256, claimId ?? null, policyId ?? null],
  );
  if (existing) return mapDocument(existing);

  const fileName = file.originalname.replace(/[\r\n"]/g, '').slice(0, 255) || 'evidence';
  const key = buildStorageKey(claimId ? 'claims' : 'policies', (claimId ?? policyId)!, fileName);
  await storage.save(key, file.buffer, file.mimetype);

  const inserted = await queryOne<DocumentRow>(
    `INSERT INTO documents
       (claim_id, policy_id, uploaded_by, document_type, file_name, mime_type, size_bytes,
        storage_key, sha256, status, scan_result)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'scanning','{}'::jsonb)
     RETURNING *`,
    [
      claimId ?? null,
      policyId ?? null,
      auth.userId,
      documentType,
      fileName,
      file.mimetype,
      file.size,
      key,
      sha256,
    ],
  );
  const document = inserted!;

  await recordAuditStandalone(context, {
    action: 'document.uploaded',
    entityType: 'document',
    entityId: document.id,
    after: {
      claimId: claimId ?? null,
      policyId: policyId ?? null,
      documentType,
      fileName,
      sha256,
      sizeBytes: file.size,
    },
  });

  if (config.jobs.enabled) {
    const queued = await enqueueDocumentScan(document.id);
    if (!queued) await scanDocument(document.id);
  } else {
    await scanDocument(document.id);
  }

  const refreshed = await queryOne<DocumentRow>('SELECT * FROM documents WHERE id = $1', [document.id]);
  return mapDocument(refreshed ?? document);
}

const MAGIC: Array<{ mime: string; check: (buffer: Buffer) => boolean }> = [
  { mime: 'application/pdf', check: (buffer) => buffer.subarray(0, 5).toString('ascii') === '%PDF-' },
  {
    mime: 'image/png',
    check: (buffer) => buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  { mime: 'image/jpeg', check: (buffer) => buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
  {
    mime: 'image/webp',
    check: (buffer) =>
      buffer.length > 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP',
  },
];

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * Simulated antivirus/content scanner. In production this is a ClamAV sidecar
 * or object-storage malware scan; the contract (status + scan_result) is the
 * same, and the worker makes it asynchronous and retryable.
 */
export async function scanDocument(documentId: string): Promise<InsuranceDocument['status']> {
  const document = await queryOne<DocumentRow & { storage_key: string }>(
    'SELECT * FROM documents WHERE id = $1',
    [documentId],
  );
  if (!document) throw new NotFoundError('Document');
  if (document.status === 'clean' || document.status === 'quarantined') return document.status;

  const buffer = await readAll(await storage.read(document.storage_key));
  const signatures: string[] = [];
  if (buffer.includes(Buffer.from(EICAR))) signatures.push('EICAR-Test-File');

  const magic = MAGIC.find((entry) => entry.check(buffer));
  if (!magic) signatures.push('unrecognised-file-signature');
  if (magic && magic.mime !== document.mime_type) signatures.push('declared-mime-mismatch');
  if (buffer.length > config.storage.maxUploadBytes) signatures.push('file-too-large');
  if (buffer.length !== Number(document.size_bytes)) signatures.push('size-mismatch');

  const status: InsuranceDocument['status'] = signatures.length ? 'quarantined' : 'clean';
  const scanResult = {
    scanner: 'insurecore-scan-sim',
    scannedAt: new Date().toISOString(),
    signatures,
    detectedMime: magic?.mime ?? 'unknown',
  };

  await query(
    `UPDATE documents SET status = $2, scan_result = $3 WHERE id = $1`,
    [documentId, status, JSON.stringify(scanResult)],
  );

  await recordAuditStandalone(auditContextForService(null), {
    action: `document.${status === 'clean' ? 'scan_passed' : 'quarantined'}`,
    entityType: 'document',
    entityId: documentId,
    after: { status, signatures },
  });

  if (status === 'clean' && document.claim_id) {
    await maybeAdvanceCompleteness(document.claim_id, document.uploaded_by);
  }
  if (status === 'quarantined') {
    logger.warn({ documentId, signatures }, 'Document quarantined by scanner');
  }
  return status;
}

async function logAccess(
  documentId: string,
  userId: string | null,
  action: 'download' | 'denied',
  ip: string | null,
  userAgentValue: string | null,
): Promise<void> {
  await query(
    `INSERT INTO document_access_log (document_id, user_id, action, ip, user_agent)
     VALUES ($1,$2,$3,$4,$5)`,
    [documentId, userId, action, ip, userAgentValue],
  );
}

async function assertDocumentAccess(
  auth: AuthContext,
  document: DocumentRow,
  ip: string | null,
  ua: string | null,
): Promise<void> {
  try {
    if (document.claim_id) {
      const claim = await loadClaimRow(document.claim_id);
      if (!canAccessClaim(auth, claim)) throw new ForbiddenError('You do not have access to this document');
    } else if (document.policy_id) {
      const policy = await loadPolicyById(document.policy_id);
      if (!canAccessPolicy(auth, policy)) throw new ForbiddenError('You do not have access to this document');
    } else {
      throw new ForbiddenError('This document has no accessible parent record');
    }
  } catch (error) {
    await logAccess(document.id, auth.userId, 'denied', ip, ua);
    throw error;
  }
}

export async function downloadDocument(
  auth: AuthContext,
  documentId: string,
  options: { ip: string | null; userAgent: string | null; preferRedirect: boolean },
): Promise<
  | { stream: Readable; mimeType: string; sizeBytes: number; fileName: string }
  | { url: string; expiresInSeconds: number }
> {
  const document = await queryOne<DocumentRow & { storage_key: string }>(
    'SELECT * FROM documents WHERE id = $1',
    [documentId],
  );
  if (!document) throw new NotFoundError('Document');
  await assertDocumentAccess(auth, document, options.ip, options.userAgent);
  if (document.status !== 'clean') {
    throw new ConflictError('This document has not passed the security scan and cannot be downloaded');
  }

  await logAccess(document.id, auth.userId, 'download', options.ip, options.userAgent);

  if (options.preferRedirect && config.storage.driver === 's3') {
    const url = await storage.signedUrl(document.storage_key, 300);
    if (url) return { url, expiresInSeconds: 300 };
  }

  return {
    stream: await storage.read(document.storage_key),
    mimeType: document.mime_type,
    sizeBytes: Number(document.size_bytes),
    fileName: document.file_name,
  };
}

export async function rescanDocument(
  auth: AuthContext,
  documentId: string,
  context: AuditContext,
): Promise<{ documentId: string; status: InsuranceDocument['status'] }> {
  if (auth.role !== 'admin' && auth.role !== 'claims_officer') {
    throw new ForbiddenError('Only a claims officer or administrator can trigger a rescan');
  }
  const document = await queryOne<DocumentRow>('SELECT * FROM documents WHERE id = $1', [documentId]);
  if (!document) throw new NotFoundError('Document');
  await query('UPDATE documents SET status = $2, scan_result = scan_result WHERE id = $1', [documentId, 'scanning']);
  const queued = config.jobs.enabled ? await enqueueDocumentScan(documentId) : false;
  if (!queued) await scanDocument(documentId);
  await recordAuditStandalone(context, {
    action: 'document.rescan_requested',
    entityType: 'document',
    entityId: documentId,
    after: { previousStatus: document.status },
  });
  const refreshed = await queryOne<DocumentRow>('SELECT * FROM documents WHERE id = $1', [documentId]);
  return { documentId, status: refreshed?.status ?? 'scanning' };
}
