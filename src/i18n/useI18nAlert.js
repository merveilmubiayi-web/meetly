import { useCallback } from 'react';
import { showDialog } from '../utils/dialog';

// Même signature qu'avant : localizedAlert(title, message, buttons?, options?)
// mais rendu par DialogHost, donc visible aussi sur le web.
export function useI18nAlert() {
  // La traduction est faite par <DialogHost /> au moment d'afficher la boîte de dialogue.
  return useCallback((title, message, buttons) => {
    showDialog({ title, message, buttons });
  }, []);
}
