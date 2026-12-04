'use client';

import { useState } from 'react';
import type { InsuranceDocument } from '@insurecore/shared';
import { api, errorMessage } from '@/lib/api';
import { formatDateTime, humanise } from '@/lib/format';
import { Badge } from './ui';

const DOCUMENT_TYPES = [
  'proof_of_loss',
  'identity',
  'police_report',
  'medical_report',
  'invoice',
  'photo',
  'policy_document',
  'other',
];

export function DocumentPanel({
  documents,
  claimId,
  policyId,
  onUploaded,
}: {
  documents: InsuranceDocument[];
  claimId?: string;
  policyId?: string;
  onUploaded?: () => void;
}) {
  const [documentType, setDocumentType] = useState('proof_of_loss');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('documentType', documentType);
      const path = claimId
        ? `/claims/${claimId}/documents`
        : `/policies/${policyId}/documents`;
      await api.upload(path, form);
      setFile(null);
      onUploaded?.();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function download(document: InsuranceDocument) {
    try {
      const blob = await api.download(document.id);
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = document.fileName;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <div>
      {error ? <div className="alert error">{errorMessage(error)}</div> : null}
      {documents.length === 0 ? (
        <p className="muted small">No documents uploaded.</p>
      ) : (
        <div className="table-wrap" style={{ marginBottom: 14 }}>
          <table>
            <thead><tr><th>File</th><th>Type</th><th>Status</th><th>Uploaded</th><th /></tr></thead>
            <tbody>
              {documents.map((document) => (
                <tr key={document.id}>
                  <td>{document.fileName}<div className="small muted">{Math.ceil(document.sizeBytes / 1024)} KB</div></td>
                  <td>{humanise(document.documentType)}</td>
                  <td><Badge value={document.status} /></td>
                  <td>{formatDateTime(document.createdAt)}</td>
                  <td><button type="button" className="btn secondary small" onClick={() => void download(document)}>Download</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form onSubmit={upload} className="row">
        <input
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          style={{ fontSize: '0.85rem' }}
        />
        <select className="select" style={{ maxWidth: 200 }} value={documentType} onChange={(e) => setDocumentType(e.target.value)}>
          {DOCUMENT_TYPES.map((type) => <option key={type} value={type}>{humanise(type)}</option>)}
        </select>
        <button className="btn small" type="submit" disabled={!file || busy}>{busy ? 'Uploading…' : 'Upload evidence'}</button>
      </form>
      <p className="small muted mt-1">PDF, PNG, JPEG or WebP up to 10 MB. Files are scanned before being accepted.</p>
    </div>
  );
}
