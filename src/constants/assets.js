export const DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=200&h=200&q=80';
export const DEFAULT_COVER = 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1200&h=400&q=80';
export const DEFAULT_THUMBNAIL = 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=600&q=80';

export const getAvatarUri = (avatarUrl, name = 'User') => {
  if (typeof avatarUrl === 'string' && avatarUrl.trim().length > 0) {
    try {
      const parsedUrl = new URL(avatarUrl);
      const isHttpUrl = parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:';
      if (isHttpUrl && parsedUrl.hostname.toLowerCase() !== 'via.placeholder.com') {
        return avatarUrl;
      }
    } catch {
      // Invalid or relative URLs fall back to a generated avatar.
    }
  }
  const displayName = typeof name === 'string' ? name : 'User';
  const safeName = encodeURIComponent(displayName.trim().slice(0, 15) || 'User');
  return `https://ui-avatars.com/api/?background=a613c4&color=fff&bold=true&name=${safeName}`;
};


const COVER_COLORS = ['#3a0f4d', '#10384d', '#4d1030', '#0f4d38', '#4d380f', '#1f1f5c'];

// Couleur de couverture stable (même nom = même couleur) quand le profil n'a pas de photo de couverture.
export const getCoverColor = (seed) => {
  const text = String(seed || 'meetly');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) | 0;
  }
  return COVER_COLORS[Math.abs(hash) % COVER_COLORS.length];
};