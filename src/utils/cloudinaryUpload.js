import { supabase } from '../lib/supabase';

// Cloudinary is temporarily disabled. Media uploads go directly to Supabase Storage.
export async function uploadToStorage(uri, { resourceType = 'image', fileName = 'upload' } = {}) {
  if (!uri) return '';

  try {
    let fileBody = uri;
    if (uri.startsWith('blob:') || uri.startsWith('data:') || typeof window !== 'undefined') {
      const response = await fetch(uri);
      if (!response.ok) throw new Error(`Impossible de lire le média (${response.status}).`);
      fileBody = await response.blob();
    }

    const extension = fileName.includes('.') ? fileName.split('.').pop() : (
      resourceType === 'audio' ? 'm4a' : resourceType === 'video' ? 'mp4' : 'jpg'
    );
    const cleanFileName = `${resourceType}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${extension}`;
    const contentType = resourceType === 'audio'
      ? 'audio/mp4'
      : resourceType === 'video'
        ? 'video/mp4'
        : 'image/jpeg';

    const { data, error } = await supabase.storage
      .from('media')
      .upload(`public/${cleanFileName}`, fileBody, {
        upsert: false,
        contentType,
      });

    if (error) throw error;
    if (!data?.path) throw new Error('Supabase Storage n’a retourné aucun chemin de fichier.');

    const { data: publicData } = supabase.storage.from('media').getPublicUrl(data.path);
    if (!publicData?.publicUrl) throw new Error('Impossible de générer l’URL publique du média.');
    return publicData.publicUrl;
  } catch (error) {
    console.error('Supabase Storage upload failed:', error?.message || error);
    throw error;
  }
}
