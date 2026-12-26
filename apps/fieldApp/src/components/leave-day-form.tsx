import { useEffect, useState } from 'react';

import { useFormErrors } from '@/hooks/use-form-errors';
import { isRequestableLeave, LEAVE_OPTION, leaveErrorText, listLeaveTypes, requestLeave } from '@/lib/leave';
import { WORKING_TYPES, type WorkingType } from '@/lib/planning';
import { useOnline } from '@/offline';
import { useCachedSource } from '@/offline/cache';
import type { HrSnapshot } from '@/types/sync';

import { ChoiceChips } from './choice-chips';
import { FormField } from './form-field';
import { Notice } from './notice';
import { PrimaryButton } from './primary-button';
import { RangeCalendar } from './range-calendar';
import { OutletPicker } from './outlet-picker';
import { TextField } from './text-field';
import { ThemedText } from './themed-text';

type Props = {
  /** The tapped day (`YYYY-MM-DD`): chosen as the first day to start with. */
  date: string;
  /** The range is picked between today and the end of the month on screen. A longer leave is asked for on the Leave screen. */
  min: string;
  max: string;
  /** Days already on leave, and weekly offs and holidays. */
  taken: ReadonlySet<string>;
  isOff: (date: string) => boolean;
  /** The request went to the manager; `text` says so. */
  onSent: (text: string) => void;
  /** Present when the day can also be planned: choosing a working type again goes back to the plan. */
  onPickWorkingType?: ((type: WorkingType) => void) | undefined;
};

/**
 * "Leave" in a Tour Plan day's Working type (2026-11-30): an ordinary leave request — same approval, same balance — asked for from the day.
 * It is never stored as a working type of the plan. Proof files are added on the Leave screen. Needs the internet.
 */
export function LeaveDayForm({ date, min, max, taken, isOff, onSent, onPickWorkingType }: Props) {
  const online = useOnline();
  const hr = useCachedSource<HrSnapshot>('hr');
  const types = (hr.data?.leaveTypes ?? []).filter((t) => isRequestableLeave(t.name));
  const [picked, setPicked] = useState<string | null>(null);
  const typeId = picked ?? types[0]?.id ?? null;
  const [start, setStart] = useState(date);
  const [end, setEnd] = useState(date);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const fe = useFormErrors(['reason']);
  // Which leave types take proof (from the server): say where to attach it. Best effort; without it the line just isn't shown.
  const [proofTypeIds, setProofTypeIds] = useState<string[]>([]);
  useEffect(() => {
    if (!online) return;
    let alive = true;
    listLeaveTypes()
      .then((all) => alive && setProofTypeIds(all.filter((t) => t.allowsProof).map((t) => t.id)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [online]);

  const options = types.map((t) => {
    const left = hr.data?.balances.find((b) => b.leaveTypeId === t.id)?.availableDays;
    return { value: t.id, label: left === undefined ? t.name : `${t.name} (${left} left)` };
  });

  const send = async () => {
    if (!typeId) return setProblem('Choose a leave type.');
    if (!reason.trim()) return fe.fail({ reason: 'Say why you need the leave.' });
    setProblem(null);
    setBusy(true);
    try {
      await requestLeave({ leaveTypeId: typeId, startDate: start, endDate: end, reason: reason.trim() });
      onSent('Leave sent to your manager.');
    } catch (err) {
      setProblem(leaveErrorText(err, types.find((t) => t.id === typeId)?.name));
    } finally {
      setBusy(false);
    }
  };

  return (
    // No wrapper of its own: the sheet spaces the fields, as in the working-day form.
    <>
      <OutletPicker
        label="Working type"
        options={(onPickWorkingType ? [...WORKING_TYPES, LEAVE_OPTION] : [LEAVE_OPTION]).map((t) => ({ id: t.value, name: t.label }))}
        value={LEAVE_OPTION.value}
        emptyText=""
        onChange={(t) => t !== LEAVE_OPTION.value && onPickWorkingType?.(t as WorkingType)}
        disabled={busy}
      />
      {!online ? <Notice tone="info">You’re offline. Asking for leave needs the internet.</Notice> : null}
      <ThemedText type="smallBold">Leave type</ThemedText>
      {options.length === 0 ? (
        <ThemedText type="small">Connect to the internet once so your leave types can load.</ThemedText>
      ) : (
        <ChoiceChips options={options} value={typeId} onChange={setPicked} disabled={busy} wrap />
      )}
      <ThemedText type="smallBold">Dates</ThemedText>
      <RangeCalendar
        start={start}
        end={end}
        onChange={(from, to) => {
          setStart(from);
          setEnd(to);
        }}
        min={min}
        max={max}
        startPicked
        taken={taken}
        isOff={isOff}
        available={hr.data?.balances.find((b) => b.leaveTypeId === typeId)?.availableDays}
        disabled={busy}
      />
      <FormField form={fe} name="reason" outline={false}>
        <TextField
          label="Why do you need the leave?"
          value={reason}
          onChangeText={(v) => {
            setReason(v);
            fe.clear('reason');
          }}
          error={fe.errors.reason}
          multiline
          maxLength={1000}
          editable={!busy}
        />
      </FormField>
      {typeId && proofTypeIds.includes(typeId) ? (
        <ThemedText type="small" themeColor="textSecondary">
          You can attach proof to this leave on the Leave screen.
        </ThemedText>
      ) : null}
      {problem ? <Notice tone="danger">{problem}</Notice> : null}
      <PrimaryButton label="Send leave request" loading={busy} disabled={!online || !typeId} onPress={send} />
    </>
  );
}

