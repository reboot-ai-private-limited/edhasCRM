import { useState } from 'react';
import { View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { ApiError, NetworkError } from '@/lib/api';
import { correctDoctorSales, type DoctorSalesMonth } from '@/lib/doctor-sales';

import { Notice } from './notice';
import { PrimaryButton } from './primary-button';
import { TextField } from './text-field';
import { ThemedText } from './themed-text';

/** A manager changes units still waiting for approval, with a reason. */
export function DoctorSalesCorrect({ data, onDone }: { data: DoctorSalesMonth; onDone: (changed: boolean) => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const save = async () => {
    const lines = data.doctors.flatMap((d) =>
      d.lines.flatMap((l) => {
        const t = typed[`${d.doctorId}:${l.product.id}`];
        return t === undefined || Number(t || 0) === l.qty ? [] : [{ doctorId: d.doctorId, productId: l.product.id, qty: Number(t || 0) }];
      }),
    );
    if (lines.length === 0) return onDone(false);
    if (reason.trim().length < 3) return setProblem('Say why you are changing the figures.');
    setBusy(true);
    try {
      await correctDoctorSales(data.userId, data.month, reason, lines);
      onDone(true);
    } catch (err) {
      setProblem(err instanceof ApiError || err instanceof NetworkError ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: Spacing.two }}>
      {data.doctors.map((d) => (
        <View key={d.doctorId} style={{ gap: Spacing.one }}>
          <ThemedText type="smallBold">{d.name}</ThemedText>
          {d.lines.map((l) => {
            const k = `${d.doctorId}:${l.product.id}`;
            return <TextField key={k} label={l.product.name} keyboardType="number-pad" value={typed[k] ?? String(l.qty)} onChangeText={(t) => setTyped({ ...typed, [k]: t.replace(/[^0-9]/g, '') })} />;
          })}
        </View>
      ))}
      <TextField label="Why are you changing them?" value={reason} onChangeText={setReason} />
      {problem ? <Notice tone="danger">{problem}</Notice> : null}
      <PrimaryButton label="Save correction" loading={busy} disabled={busy} onPress={() => void save()} />
      <PrimaryButton label="Cancel" variant="text" disabled={busy} onPress={() => onDone(false)} />
    </View>
  );
}
