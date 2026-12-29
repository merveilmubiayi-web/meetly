import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Field, Line, Page, STATUS, usd } from '../components/BackendScreen';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { backendGet, backendPost } from '../services/backendApi';

const EMPTY = { company: '', name: '', headline: '', link: '', budget: '', days: '', title: '', description: '', good: '', other: '', reward: '', places: '' };
const cents = (value) => Math.round(Number(String(value).replace(',', '.')) * 100);
const endDate = (days) => new Date(Date.now() + (Number(days) || 7) * 86_400_000).toISOString();

export default function BusinessScreen({ navigation }) {
  const alert = useI18nAlert();
  const [account, setAccount] = useState(undefined);
  const [campaigns, setCampaigns] = useState([]);
  const [missions, setMissions] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const set = (key) => (value) => setForm((all) => ({ ...all, [key]: value }));

  const load = useCallback(async () => {
    try {
      const me = await backendGet('/advertisers/me');
      const [c, m] = await Promise.all([backendGet('/campaigns'), backendGet('/missions/mine')]);
      setAccount(me); setCampaigns(c); setMissions(m);
    } catch {
      setAccount(null);
    }
  }, []);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  const run = async (path, body = {}) => {
    setBusy(true);
    try {
      await backendPost(path, body);
      await load();
      alert('Meetly', 'Enregistré.');
    } catch (error) {
      alert('Meetly', error?.message || 'Action impossible.');
    } finally {
      setBusy(false);
    }
  };

  if (account === undefined) return <Page title="Espace annonceur" navigation={navigation}><Line>Chargement…</Line></Page>;
  if (account === null) {
    return (
      <Page title="Espace annonceur" navigation={navigation}>
        <Card>
          <Line strong>Créer un compte professionnel</Line>
          <Field placeholder="Nom de l’entreprise" value={form.company} onChangeText={set('company')} />
          <Button label="Créer" disabled={busy || !form.company.trim()} onPress={() => run('/advertisers', { companyName: form.company.trim() })} />
          <Button label="Actualiser" onPress={load} />
        </Card>
      </Page>
    );
  }

  return (
    <Page title="Espace annonceur" navigation={navigation}>
      <Card>
        <Line strong raw>{account.companyName}</Line>
        <Line>Budget disponible</Line>
        <Line strong raw>{usd(account.availableMicros)}</Line>
      </Card>

      <Card>
        <Line strong>Nouvelle campagne</Line>
        <Field placeholder="Nom" value={form.name} onChangeText={set('name')} />
        <Field placeholder="Titre de l’annonce" value={form.headline} onChangeText={set('headline')} />
        <Field placeholder="Lien https:// (facultatif)" value={form.link} onChangeText={set('link')} />
        <Field placeholder="Budget en $" keyboardType="decimal-pad" value={form.budget} onChangeText={set('budget')} />
        <Field placeholder="Durée en jours" keyboardType="number-pad" value={form.days} onChangeText={set('days')} />
        <Button label="Créer le brouillon" disabled={busy} onPress={() => run('/campaigns', {
          name: form.name.trim(), headline: form.headline.trim(), linkUrl: form.link.trim() || undefined,
          budgetCents: cents(form.budget), startsAt: new Date().toISOString(), endsAt: endDate(form.days),
        })} />
      </Card>

      {campaigns.map((c) => (
        <Card key={c.id}>
          <Line strong raw>{c.name}</Line>
          <Line>{STATUS[c.status]}</Line>
          <Line raw>{usd(c.budgetMicros)}</Line>
          {c.status === 'DRAFT' ? <Button label="Envoyer en validation" disabled={busy} onPress={() => run(`/campaigns/${c.id}/submit`)} /> : null}
          {c.status === 'APPROVED' ? <Button label="Suspendre" disabled={busy} onPress={() => run(`/campaigns/${c.id}/pause`)} /> : null}
          {c.status === 'PAUSED' ? <Button label="Reprendre" disabled={busy} onPress={() => run(`/campaigns/${c.id}/resume`)} /> : null}
          {['APPROVED', 'PAUSED'].includes(c.status) ? <Button danger label="Terminer" disabled={busy} onPress={() => run(`/campaigns/${c.id}/end`)} /> : null}
        </Card>
      ))}

      <Card>
        <Line strong>Nouveau quiz sponsorisé</Line>
        <Field placeholder="Titre" value={form.title} onChangeText={set('title')} />
        <Field placeholder="Question" value={form.description} onChangeText={set('description')} />
        <Field placeholder="Bonne réponse" value={form.good} onChangeText={set('good')} />
        <Field placeholder="Mauvaise réponse" value={form.other} onChangeText={set('other')} />
        <Field placeholder="Récompense en $" keyboardType="decimal-pad" value={form.reward} onChangeText={set('reward')} />
        <Field placeholder="Nombre de participants" keyboardType="number-pad" value={form.places} onChangeText={set('places')} />
        <Field placeholder="Durée en jours" keyboardType="number-pad" value={form.days} onChangeText={set('days')} />
        <Button label="Créer le brouillon" disabled={busy || !form.good.trim() || !form.other.trim()} onPress={() => {
          const goodFirst = Math.random() < 0.5;
          const good = form.good.trim();
          const other = form.other.trim();
          run('/missions', {
            kind: 'QUIZ', title: form.title.trim(), description: form.description.trim(),
            choices: goodFirst ? [good, other] : [other, good], correctIndex: goodFirst ? 0 : 1,
            rewardCents: cents(form.reward), maxParticipants: Number(form.places), endsAt: endDate(form.days),
          });
        }} />
      </Card>

      {missions.map((m) => (
        <Card key={m.id}>
          <Line strong raw>{m.title}</Line>
          <Line>{STATUS[m.status]}</Line>
          <Line raw>{usd(m.rewardMicros)} × {m.maxParticipants}</Line>
          {m.status === 'DRAFT' ? <Button label="Envoyer en validation" disabled={busy} onPress={() => run(`/missions/${m.id}/submit`)} /> : null}
          {m.status === 'APPROVED' ? <Button danger label="Clôturer" disabled={busy} onPress={() => run(`/missions/${m.id}/close`)} /> : null}
        </Card>
      ))}
    </Page>
  );
}
