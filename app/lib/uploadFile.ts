/**
 * Local upload metadata utility.
 *
 * This standalone Insight Engine keeps uploaded files in browser memory.
 * It does not upload data to a remote service, require cloud credentials,
 * or request broad local-filesystem access.
 */

export interface UploadMeta {
  uid: string;
  timestamp: number;
  fileName: string;
  fileUrl: string;
  type: 'analysis' | 'ticket';
}

const ALLOWED_EXTENSIONS = ['.csv', '.xlsx', '.xls'];

function validateFileType(file: File): void {
  const name = file.name.toLowerCase();
  const valid = ALLOWED_EXTENSIONS.some((extension) => name.endsWith(extension));

  if (!valid) {
    throw new Error(
      `Invalid file type. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`
    );
  }
}

export async function uploadFile(
  file: File
): Promise<Omit<UploadMeta, 'type'>> {
  validateFileType(file);

  const uid = crypto.randomUUID();
  const timestamp = Date.now();
  const fileName = `${uid}-${file.name}`;
  const fileUrl = URL.createObjectURL(file);

  return {
    uid,
    timestamp,
    fileName,
    fileUrl,
  };
}
