import { backendPost, backendPutBinary } from './backendApi';
import { supabase } from '../lib/supabase';

const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const DOWNLOAD_URL_CACHE_MS = 4 * 60 * 1000;
const downloadUrlCache = new Map();

function inferMimeType(fileName, suppliedType, blobType) {
  if (suppliedType) return suppliedType.toLowerCase();
  if (blobType) return blobType.toLowerCase();
  const extension = String(fileName || '').split('.').pop().toLowerCase();
  const types = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm',
    m4a: 'audio/mp4',
    pdf: 'application/pdf',
  };
  return types[extension] || '';
}

/**
 * Uploads a local Expo/React Native URI to the private Tigris bucket.
 * Never persist the short-lived upload/download URL; persist mediaAssetId or key.
 */
export async function uploadPrivateMedia(uri, {
  fileName = 'upload',
  mimeType,
  sizeBytes,
} = {}) {
  if (!uri) throw new Error('Aucun fichier à envoyer.');
  const localResponse = await fetch(uri);
  if (!localResponse.ok) throw new Error('Impossible de lire le fichier sélectionné.');
  const blob = await localResponse.blob();
  const contentType = inferMimeType(fileName, mimeType, blob.type);
  const actualSize = Number(sizeBytes || blob.size);

  if (!contentType) throw new Error('Le type de fichier n’est pas reconnu.');
  if (!Number.isSafeInteger(actualSize) || actualSize < 1 || actualSize > MAX_MEDIA_BYTES) {
    throw new Error('Le fichier doit peser entre 1 octet et 25 Mo.');
  }

  const upload = await backendPost('/media/upload-url', {
    fileName,
    mimeType: contentType,
    sizeBytes: actualSize,
  });

  if (!upload.uploadUrl || upload.method !== 'PUT' || !upload.mediaAssetId || !upload.key) {
    throw new Error('Le serveur a retourné des informations d’envoi invalides.');
  }

  // Send binary bytes through the authenticated API. This avoids browser CORS
  // failures against private Tigris bucket endpoints on the Vercel web app.
  const confirmation = await backendPutBinary(
    '/media/upload/' + encodeURIComponent(upload.mediaAssetId),
    blob,
    contentType,
  );
  if (confirmation.status !== 'READY') {
    throw new Error('Le fichier envoyé n’a pas été validé par le serveur.');
  }

  return {
    mediaAssetId: upload.mediaAssetId,
    key: upload.key,
    mimeType: contentType,
    sizeBytes: actualSize,
  };

  /* Legacy direct-to-Tigris upload path retained for reference only.
  const putResponse = await fetch(upload.uploadUrl, {
    method: 'PUT',
    headers: upload.headers || { 'Content-Type': contentType },
    body: blob,
  });
  if (!putResponse.ok) throw new Error('Le transfert vers le stockage privé a échoué.');
  const confirmation = await backendPost('/media/confirm-upload', {
    mediaAssetId: upload.mediaAssetId,
  });
  if (confirmation.status !== 'READY') {
    throw new Error('Le fichier envoyé n’a pas été validé par le serveur.');
  }

  return {
    mediaAssetId: upload.mediaAssetId,
    key: upload.key,
    mimeType: contentType,
    sizeBytes: actualSize,
  };
}

export async function getPrivateMediaDownloadUrl(key) {
  if (!key || typeof key !== 'string') throw new Error('Clé de média invalide.');
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const cacheKey = `${sessionData.session?.user?.id || 'anonymous'}:${key}`;
  const cached = downloadUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.url;
  const result = await backendPost('/media/download-url', { key });
  if (!result.downloadUrl) throw new Error('Le serveur n’a pas fourni de lien de lecture.');
  downloadUrlCache.set(cacheKey, { url: result.downloadUrl, expiresAt: Date.now() + DOWNLOAD_URL_CACHE_MS });
  return result.downloadUrl;
}

export async function resolveMediaReference(reference) {
  if (typeof reference !== 'string' || !reference) return null;
  if (!reference.startsWith('tigris://')) return reference;
  return getPrivateMediaDownloadUrl(reference.slice('tigris://'.length));
}
