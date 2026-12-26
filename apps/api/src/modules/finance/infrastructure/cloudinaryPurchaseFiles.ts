import { AppError } from '@/shared/errors/AppError.js';
import { cloudinaryClient } from '@/shared/storage/cloudinary.js';
import type { PurchaseFileStoragePort } from '../domain/purchase.js';

export class CloudinaryPurchaseFiles implements PurchaseFileStoragePort {
  constructor(private readonly folder = 'purchases') {}

  upload(file: Buffer, purchaseId: string): Promise<{ url: string; publicId: string }> {
    const cloudinary = cloudinaryClient();
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({ folder: `edhas/${this.folder}/${purchaseId}`, resource_type: 'auto' }, (error, result) => {
        if ((error as { http_code?: number } | undefined)?.http_code === 400) return reject(AppError.badRequest('That file could not be read. Check it opens, then upload it again.', { field: 'file' }));
        if (error || !result) return reject(AppError.internal('INTERNAL', { reason: 'PURCHASE_FILE_UPLOAD_FAILED' }, error));
        resolve({ url: result.secure_url, publicId: result.public_id });
      });
      stream.end(file);
    });
  }

  async remove(publicId: string): Promise<void> {
    const result = await cloudinaryClient().uploader.destroy(publicId);
    if (result.result !== 'ok' && result.result !== 'not found') throw AppError.internal('INTERNAL', { reason: 'PURCHASE_FILE_DELETE_FAILED', publicId });
  }
}
