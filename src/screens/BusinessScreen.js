import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Field, Line, Page, STATUS, usd } from '../components/BackendScreen';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { backendGet, backendPost } from '../services/backendApi';
import * as ImagePicker from 'expo-image-picker';
import { uploadPrivateMedia } from '../services/privateMedia';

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
  const [media, setMedia] = useState(null);
  const [kind, setKind] = useState('QUIZ');
  const [stats, setStats] = useState(null);
  const [polls, setPolls] = useState({});

  const pick = async (type) => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: [type === 'video' ? 'videos' : 'images'], quality: 0.8 });
    const asset = result.canceled ? null : result.assets?.[0];
    if (!asset) return;
    setBusy(true);
    try {
      const uploaded = await uploadPrivateMedia(asset.uri, {
        fileName: asset.fileName || (type === 'video' ? 'annonce.mp4' : 'annonce.jpg'), mimeType: asset.mimeType || undefined, sizeBytes: asset.fileSize,
      });
      setMedia({ type, url: `tigris://${uploaded.key}`, seconds: Math.ceil((asset.duration || 0) / 1000) });
    } catch (error) {
      alert('Meetly', error?.message || 'Envoi impossible.');
    } finally {
      setBusy(false);
    }
  };
  const set = (key) => (value) => setForm((all) => ({ ...all, [key]: value }));

  const load = useCallback(async () => {
    try {
      const me = await backendGet('/advertisers/me');
      const [c, m] = await Promise.all([backendGet('/campaigns'), backendGet('/missions/mine')]);
      setAccount(me); setCampaigns(c); setMissions(m);
      backendGet('/advertisers/dashboard').then(setStats).catch(() => {});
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
        <Button label="Choisir une image" disabled={busy} onPress={() => pick('image')} />
        <Button label="Choisir une vidéo" disabled={busy} onPress={() => pick('video')} />
        {media ? <Line>{media.type === 'video' ? 'Vidéo prête' : 'Image prête'}</Line> : null}
        {media?.type === 'video' && media.seconds >= 5 && media.seconds <= 60 ? (
          <Button label="Créer en publicité récompensée" disabled={busy} onPress={() => run('/campaigns', {
            name: form.name.trim(), headline: form.headline.trim(), budgetCents: cents(form.budget), startsAt: new Date().toISOString(),
            endsAt: endDate(form.days), rewarded: true, videoUrl: media.url, durationSeconds: media.seconds,
          })} />
        ) : null}
        <Button label="Créer le brouillon" disabled={busy} onPress={() => run('/campaigns', {
          imageUrl: media?.type === 'image' ? media.url : undefined, videoUrl: media?.type === 'video' ? media.url : undefined,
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
        <Line strong>Nouvelle mission</Line>
        {[['QUIZ', 'Quiz'], ['SURVEY', 'Sondage'], ['VISIT', 'Visite de page'], ['CREATIVE', 'Défi créatif']].map(([value, label]) => (
          <Button key={value} label={label} disabled={kind === value} onPress={() => setKind(value)} />
        ))}
        <Field placeholder="Titre" value={form.title} onChangeText={set('title')} />
        <Field placeholder="Description ou question" value={form.description} onChangeText={set('description')} />
        {kind === 'QUIZ' || kind === 'SURVEY' ? (
          <>
            <Field placeholder={kind === 'QUIZ' ? 'Bonne réponse' : 'Choix 1'} value={form.good} onChangeText={set('good')} />
            <Field placeholder={kind === 'QUIZ' ? 'Mauvaise réponse' : 'Choix 2'} value={form.other} onChangeText={set('other')} />
          </>
        ) : null}
        {kind === 'VISIT' ? <Field placeholder="Lien https://" value={form.link} onChangeText={set('link')} /> : null}
        <Field placeholder="Récompense en $" keyboardType="decimal-pad" value={form.reward} onChangeText={set('reward')} />
        <Field placeholder="Nombre de participants" keyboardType="number-pad" value={form.places} onChangeText={set('places')} />
        <Field placeholder="Durée en jours" keyboardType="number-pad" value={form.days} onChangeText={set('days')} />
        <Button label="Créer le brouillon" disabled={busy} onPress={() => {
          const good = form.good.trim();
          const other = form.other.trim();
          const goodFirst = Math.random() < 0.5;
          const choices = kind === 'QUIZ' ? (goodFirst ? [good, other] : [other, good]) : kind === 'SURVEY' ? [good, other] : undefined;
          run('/missions', {
            kind, title: form.title.trim(), description: form.description.trim(), choices,
            correctIndex: kind === 'QUIZ' ? (goodFirst ? 0 : 1) : undefined,
            linkUrl: kind === 'VISIT' ? form.link.trim() : undefined,
            rewardCents: cents(form.reward), maxParticipants: Number(form.places), endsAt: endDate(form.days),
          });
        }} />
      </Card>

      {stats?.campaigns.map((c) => (
        <Card key={`stats-${c.id}`}>
          <Line strong raw>{c.name}</Line>
          <Line>Impressions · Clics · Visionnages · Taux de clic</Line>
          <Line raw>{`${c.impressions} · ${c.clicks} · ${c.completions} · ${c.clickRate} %`}</Line>
          <Line>Dépensé · Coût par résultat</Line>
          <Line raw>{`${usd(c.spentMicros)} · ${c.costPerResultMicros ? usd(c.costPerResultMicros) : '—'}`}</Line>
        </Card>
      ))}

      {missions.map((m) => (
        <Card key={m.id}>
          <Line strong raw>{m.title}</Line>
          <Line>{STATUS[m.status]}</Line>
          <Line raw>{usd(m.rewardMicros)} × {m.maxParticipants}</Line>
          {m.kind === 'SURVEY' ? <Button label="Voir les résultats" onPress={() => backendGet(`/missions/${m.id}/results`).then((rows) => setPolls((all) => ({ ...all, [m.id]: rows }))).catch(() => {})} /> : null}
          {polls[m.id]?.map((row) => <Line key={row.choice} raw>{`${row.choice} : ${row.answers}`}</Line>)}
          {m.status === 'DRAFT' ? <Button label="Envoyer en validation" disabled={busy} onPress={() => run(`/missions/${m.id}/submit`)} /> : null}
          {m.status === 'APPROVED' ? <Button danger label="Clôturer" disabled={busy} onPress={() => run(`/missions/${m.id}/close`)} /> : null}
        </Card>
      ))}
    </Page>
  );
}
