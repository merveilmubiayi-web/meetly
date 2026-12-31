import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card, Field, Line, Page, usd } from '../components/BackendScreen';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { buyPremium, getWallet, newKey, requestBadge, requestPayout, topUp } from '../services/paymentsApi';

const cents = (value) => Math.round(Number(String(value).replace(',', '.')) * 100);
const STATE = { PENDING: 'En attente', SUCCEEDED: 'Confirmé', FAILED: 'Échoué' };
const KIND = { CREDITS: 'Recharge', AD_BUDGET: 'Budget publicitaire', PAYOUT: 'Retrait' };

export default function StoreScreen({ navigation }) {
  const alert = useI18nAlert();
  const [data, setData] = useState(undefined);
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef(newKey());

  const load = useCallback(() => getWallet().then(setData).catch(() => setData(null)), []);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  const run = async (action, success) => {
    setBusy(true);
    try {
      await action();
      key.current = newKey();
      alert('Meetly', success);
    } catch (error) {
      alert('Meetly', error?.message || 'Action impossible.');
    }
    await load();
    setBusy(false);
  };

  const confirm = (title, message, action, success) => alert(title, message, [
    { text: 'Annuler', style: 'cancel' },
    { text: 'Confirmer', onPress: () => run(action, success) },
  ]);
  const body = () => ({ clientKey: key.current, amountCents: cents(amount), phone: phone.trim() });

  if (!data) {
    return (
      <Page title="Crédits et retraits" navigation={navigation}>
        <Line>{data === null ? 'Chargement impossible.' : 'Chargement…'}</Line>
        <Button label="Actualiser" onPress={load} />
      </Page>
    );
  }
  const off = busy || !data.enabled;

  return (
    <Page title="Crédits et retraits" navigation={navigation}>
      {!data.enabled ? <Card><Line>Les paiements ne sont pas encore ouverts.</Line></Card> : null}
      <Card>
        <Line>Crédits (non retirables)</Line>
        <Line strong raw>{usd(data.creditsMicros)}</Line>
        <Line>Gains disponibles</Line>
        <Line strong raw>{usd(data.availableMicros)}</Line>
        <Line>Gains en attente</Line>
        <Line raw>{usd(data.pendingMicros)}</Line>
        <Line>Retraits en cours</Line>
        <Line raw>{usd(data.payoutMicros)}</Line>
      </Card>
      <Card>
        <Line strong>Mobile Money</Line>
        <Field placeholder="Montant en $" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
        <Field placeholder="Numéro (+243…)" keyboardType="phone-pad" value={phone} onChangeText={setPhone} />
        <Button label="Acheter des crédits" disabled={off} onPress={() => confirm('Recharge', `${amount} $`, () => topUp({ ...body(), purpose: 'CREDITS' }), 'Demande envoyée. Confirmez sur votre téléphone.')} />
        <Button label="Recharger mon budget publicitaire" disabled={off} onPress={() => confirm('Budget publicitaire', `${amount} $`, () => topUp({ ...body(), purpose: 'AD_BUDGET' }), 'Demande envoyée. Confirmez sur votre téléphone.')} />
        <Button label="Retirer mes gains" disabled={off} onPress={() => confirm('Retrait', `${amount} $ → ${phone}. Des frais du prestataire peuvent s’appliquer.`, () => requestPayout(body()), 'Retrait demandé.')} />
        <Line raw>{`≥ ${usd(data.minPayoutMicros)}`}</Line>
      </Card>
      <Card>
        <Line strong>Meetly Premium</Line>
        <Line>30 jours sans publicité dans le fil, sans renouvellement automatique.</Line>
        {data.premiumUntil ? <Line raw>{new Date(data.premiumUntil).toLocaleDateString()}</Line> : null}
        <Button label="Acheter Premium (2,99 $)" disabled={off} onPress={() => confirm('Meetly Premium', '2,99 $', buyPremium, 'Premium activé.')} />
      </Card>
      <Card>
        <Line strong>Badge bleu</Line>
        <Line>10 $ de frais de dossier. Le badge n’est pas garanti ; les frais sont remboursés en crédits en cas de refus.</Line>
        <Button label="Demander le badge" disabled={off} onPress={() => confirm('Badge bleu', '10 $', requestBadge, 'Demande envoyée.')} />
      </Card>
      {data.payments.map((p) => (
        <Card key={p.id}>
          <Line strong>{KIND[p.purpose]}</Line>
          <Line>{STATE[p.status]}</Line>
          <Line raw>{`${usd(p.amountMicros)} · ${new Date(p.createdAt).toLocaleDateString()}`}</Line>
        </Card>
      ))}
    </Page>
  );
}
