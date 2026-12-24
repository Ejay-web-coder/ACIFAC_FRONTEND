import { apiDelete, apiFetch, apiGet, apiPatch } from '../../lib/api';

// Settings > AFS: the Audited Financial Statement files of each year, for
// administrators only (backend src/afs, table audited_financial_statements).

export interface AfsFile {
  id: number;
  /** The year the statement covers. */
  year: number;
  title: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
  uploadedBy: string | null;
}

export const AFS_FIRST_YEAR = 2000;
/** Vercel takes at most 4.5 MB in one request; the server refuses more than 4 MB. */
export const AFS_MAX_BYTES = 4 * 1024 * 1024;
export const AFS_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pdf,.jpg,.jpeg,.png,.webp,.docx';

export const fetchAfsFiles = () => apiGet<{ data: AfsFile[] }>('/api/afs');
export const afsFilePath = (id: number) => `/api/afs/${id}/file`;

/** title: shown in the list (the file name without its extension when left out). */
export function uploadAfsFile(file: File, year: number, title?: string) {
  const form = new FormData();
  form.append('file', file);
  form.append('year', String(year));
  if (title) form.append('title', title);
  return apiFetch<{ data: AfsFile; message: string }>('/api/afs', { method: 'POST', body: form });
}

export const updateAfsFile = (id: number, patch: Partial<Pick<AfsFile, 'title' | 'year'>>) =>
  apiPatch<{ data: AfsFile; message: string }>(`/api/afs/${id}`, patch);
export const deleteAfsFile = (id: number) => apiDelete<{ success: boolean; message: string }>(`/api/afs/${id}`);
