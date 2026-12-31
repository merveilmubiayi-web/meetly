import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Line, Page, usd } from '../components/BackendScreen';
import { backendGet } from '../services/backendApi';

export default function CreatorEarningsScreen({ navigation }) {
  const [data, setData] = useState(undefined);
  const load = useCallback(() => backendGet('/creator/earnings').then(setData).catch(() => setData(null)), []);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  const stat = (label, value) => (
    <Card>
      <Line>{label}</Line>
      <Line strong raw>{value}</Line>
    </Card>
  );

  return (
    <Page title="Revenus créateur" navigation={navigation}>
      {data === undefined ? <Line>Chargement…</Line> : null}
      {data === null ? <Line>Chargement impossible.</Line> : null}
      {data ? (
        <>
          <Card>
            <Line>{data.eligible ? 'Votre compte est éligible au partage publicitaire.' : 'Votre compte n’est pas encore éligible au partage publicitaire.'}</Line>
            <Line raw>{data.sharePercent} %</Line>
          </Card>
          {stat('Revenus du mois', `${usd(data.monthMicros)} · ${data.monthViews}`)}
          {stat('Revenus cumulés', `${usd(data.totalMicros)} · ${data.totalViews}`)}
          {stat('En attente de validation', usd(data.pendingMicros))}
          {stat('Disponible', usd(data.availableMicros))}
        </>
      ) : null}
      <Button label="Actualiser" onPress={load} />
    </Page>
  );
}
