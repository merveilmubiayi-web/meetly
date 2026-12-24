export const LIVE_CATEGORIES = [
  ['business', '💼 Business & Tontine'], ['music', '🎵 Musique & Culture'], ['talk', '🗣️ Discussion libre'],
  ['education', '💡 Éducation'], ['gaming', '🎮 Gaming'], ['startup', '🚀 Entrepreneuriat'],
];
export const categoryLabel = (key) => LIVE_CATEGORIES.find(([id]) => id === key)?.[1] || null;
