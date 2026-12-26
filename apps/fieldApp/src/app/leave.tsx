import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { router } from 'expo-router';

import { ApprovalHistory } from '@/components/approval-history';
import { ChoiceChips } from '@/components/choice-chips';
import { FormField } from '@/components/form-field';
import { LeaveProof } from '@/components/leave-proof';
import { Notice } from '@/components/notice';
import { PrimaryButton } from '@/components/primary-button';
import { RangeCalendar } from '@/components/range-calendar';
import { Skeleton } from '@/components/skeleton';
import { ScreenShell } from '@/components/screen-shell';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { CardSection, IconChip, InfoCard, Meter, Pill, sym } from '@/components/ui-cards';
import { Spacing, type Accent } from '@/constants/theme';
import { useDayGate } from '@/hooks/use-day-gate';
import { useWindowed } from '@/hooks/use-windowed';
import { useFormErrors } from '@/hooks/use-form-errors';
import {
  addLeaveProof,
  editLeave,
  isRequestableLeave,
  LEAVE_EDITABLE,
  leaveErrorText,
  listLeaveTypes,
  listMyLeaves,
  MAX_PROOF_FILES,
  requestLeave,
  withdrawLeave,
  type LeaveView,
} from '@/lib/leave';
import { formatSize, pickProofFile, type PickedProof } from '@/lib/proof-picker';
import { getApproval, type ApprovalDetail } from '@/lib/approvals';
import { getRejectionReason } from '@/lib/planning';
import { useOnline } from '@/offline';
import { useCachedSource } from '@/offline/cache';
import { addDays, prettyDay, prettyMonth, weeklyOffLabel } from '@/offline/day';
import type { HrSnapshot, PlanningSnapshot } from '@/types/sync';

const STATUS_TEXT: Record<string, string> = {
  SUBMITTED: 'Waiting for your manager',
  MANAGER_APPROVED: 'Approved by your manager, waiting for HR',
  APPROVED: 'Approved',
  REJECTED: 'Rejected — change it and send it again',
  WITHDRAWN: 'Withdrawn',
  REOPENED: 'Reopened — change it and send it again',
};

/** The request form's fields top to bottom, so a failed send scrolls to the first one with a problem. */
const FIELD_ORDER = ['type', 'end', 'reason'];

type Msg = { tone: 'danger' | 'success' | 'info'; text: string };

/**
 * Leave (PRD §6.2): your balances, a request, and what happened to the ones you sent. Available even
 * while your account is blocked. Requesting, changing and withdrawing need the internet; the balances
 * show from the last sync. The server counts the days (weekly offs and holidays don't count), checks
 * the balance, and sends the request to your manager, then HR. A leave may be for a past date; only a finalized salary stops it.
 */
