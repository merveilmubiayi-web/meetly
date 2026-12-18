let sequence = 0;

// supabase.channel(nom) renvoie le canal existant quand le nom est déjà pris, et .on() échoue alors
// (« cannot add postgres_changes callbacks after subscribe() »). Chaque écran monté reçoit donc son
// propre nom. À réserver aux canaux postgres_changes : broadcast et presence exigent un nom partagé.
export const uniqueChannelName = (base) => {
  sequence += 1;
  return `${base}:${sequence}`;
};
