import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { documentUploadMetaSchema } from '@insurecore/shared';
import { config } from '../../config.js';
import { BadRequestError } from '../../lib/errors.js';
import { authenticate } from '../../middleware/auth.js';
import { auditContextFrom } from '../../lib/audit.js';
import { created, ok } from '../../lib/http.js';
import { parseParams, parseQuery } from '../../lib/validation.js';
import { clientIp, userAgent } from '../../lib/http.js';
import { downloadDocument, rescanDocument, uploadDocument } from './service.js';

const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.storage.maxUploadBytes, files: 1, fields: 8 },
  fileFilter: (_req, file, callback) => {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      callback(new BadRequestError('Only PDF, PNG, JPEG and WebP evidence is accepted'));
      return;
    }
    callback(null, true);
  },
});

export const documentsRouter = Router();

const idParams = z.object({ id: z.uuid() });
const claimParams = z.object({ claimId: z.uuid() });
const policyParams = z.object({ policyId: z.uuid() });

documentsRouter.post('/claims/:claimId/documents', authenticate, upload.single('file'), async (req, res) => {
  const { claimId } = parseParams(req, claimParams);
  if (!req.file) throw new Error('A file is required');
  const meta = documentUploadMetaSchema.parse({
    documentType: req.body?.documentType,
    claimId,
  });
  const document = await uploadDocument({
    auth: req.auth!,
    file: req.file,
    claimId,
    documentType: meta.documentType,
    context: auditContextFrom(req),
  });
  return created(res, document);
});

documentsRouter.post('/policies/:policyId/documents', authenticate, upload.single('file'), async (req, res) => {
  const { policyId } = parseParams(req, policyParams);
  if (!req.file) throw new Error('A file is required');
  const meta = documentUploadMetaSchema.parse({
    documentType: req.body?.documentType,
    policyId,
  });
  const document = await uploadDocument({
    auth: req.auth!,
    file: req.file,
    policyId,
    documentType: meta.documentType,
    context: auditContextFrom(req),
  });
  return created(res, document);
});

documentsRouter.get('/documents/:id/content', authenticate, async (req, res) => {
  const { id } = parseParams(req, idParams);
  const query = parseQuery(req, z.object({ redirect: z.enum(['true', 'false']).optional() }));
  const result = await downloadDocument(req.auth!, id, {
    ip: clientIp(req),
    userAgent: userAgent(req),
    preferRedirect: query.redirect === 'true',
  });
  if ('url' in result) {
    return ok(res, { url: result.url, expiresInSeconds: result.expiresInSeconds });
  }
  res.setHeader('content-type', result.mimeType);
  res.setHeader('content-length', String(result.sizeBytes));
  res.setHeader('content-disposition', `attachment; filename="${result.fileName.replace(/["\r\n]/g, '')}"`);
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('cache-control', 'private, no-store');
  result.stream.pipe(res);
  return undefined;
});

documentsRouter.post('/documents/:id/rescan', authenticate, async (req, res) => {
  const { id } = parseParams(req, idParams);
  const result = await rescanDocument(req.auth!, id, auditContextFrom(req));
  return ok(res, result);
});
