import { supabase } from '../lib/supabase';

function isRemoteMediaUrl(value) {
  return typeof value === 'string' && /^https:\/\//i.test(value);
}

export async function uploadToCloudinary(uri, { resourceType = 'image', fileName = 'upload' } = {}) {
  if (!uri) throw new Error('Aucun fichier à envoyer.');

  const failures = [];
  try {
    const { data: signature, error: signatureError } = await supabase.functions.invoke('cloudinary-signature', {
      body: { resourceType },
    });

    if (signatureError) throw signatureError;
    if (!signature?.cloudName || !signature?.apiKey || !signature?.signature || !signature?.timestamp) {
      throw new Error('La fonction de signature Cloudinary est absente ou sa configuration est incomplète.');
    }

    const formData = new FormData();
    if (uri.startsWith('blob:') || uri.startsWith('data:')) {
      const response = await fetch(uri);
      if (!response.ok) throw new Error('Impossible de lire le fichier sélectionné.');
      const blob = await response.blob();
      formData.append('file', blob, fileName);
    } else {
      formData.append('file', {
        uri,
        name: fileName,
        type: resourceType === 'audio' ? 'audio/m4a' : resourceType === 'video' ? 'video/mp4' : 'image/jpeg',
      });
    }
    formData.append('api_key', signature.apiKey);
    formData.append('timestamp', String(signature.timestamp));
    formData.append('signature', signature.signature);
    if (signature.uploadPreset) formData.append('upload_preset', signature.uploadPreset);
    if (signature.folder) formData.append('folder', signature.folder);

    const uploadResponse = await fetch(
      `https://api.cloudinary.com/v1_1/${signature.cloudName}/${signature.resourceType || resourceType}/upload`,
      { method: 'POST', body: formData }
    );
    const result = await uploadResponse.json().catch(() => ({}));
    const cloudinaryUrl = result.secure_url || result.url;
    if (uploadResponse.ok && isRemoteMediaUrl(cloudinaryUrl)) return cloudinaryUrl;
    throw new Error(result.error?.message || 'Cloudinary a refusé le transfert.');
  } catch (error) {
    failures.push(`Cloudinary: ${error?.message || 'échec du transfert'}`);
    console.warn('Cloudinary upload failed:', error?.message || error);
  }

  try {
    let fileBody = uri;
    if (uri.startsWith('blob:') || uri.startsWith('data:') || typeof window !== 'undefined') {
      const response = await fetch(uri);
      if (!response.ok) throw new Error('Impossible de lire le fichier sélectionné.');
      fileBody = await response.blob();
    }
    const cleanFileName = `${resourceType}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const { data: storageData, error: storageErr } = await supabase.storage
      .from('media')
      .upload(`public/${cleanFileName}`, fileBody, {
        upsert: true,
        contentType: resourceType === 'audio' ? 'audio/m4a' : resourceType === 'video' ? 'video/mp4' : 'image/jpeg',
      });

    if (storageErr) throw storageErr;
    if (!storageData?.path) throw new Error('Le stockage Supabase n’a retourné aucun chemin.');
    const { data: publicUrlData } = supabase.storage.from('media').getPublicUrl(storageData.path);
    if (isRemoteMediaUrl(publicUrlData?.publicUrl)) return publicUrlData.publicUrl;
    throw new Error('Le stockage Supabase n’a pas fourni une adresse HTTPS valide.');
  } catch (error) {
    failures.push(`Supabase Storage: ${error?.message || 'échec du transfert'}`);
    console.warn('Supabase storage fallback failed:', error?.message || error);
  }

  // Never return a device-local URI: it is not durable or accessible to other users.
  throw new Error(`Le téléversement a échoué. ${failures.join(' ; ')}`);
}