export default function LeaveScreen() {
  const { today } = useDayGate();
  const online = useOnline();
  const hr = useCachedSource<HrSnapshot>('hr');

  const [leaves, setLeaves] = useState<LeaveView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<LeaveView | 'new' | null>(null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);
  const fe = useFormErrors(FIELD_ORDER);
  // Which leave types take proof (from the server), and the files chosen on the form before it is sent.
  const [proofTypeIds, setProofTypeIds] = useState<Set<string>>(new Set());
  const [chosen, setChosen] = useState<PickedProof[]>([]);
  const [pickError, setPickError] = useState<string | null>(null);

  const allTypes = hr.data?.leaveTypes ?? [];
  // A new request is for Casual, Sick or Earned leave (not Loss of Pay). The type of a leave already made is kept, so it can still be changed and sent again.
  const types = allTypes.filter((t) => isRequestableLeave(t.name));
  // A leave may start in the past, back to the start of the leave year (docs/mobile/leave.md rule 6); only a finalized salary stops it.
  // An older server sends no `leaveYearFrom`, and there a leave still can't start before today.
  const earliest = hr.data?.leaveYearFrom ?? today;

  // Days already on another leave still in play can't be picked again; this month's and next month's holidays are marked.
  const takenDays = new Set<string>();
  for (const l of leaves ?? []) {
    if ((l.status !== 'SUBMITTED' && l.status !== 'MANAGER_APPROVED' && l.status !== 'APPROVED') || (editing && editing !== 'new' && editing.id === l.id)) continue;
    for (let d = l.startDate; d <= l.endDate; d = addDays(d, 1)) takenDays.add(d);
  }
  const planning = useCachedSource<PlanningSnapshot>('planning');
  const holidays = new Set((planning.data?.planOffDays ?? []).filter((d) => d.reason === 'HOLIDAY').map((d) => d.date));

  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((k) => k + 1);

  useEffect(() => {
    if (!online) return;
    let alive = true;
    listLeaveTypes()
      .then((all) => alive && setProofTypeIds(new Set(all.filter((t) => t.allowsProof).map((t) => t.id))))
      .catch(() => undefined);
    (async () => {
      try {
        const list = await listMyLeaves();
        if (!alive) return;
        setLeaves(list);
        setLoadError(null);
        // Why a rejected leave was sent back.
        for (const l of list) {
          if (l.status === 'REJECTED' && l.approval) {
            getRejectionReason(l.approval.requestId)
              .then((r) => alive && r && setReasons((prev) => ({ ...prev, [l.id]: r })))
              .catch(() => undefined);
          }
        }
      } catch (err) {
        if (alive) setLoadError(leaveErrorText(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, [online, reloadKey]);

  // The year's leaves, newest first, grouped by the month they start in; a leave's approval trail opens on request.
  // One list with one filter row, All first (decision 2026-11-18); the leave of the team is under Team, not here.
  const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const groupOf = (status: string) => (status === 'APPROVED' ? 'APPROVED' : status === 'REJECTED' ? 'REJECTED' : status === 'SUBMITTED' || status === 'MANAGER_APPROVED' || status === 'DRAFT' ? 'PENDING' : 'OTHER');
  const filtered = [...(leaves ?? [])].filter((l) => filter === 'ALL' || groupOf(l.status) === filter).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const { visible: sortedLeaves, loadMore } = useWindowed(filtered, filter);
  const [trails, setTrails] = useState<Record<string, ApprovalDetail>>({});
  const showTrail = async (l: LeaveView) => {
    if (!l.approval) return;
    try {
      const detail = await getApproval(l.approval.requestId);
      setTrails((t) => ({ ...t, [l.id]: detail }));
    } catch (err) {
      setMsg({ tone: 'danger', text: leaveErrorText(err) });
    }
  };

  const startForm = (leave: LeaveView | 'new') => {
    setMsg(null);
    setChosen([]);
    setPickError(null);
    if (leave === 'new') {
      setTypeId(types[0]?.id ?? null);
      setStart(today);
      setEnd(today);
      setReason('');
    } else {
      setTypeId(leave.leaveTypeId);
      setStart(leave.startDate);
      setEnd(leave.endDate);
      setReason(leave.reason);
    }
    setEditing(leave);
  };

  const send = async () => {
    if (!online) {
      setMsg({ tone: 'info', text: 'You’re offline. Connect to the internet to send a leave request.' });
      return;
    }
    const problems: Record<string, string> = {};
    if (!typeId) problems.type = 'Choose a leave type.';
    if (end < start) problems.end = 'The last day can’t be before the first day.';
    if (!reason.trim()) problems.reason = 'Say why you need the leave.';
    if (!typeId || end < start || !reason.trim()) {
      setMsg({ tone: 'danger', text: 'Fix the fields marked in red.' });
      return fe.fail(problems);
    }
    fe.clearAll();
    setBusy(true);
    const body = { leaveTypeId: typeId, startDate: start, endDate: end, reason: reason.trim() };
    try {
      const leave = editing && editing !== 'new' ? await editLeave(editing.id, body) : await requestLeave(body);
      // The request is made; now its proof (optional). A file that fails doesn't undo the request.
      const attach = proofTypeIds.has(typeId) ? chosen : [];
      const failed: string[] = [];
      for (const f of attach) {
        try {
          await addLeaveProof(leave.id, f);
        } catch (err) {
          failed.push(`${f.name} (${leaveErrorText(err)})`);
        }
      }
      setEditing(null);
      setChosen([]);
      setMsg(
        failed.length === 0
          ? { tone: 'success', text: attach.length > 0 ? `Leave sent to your manager with ${attach.length} file${attach.length === 1 ? '' : 's'}.` : 'Leave sent to your manager.' }
          : { tone: 'danger', text: `Leave sent, but these files didn’t upload: ${failed.join('; ')}. You can attach them again from the list below.` },
      );
      reload();
    } catch (err) {
      setMsg({ tone: 'danger', text: leaveErrorText(err, allTypes.find((t) => t.id === typeId)?.name) });
    } finally {
      setBusy(false);
    }
  };

  const chooseFile = async () => {
    setPickError(null);
    const picked = await pickProofFile(chosen.length);
    if (!picked) return;
    if (picked.error || !picked.file) return setPickError(picked.error ?? 'Could not use that file.');
    setChosen((prev) => [...prev, picked.file!]);
  };

  const withdraw = async (l: LeaveView) => {
    if (!l.approval) return;
    if (!online) return setMsg({ tone: 'info', text: 'You’re offline. Connect to the internet to withdraw a leave.' });
    setBusy(true);
    try {
      await withdrawLeave(l.approval.requestId);
      setMsg({ tone: 'success', text: 'Leave withdrawn.' });
      reload();
    } catch (err) {
      setMsg({ tone: 'danger', text: leaveErrorText(err) });
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <ScreenShell
        title={editing === 'new' ? 'Request leave' : 'Change leave'}
        subtitle="Goes to your manager, then HR"
        footer={
          <View style={styles.block}>
            <PrimaryButton label={editing === 'new' ? 'Send request' : 'Send again'} loading={busy} disabled={!online} onPress={send} />
            <PrimaryButton label="Cancel" variant="text" disabled={busy} onPress={() => setEditing(null)} />
          </View>
        }>
        {!online ? <Notice tone="info">You’re offline. You can fill this in, but sending needs the internet.</Notice> : null}
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        <CardSection icon={sym('tag', 'sell')} accent="purple" title="Leave type">
          {types.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              Connect to the internet once so your leave types can load.
            </ThemedText>
          ) : (
            <FormField form={fe} name="type">
              <ChoiceChips
                options={allTypes.filter((t) => isRequestableLeave(t.name) || t.id === typeId).map((t) => ({ value: t.id, label: t.name }))}
                value={typeId}
                onChange={(v) => {
                  setTypeId(v);
                  fe.clear('type');
                }}
                disabled={busy}
              />
            </FormField>
          )}
        </CardSection>
        <CardSection icon={sym('calendar', 'event')} accent="blue" title="Dates">
          <FormField form={fe} name="end">
            <RangeCalendar
              // A new form, or another leave opened for change, starts the calendar afresh on its own month.
              key={editing === 'new' ? 'new' : editing.id}
              start={start}
              end={end}
              onChange={(from, to) => {
                setStart(from);
                setEnd(to);
                fe.clear('end');
              }}
              min={earliest}
              taken={takenDays}
              isOff={(d) => holidays.has(d) || weeklyOffLabel(d, hr.data?.weeklyOffSchedule) !== null}
              available={hr.data?.balances.find((b) => b.leaveTypeId === typeId)?.availableDays}
              disabled={busy}
            />
          </FormField>
        </CardSection>
        <CardSection icon={sym('text.bubble', 'chat')} accent="teal" title="Reason">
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
        </CardSection>
        {typeId && proofTypeIds.has(typeId) ? (
          <CardSection icon={sym('paperclip', 'attach_file')} accent="amber" title="Proof (optional)">
            {chosen.map((f, i) => (
              <View key={`${f.uri}-${i}`} style={styles.fileRow}>
                <ThemedText type="small" style={styles.fileName} numberOfLines={1}>
                  {`${f.name}${f.sizeBytes ? ` · ${formatSize(f.sizeBytes)}` : ''}`}
                </ThemedText>
                <PrimaryButton label="Remove" variant="text" disabled={busy} onPress={() => setChosen((prev) => prev.filter((_, j) => j !== i))} />
              </View>
            ))}
            {pickError ? <Notice tone="danger">{pickError}</Notice> : null}
            <PrimaryButton
              label={chosen.length === 0 ? 'Attach a file' : 'Attach another file'}
              variant="text"
              disabled={busy || chosen.length >= MAX_PROOF_FILES}
              onPress={chooseFile}
            />
            <ThemedText type="small" themeColor="textSecondary">
              PDF, JPG or PNG, up to 5 MB, at most 3 files. Sent together with your request.
            </ThemedText>
          </CardSection>
        ) : null}
      </ScreenShell>
    );
  }

  return (
    <ScreenShell title="Leave" subtitle="Your balances and requests" onEndReached={loadMore}>
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      <PrimaryButton label="Look at another year" variant="text" onPress={() => router.push('/financial-year')} />

      {!hr.data || hr.data.balances.length === 0 ? (
        <Notice tone="info">Your leave balances load when you’re online. Connect once to see them.</Notice>
      ) : (
        <>
          <ThemedText type="smallBold">{`Your balances · ${hr.data.leaveYear}`}</ThemedText>
          {hr.data.balances.map((b, i) => {
            const accent = BALANCE_ACCENTS[i % BALANCE_ACCENTS.length]!;
            return (
              <InfoCard key={b.leaveTypeId}>
                <View style={styles.head}>
                  <IconChip icon={sym('calendar.badge.clock', 'event_available')} accent={accent} />
                  <View style={styles.grow}>
                    <ThemedText type="smallBold">{b.leaveTypeName}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {`${b.usedDays} used${b.pendingDays > 0 ? ` · ${b.pendingDays} waiting for approval` : ''}`}
                    </ThemedText>
                  </View>
                  <View style={styles.right}>
                    <ThemedText type="smallBold">{b.availableDays}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">{`of ${b.allocatedDays} left`}</ThemedText>
                  </View>
                </View>
                <Meter value={b.usedDays + b.pendingDays} total={b.allocatedDays} accent={accent} />
              </InfoCard>
            );
          })}
        </>
      )}

      <View style={styles.head}>
        <View style={styles.grow}>
          <ThemedText type="smallBold" style={styles.sectionTitle}>Your requests</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">Newest first</ThemedText>
        </View>
        <PrimaryButton label="+ Request leave" style={styles.newButton} disabled={!online || types.length === 0} onPress={() => startForm('new')} />
      </View>
      {!online ? <Notice tone="info">You’re offline. Requesting leave needs the internet.</Notice> : null}
      {loadError ? <Notice tone="danger">{loadError}</Notice> : null}
      {leaves === null && !loadError ? (
        online ? (
          <Skeleton cards={2} lines={3} />
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            Connect to the internet to see your requests.
          </ThemedText>
        )
      ) : null}
      {leaves !== null && leaves.length > 0 ? (
        <ChoiceChips
          options={[
            { value: 'ALL', label: 'All' },
            { value: 'PENDING', label: 'Pending' },
            { value: 'APPROVED', label: 'Approved' },
            { value: 'REJECTED', label: 'Rejected' },
          ]}
          value={filter}
          onChange={setFilter}
        />
      ) : null}
      {leaves !== null && leaves.length === 0 ? <Notice tone="info">You haven’t requested any leave yet.</Notice> : null}
      {leaves !== null && leaves.length > 0 && filtered.length === 0 ? <Notice tone="info">No leave matches that filter.</Notice> : null}
      {sortedLeaves.map((l, i) => (
        <View key={l.id} style={styles.group}>
        {i === 0 || sortedLeaves[i - 1]!.startDate.slice(0, 7) !== l.startDate.slice(0, 7) ? (
          <ThemedText type="smallBold" themeColor="textSecondary">{prettyMonth(l.startDate.slice(0, 7))}</ThemedText>
        ) : null}
        <InfoCard>
          <View style={styles.head}>
            <View style={styles.grow}>
              <ThemedText type="smallBold">{`${l.leaveTypeName} · ${l.daysCount} ${l.daysCount === 1 ? 'day' : 'days'}`}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {l.startDate === l.endDate ? prettyDay(l.startDate) : `${prettyDay(l.startDate)} → ${prettyDay(l.endDate)}`}
              </ThemedText>
            </View>
          </View>
          <Pill text={STATUS_TEXT[l.status] ?? l.status} accent={STATUS_ACCENT[l.status] ?? 'slate'} />
          {reasons[l.id] ? (
            <ThemedText type="small" themeColor="danger">
              {`“${reasons[l.id]}”`}
            </ThemedText>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary">
            {l.reason}
          </ThemedText>
          {l.allowsProof && (l.status === 'SUBMITTED' || LEAVE_EDITABLE.includes(l.status)) ? (
            <LeaveProof leaveId={l.id} files={l.attachments ?? []} online={online} onChanged={reload} />
          ) : null}
          {l.allowsProof && !(l.status === 'SUBMITTED' || LEAVE_EDITABLE.includes(l.status)) && (l.attachments ?? []).length > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {`Proof: ${(l.attachments ?? []).map((a) => a.fileName).join(', ')}`}
            </ThemedText>
          ) : null}
          {trails[l.id] ? <ApprovalHistory request={trails[l.id]!} /> : null}
          <View style={styles.actions}>
            {l.approval && !trails[l.id] ? <PrimaryButton label="Show trail" variant="text" disabled={!online} onPress={() => showTrail(l)} /> : null}
            {LEAVE_EDITABLE.includes(l.status) ? <PrimaryButton label="Change" variant="text" disabled={busy} onPress={() => startForm(l)} /> : null}
            {l.status === 'SUBMITTED' ? <PrimaryButton label="Withdraw" variant="text" disabled={busy} onPress={() => withdraw(l)} /> : null}
          </View>
        </InfoCard>
        </View>
      ))}
    </ScreenShell>
  );
}

const BALANCE_ACCENTS: Accent[] = ['blue', 'teal', 'purple', 'amber', 'green'];
const STATUS_ACCENT: Record<string, Accent> = { SUBMITTED: 'amber', MANAGER_APPROVED: 'blue', APPROVED: 'green', REJECTED: 'red', WITHDRAWN: 'slate', REOPENED: 'slate', DRAFT: 'slate' };

const styles = StyleSheet.create({
  block: { gap: Spacing.two },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  fileName: { flex: 1 },
  actions: { flexDirection: 'row', gap: Spacing.two },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  grow: { flex: 1, gap: Spacing.one },
  right: { alignItems: 'flex-end' },
  group: { gap: Spacing.two },
  sectionTitle: { fontSize: 18, lineHeight: 24 },
  newButton: { paddingHorizontal: Spacing.four, paddingVertical: Spacing.two + 2 },
});
