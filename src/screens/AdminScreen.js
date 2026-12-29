import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Line, Page, usd } from '../components/BackendScreen';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { backendGet, backendPost } from '../services/backendApi';

export default function AdminScreen({ navigation }) {
  const alert = useI18nAlert();
  const [data, setData] = useState(undefined);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [campaigns, missions, participations] = await Promise.all([
        backendGet('/admin/campaigns'), backendGet('/admin/missions'), backendGet('/admin/participations'),
      ]);
      setData({ campaigns, missions, participations });
    } catch {
      setData(null); // le serveur refuse les non administrateurs
    }
  }, []);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  const run = async (path, body) => {
    setBusy(true);
    try {
      await backendPost(path, body);
      await load();
    } catch (error) {
      alert('Meetly', error?.message || 'Action impossible.');
    } finally {
      setBusy(false);
    }
  };

  const choices = (path, yes, no) => (
    <>
      <Button label="Accepter" disabled={busy} onPress={() => run(path, yes)} />
      <Button danger label="Refuser" disabled={busy} onPress={() => run(path, no)} />
    </>
  );

  return (
    <Page title="Administration" navigation={navigation}>
      {data === undefined ? <Line>Chargement…</Line> : null}
      {data === null ? <Line>Accès réservé aux administrateurs.</Line> : null}
      {data && !data.campaigns.length && !data.missions.length && !data.participations.length ? <Line>Rien à valider.</Line> : null}
      {data?.campaigns.map((c) => (
        <Card key={c.id}>
          <Line strong raw>{c.advertiser.companyName} · {c.name}</Line>
          <Line raw>{c.headline}</Line>
          {c.linkUrl ? <Line raw>{c.linkUrl}</Line> : null}
          <Line raw>{usd(c.budgetMicros)}</Line>
          {choices(`/admin/campaigns/${c.id}/review`, { decision: 'APPROVED' }, { decision: 'REJECTED' })}
        </Card>
      ))}
      {data?.missions.map((m) => (
        <Card key={m.id}>
          <Line strong raw>{m.title}</Line>
          <Line raw>{m.description}</Line>
          <Line raw>{m.choices.join(' / ')}</Line>
          <Line raw>{usd(m.rewardMicros)} × {m.maxParticipants}</Line>
          {choices(`/admin/missions/${m.id}/review`, { approve: true }, { approve: false })}
        </Card>
      ))}
      {data?.participations.map((p) => (
        <Card key={p.id}>
          <Line strong raw>{p.mission.title}</Line>
          <Line raw>{p.proofUrl}</Line>
          {choices(`/admin/participations/${p.id}/decide`, { approve: true }, { approve: false })}
        </Card>
      ))}
    </Page>
  );
}
