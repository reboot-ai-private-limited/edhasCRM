import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Linking, StyleSheet, View } from 'react-native';
import { Alert } from '@/lib/alert';

import { ChoiceChips } from '@/components/choice-chips';
import { DateField, EMPTY_PARTS, isoFromParts, partsFromIso, type DateParts } from '@/components/date-field';
import { DoctorAvatar } from '@/components/doctor-avatar';
import { outletPlaceId, placeName } from '@/lib/places';
import { FormField } from '@/components/form-field';
import { Notice } from '@/components/notice';
import { OutletPicker } from '@/components/outlet-picker';
import { PrimaryButton } from '@/components/primary-button';
import { Skeleton } from '@/components/skeleton';
import { ScreenShell } from '@/components/screen-shell';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { CardSection, InfoCard, Pill, sym } from '@/components/ui-cards';
import { Spacing, type Accent } from '@/constants/theme';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useDayGate } from '@/hooks/use-day-gate';
import { useFormErrors } from '@/hooks/use-form-errors';
import { ApiError, NetworkError, type UploadFile } from '@/lib/api';
import { ADDED_DELETABLE, ADDED_EDITABLE, deleteAddedDoctor, editAddedDoctor, listAddedDoctors, type AddedDoctor } from '@/lib/added-doctors';
import { PhotoPickError, pickDoctorPhoto, removeAddedDoctorPhoto, setAddedDoctorPhoto } from '@/lib/doctor-photo';
import { LocationCard } from '@/components/location-card';
import { locationProblem, useLocationReading } from '@/hooks/use-location-reading';
import { MANAGER_NOT_ALLOWED, mayAddDoctor } from '@/lib/manager-add-doctors';
import { usePublicFlags } from '@/lib/public-config';
import { getRejectionReason, withdrawPlan } from '@/lib/planning';
import {
  getRecord,
  removeRecord,
  saveCall,
  sendNewDoctors,
  useOnline,
  useRecords,
  type NewDoctorPayload,
  type OutboxRecord,
} from '@/offline';
import { useCachedSource } from '@/offline/cache';
import { getPendingPhoto, listPendingPhotos, setPendingPhoto, type PendingPhoto } from '@/offline/doctor-photos';
import type { FieldMasterDataSnapshot, TerritorySnapshot } from '@/types/sync';

const errorText = (err: unknown) =>
  err instanceof ApiError || err instanceof NetworkError ? err.message : 'Something went wrong. Please try again.';

const APPROVAL_TEXT: Record<string, string> = {
  SUBMITTED: 'Waiting for your manager or Admin',
  MANAGER_APPROVED: 'Approved — it joins your list after the next sync',
  APPROVED: 'Approved — it joins your list after the next sync',
  REJECTED: 'Rejected — change it and send it again',
  WITHDRAWN: 'Withdrawn — change it and send it again',
  REOPENED: 'Reopened by Admin — change it and send it again',
};

/** The form's fields top to bottom, so a failed save scrolls to the first one with a problem. */
const FIELD_ORDER = ['place', 'address', 'name', 'specialty', 'qualification', 'phone', 'email', 'birth', 'anniversary', 'frequency', 'location'];
const EMAIL =/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** 10 to 15 digits, with an optional leading `+` (spaces and dashes are stripped before checking). */
const PHONE = /^\+?\d{10,15}$/;
const cleanPhone = (s: string) => s.replace(/[\s-]/g, '');

/** How many times a month the MR should visit this doctor: the server takes 1 to 4 (doctors.md rule 4). "No target" sends none. */
const FREQUENCIES = [1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) }));

type Msg = { tone: 'danger' | 'success' | 'info' | 'warning'; text: string };
/** What the form is working on: a new doctor, one waiting on the phone, or one already with the server. */
type Target = 'new' | { local: OutboxRecord } | { server: AddedDoctor };

/**
 * Add Doctor (PRD §6.2, docs/mobile/doctors.md): add a doctor who isn't on your list. There is no map: the doctor's location
 * is your phone's position when you save, so save it while you're there. Your manager or Admin decides — either one, in one
 * step — and may correct the details and location first. It works offline — it is kept on the phone and sent when you're
 * connected, and it doesn't wait for the day's report. Once approved the doctor joins your list. Works even while your
 * account is blocked.
 */
export default function AddDoctorScreen() {
  const online = useOnline();
  const { today } = useDayGate();
  const master = useCachedSource<FieldMasterDataSnapshot>('fieldMasterData');
  const territory = useCachedSource<TerritorySnapshot>('territory');
  const { isManager, employeeCode } = useCurrentUser();
  const params = useLocalSearchParams<{ new?: string; edit?: string }>();
  const openNew = params.new === '1';
  /** A tap on a doctor I added, on the Doctors list: open its form straight away when it can be changed. */
  const openEdit = params.edit ?? null;
  const { records } = useRecords(['NEW_DOCTOR']);
  /** A manager may add only while Admin allows it; until the phone is told the setting, that reads as not allowed. */
  const canAdd = mayAddDoctor(isManager, usePublicFlags());

  const [added, setAdded] = useState<AddedDoctor[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((k) => k + 1);

  const [target, setTarget] = useState<Target | null>(null);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [specialty, setSpecialty] = useState<string | null>(null);
  const [qualification, setQualification] = useState('');
  const [email, setEmail] = useState('');
  const [clinicName, setClinicName] = useState('');
  const [phone, setPhone] = useState('');
  const [birth, setBirth] = useState<DateParts>(EMPTY_PARTS);
  const [anniversary, setAnniversary] = useState<DateParts>(EMPTY_PARTS);
  const [frequency, setFrequency] = useState<string | null>(null);
  /** The photo chosen for a doctor added on the phone (rule 10): kept with the queued add and uploaded once it has synced. */
  const [photo, setPhoto] = useState<UploadFile | null>(null);
  /** Photos still waiting to go up, by the add's `clientId` (with the reason if one was given up). */
  const [pendingPhotos, setPendingPhotos] = useState<Record<string, PendingPhoto>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);
  const loc = useLocationReading();
  const form = useFormErrors(FIELD_ORDER);

  // Doctors and chemists sit on a place of your HQ (2026-11-27): Place first, then its Area.
  const places = useMemo(() => territory.data?.places ?? [], [territory.data]);
  const specialties = master.data?.specialties ?? [];
  const whereOf = (r: { placeId?: string | null; routeId?: string | null }) => placeName(outletPlaceId(r, territory.data), territory.data) ?? 'Place';
  const unsent = records.filter((r) => !r.deleted && r.status !== 'SYNCED');
  const hasDrafts = unsent.some((r) => r.status === 'DRAFT');

  // Anything waiting on the phone goes up as soon as there is a connection.
  useEffect(() => {
    if (online && hasDrafts) void sendNewDoctors().then(reload).catch(() => undefined);
  }, [online, hasDrafts]);

  // The photos still waiting: read again whenever the outbox changes (a sync uploads them).
  useEffect(() => {
    let alive = true;
    void listPendingPhotos().then((p) => alive && setPendingPhotos(p));
    return () => {
      alive = false;
    };
  }, [records, reloadKey]);
  /** The photo still waiting for a doctor already on the server (found through the add that created it). */
  const photoWaitingFor = (doctorId: string) => {
    const r = records.find((x) => x.serverId === doctorId);
    return r ? (pendingPhotos[r.clientId] ?? null) : null;
  };

  const start = (t: Target) => {
    setMsg(null);
    if (t === 'new') {
      // No route is pre-picked unless there is only one: a doctor must not land on the wrong route unnoticed.
      setPlaceId(null);
      setName('');
      setAddress('');
      setSpecialty(null);
      setQualification('');
      setEmail('');
      setClinicName('');
      setPhone('');
      setBirth(EMPTY_PARTS);
      setAnniversary(EMPTY_PARTS);
      setFrequency(null);
      setPhoto(null);
    } else {
      setPhoto(null);
      if ('local' in t) void getPendingPhoto(t.local.clientId).then((p) => p && setPhoto({ uri: p.uri, name: p.name, mimeType: p.mimeType }));
      const d = 'local' in t ? (t.local.payload as NewDoctorPayload) : t.server;
      setPlaceId(outletPlaceId(d, territory.data));
      setName(d.name);
      setAddress(d.address);
      setSpecialty(d.specialty);
      setQualification(d.qualification);
      setEmail(d.email ?? '');
      setClinicName(d.clinicName ?? '');
      setPhone(d.phone ?? '');
      setBirth(partsFromIso(d.dateOfBirth));
      setAnniversary(partsFromIso(d.anniversary));
      // An older doctor may still carry 5 or 6; the server now takes 1–4, so it has to be picked again.
      setFrequency(d.visitFrequency && d.visitFrequency <= 4 ? String(d.visitFrequency) : null);
    }
    setTarget(t);
  };

  const openedEdit = useRef(false);
  // The doctors I added, with where each is in its approval (online).
  useEffect(() => {
    if (!online) return;
    let alive = true;
    (async () => {
      try {
        const list = await listAddedDoctors();
        if (!alive) return;
        setAdded(list);
        setLoadError(null);
        // Opened by a tap on the Doctors list: its form straight away when it can be changed (otherwise the list, to withdraw it).
        const tapped = openEdit && !openedEdit.current ? list.find((x) => x.id === openEdit) : undefined;
        if (tapped) {
          openedEdit.current = true;
          if (tapped.status !== 'active' && ADDED_EDITABLE.includes(tapped.approval?.status ?? 'SUBMITTED')) start({ server: tapped });
        }
        for (const d of list) {
          if (d.approval?.status === 'REJECTED') {
            getRejectionReason(d.approval.requestId)
              .then((r) => alive && r && setReasons((prev) => ({ ...prev, [d.id]: r })))
              .catch(() => undefined);
          }
        }
      } catch (err) {
        if (alive) setLoadError(errorText(err));
      }
    })();
    return () => {
      alive = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `openEdit` is read once, on the first load
  }, [online, reloadKey, records.length]);


  // "+ Add doctor" on the Doctors list lands here with the form already open.
  const openedNew = useRef(false);
  useEffect(() => {
    if (openNew && canAdd && !openedNew.current && territory.loaded) {
      openedNew.current = true;
      start('new');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNew, canAdd, territory.loaded]);

  const save = async () => {
    if (loc.busy) return setMsg({ tone: 'info', text: 'Still reading your location. Wait for the result, then save.' });
    const dob = isoFromParts(birth, today);
    const wedding = isoFromParts(anniversary, today);
    const problems: Record<string, string> = {};
    if (!placeId) problems.place = 'Choose the place this doctor is in.';
    if (!name.trim()) problems.name = 'Enter the doctor’s name.';
    if (!address.trim()) problems.address = 'Enter the area — the road or locality.';
    if (!specialty) problems.specialty = 'Choose the speciality.';
    if (!qualification.trim()) problems.qualification = 'Enter the qualification.';
    if (!phone.trim()) problems.phone = 'Enter the doctor’s phone number.';
    else if (!PHONE.test(cleanPhone(phone))) problems.phone = 'Enter a phone number of 10 to 15 digits.';
    if (!frequency) problems.frequency = 'Choose how many times a month to visit this doctor.';
    if (email.trim() && !EMAIL.test(email.trim())) problems.email = 'That email doesn’t look right.';
    if (dob.error) problems.birth = dob.error;
    if (wedding.error) problems.anniversary = wedding.error;
    const locationIssue = locationProblem(loc.reading, 'doctor');
    if (locationIssue) problems.location = locationIssue;
    if (Object.keys(problems).length > 0 || !placeId || !specialty) {
      setMsg({ tone: 'danger', text: 'Fix the fields marked in red.' });
      return form.fail(problems);
    }
    form.clearAll();
    if (target && typeof target === 'object' && 'server' in target && !online) {
      return setMsg({ tone: 'info', text: 'You’re offline. Connect to the internet to send this again.' });
    }

    // The checks above guarantee a recent reading good enough to save.
    const fix = loc.fresh(null);
    if (!fix) return;
    setBusy(true);

    const payload: NewDoctorPayload = {
      placeId,
      name: name.trim(),
      address: address.trim(),
      specialty,
      qualification: qualification.trim(),
      email: email.trim() || null,
      clinicName: clinicName.trim() || null,
      phone: cleanPhone(phone),
      dateOfBirth: dob.iso,
      anniversary: wedding.iso,
      visitFrequency: Number(frequency),
      location: fix.point,
    };
    try {
      if (target && typeof target === 'object' && 'server' in target) {
        await editAddedDoctor(target.server.id, payload);
        setTarget(null);
        setMsg({ tone: 'success', text: 'Sent again for approval.' });
        reload();
      } else {
        const existing = target && typeof target === 'object' && 'local' in target ? target.local : undefined;
        const record = await saveCall('NEW_DOCTOR', payload, existing);
        await setPendingPhoto(record.clientId, photo);
        setTarget(null);
        if (!online) {
          setMsg({ tone: 'info', text: 'Saved on this phone. It will be sent when you’re online.' });
        } else {
          await sendNewDoctors();
          const after = await getRecord(record.clientId);
          if (after?.status === 'FAILED') {
            setMsg({ tone: 'danger', text: after.errorMessage ?? 'The server did not accept this doctor.' });
          } else {
            setMsg({ tone: 'success', text: 'Sent for approval. Your manager or Admin decides.' });
          }
          reload();
        }
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 400 || err.status === 409) && err.data?.field === 'phone') {
        setMsg({ tone: 'danger', text: 'Fix the fields marked in red.' });
        form.fail({ phone: err.status === 409 ? errorText(err) : 'Enter a phone number of 10 to 15 digits.' });
      } else {
        setMsg({ tone: 'danger', text: errorText(err) });
      }
    } finally {
      setBusy(false);
    }
  };

  /** Asks camera or gallery, then picks; `null` when cancelled. Problems (permission, file) are shown as the screen's message. */
  const choosePhoto = () =>
    new Promise<UploadFile | null>((resolve) => {
      const pick = async (source: 'camera' | 'library') => {
        try {
          resolve(await pickDoctorPhoto(source));
        } catch (err) {
          setMsg({ tone: 'danger', text: err instanceof PhotoPickError ? err.message : 'Could not open the photo. Try again.' });
          resolve(null);
        }
      };
      Alert.alert('Doctor’s photo', 'Optional. It shows next to the doctor’s name.', [
        { text: 'Take photo', onPress: () => void pick('camera') },
        { text: 'Choose from gallery', onPress: () => void pick('library') },
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
      ]);
    });

  /** Sets or removes the photo of a doctor already on the server, while it waits or was sent back (online). */
  const changeServerPhoto = async (d: AddedDoctor, remove: boolean) => {
    if (!online) return setMsg({ tone: 'info', text: 'You’re offline. Connect to the internet to change the photo.' });
    const file = remove ? null : await choosePhoto();
    if (!remove && !file) return;
    setBusy(true);
    try {
      if (file) await setAddedDoctorPhoto(d.id, file);
      else await removeAddedDoctorPhoto(d.id);
      setMsg({ tone: 'success', text: file ? 'Photo saved. The request is not sent again.' : 'Photo removed.' });
      reload();
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const removeLocal = async (r: OutboxRecord) => {
    try {
      await setPendingPhoto(r.clientId, null);
      await removeRecord(r.clientId);
    } catch (err) {
      setMsg({ tone: 'danger', text: err instanceof Error ? err.message : 'Could not remove it.' });
    }
  };

  const remove = (d: AddedDoctor) => {
    if (!online) return setMsg({ tone: 'info', text: 'You’re offline. Connect to the internet to delete.' });
    Alert.alert(`Delete ${d.name}?`, 'This can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await deleteAddedDoctor(d.id);
            setTarget(null);
            setMsg({ tone: 'success', text: `${d.name} deleted.` });
            reload();
          } catch (err) {
            setMsg({ tone: 'danger', text: errorText(err) });
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const withdraw = async (d: AddedDoctor) => {
    if (!d.approval) return;
    if (!online) return setMsg({ tone: 'info', text: 'You’re offline. Connect to the internet to withdraw.' });
    setBusy(true);
    try {
      await withdrawPlan(d.approval.requestId);
      setMsg({ tone: 'success', text: 'Withdrawn.' });
      reload();
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  if (target) {
    return (
      <ScreenShell
        title={target === 'new' ? 'Add doctor' : 'Change doctor'}
        subtitle="Your manager or Admin approves a new doctor"
        footer={
          <View style={styles.block}>
            <PrimaryButton label={typeof target === 'object' && 'server' in target ? 'Send again' : 'Save and send'} loading={busy} onPress={save} />
            <PrimaryButton label="Cancel" variant="text" disabled={busy} onPress={() => setTarget(null)} />
            {typeof target === 'object' && 'server' in target && ADDED_DELETABLE.includes(target.server.approval?.status ?? '') ? (
              <PrimaryButton label="Delete this doctor" variant="text" disabled={busy} onPress={() => remove(target.server)} />
            ) : null}
          </View>
        }>
        {!online ? <Notice tone="info">You’re offline. It will be kept on this phone and sent when you’re back online.</Notice> : null}
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        <Notice tone="info">
          The doctor’s location is your phone’s position when you save, so save this while you’re at the doctor’s place.
        </Notice>
        <CardSection icon={sym('mappin.and.ellipse', 'place')} accent="blue" title="Where">
          {places.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">Connect to the internet once so your places can load.</ThemedText>
          ) : (
            <FormField form={form} name="place">
              <OutletPicker
                label="Place"
                options={[...places].sort((a, b) => Number(b.isHqTown) - Number(a.isHqTown) || a.name.localeCompare(b.name)).map((p) => ({ id: p.id, name: p.name, subtitle: p.hqName ?? '' }))}
                value={placeId}
                onChange={(v) => {
                  setPlaceId(v);
                  form.clear('place');
                }}
                disabled={busy}
                emptyText="Connect to the internet once so your places can load."
              />
            </FormField>
          )}
          <FormField form={form} name="address" outline={false}>
            <TextField
              label="Area (road name)"
              placeholder="e.g. Hill Cart Road"
              value={address}
              onChangeText={(v) => {
                setAddress(v);
                form.clear('address');
              }}
              error={form.errors.address}
              multiline
              editable={!busy}
              maxLength={500}
            />
          </FormField>
        </CardSection>
        <CardSection icon={sym('stethoscope', 'medical_services')} accent="teal" title="Doctor">
          <FormField form={form} name="name" outline={false}>
            <TextField
              label="Name"
              value={name}
              onChangeText={(v) => {
                setName(v);
                form.clear('name');
              }}
              error={form.errors.name}
              editable={!busy}
              maxLength={150}
            />
          </FormField>
          <FormField form={form} name="specialty">
            <OutletPicker
              label="Speciality"
              options={specialties.map((s) => ({ id: s, name: s }))}
              value={specialty}
              onChange={(v) => {
                setSpecialty(v);
                form.clear('specialty');
              }}
              disabled={busy}
              emptyText="Connect to the internet once so the speciality list can load."
            />
          </FormField>
          <FormField form={form} name="qualification" outline={false}>
            <TextField
              label="Qualification"
              value={qualification}
              onChangeText={(v) => {
                setQualification(v);
                form.clear('qualification');
              }}
              error={form.errors.qualification}
              editable={!busy}
              maxLength={150}
            />
          </FormField>
          <TextField label="Clinic or hospital (optional)" value={clinicName} onChangeText={setClinicName} editable={!busy} maxLength={150} />
        </CardSection>
        {typeof target === 'object' && 'server' in target ? null : (
          <CardSection icon={sym('camera', 'photo_camera')} accent="indigo" title="Photo (optional)">
            <View style={styles.head}>
              <DoctorAvatar name={name || 'Doctor'} photoUrl={photo?.uri ?? null} size={64} />
              <View style={styles.grow}>
                <ThemedText type="small" themeColor="textSecondary">
                  {photo ? 'It is uploaded once the doctor has been sent.' : 'A photo of the doctor helps you and your manager recognise them.'}
                </ThemedText>
                <View style={styles.actions}>
                  <PrimaryButton label={photo ? 'Change photo' : 'Add photo'} variant="text" disabled={busy} onPress={() => void choosePhoto().then((f) => f && setPhoto(f))} />
                  {photo ? <PrimaryButton label="Remove" variant="text" disabled={busy} onPress={() => setPhoto(null)} /> : null}
                </View>
              </View>
            </View>
          </CardSection>
        )}
        <CardSection icon={sym('phone', 'call')} accent="green" title="Contact">
          <FormField form={form} name="phone" outline={false}>
            <TextField
              label="Phone"
              value={phone}
              onChangeText={(v) => {
                setPhone(v);
                form.clear('phone');
              }}
              error={form.errors.phone}
              keyboardType="phone-pad"
              placeholder="10 to 15 digits"
              editable={!busy}
              maxLength={20}
            />
          </FormField>
          <FormField form={form} name="email" outline={false}>
            <TextField
              label="Email (optional)"
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                form.clear('email');
              }}
              error={form.errors.email}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
            />
          </FormField>
          <FormField form={form} name="birth" outline={false}>
            <DateField
              label="Date of birth (optional)"
              value={birth}
              onChange={(v) => {
                setBirth(v);
                form.clear('birth');
              }}
              error={form.errors.birth}
              disabled={busy}
            />
          </FormField>
          <FormField form={form} name="anniversary" outline={false}>
            <DateField
              label="Anniversary (optional)"
              value={anniversary}
              onChange={(v) => {
                setAnniversary(v);
                form.clear('anniversary');
              }}
              error={form.errors.anniversary}
              disabled={busy}
            />
          </FormField>
        </CardSection>
        <CardSection icon={sym('repeat', 'repeat')} accent="purple" title="Visits a month">
          <ThemedText type="small" themeColor="textSecondary">
            How many times you should visit this doctor each month (1 to 4). Missed Calls counts against it.
          </ThemedText>
          <FormField form={form} name="frequency">
            <ChoiceChips options={FREQUENCIES} value={frequency} onChange={(v) => { setFrequency(v); form.clear('frequency'); }} disabled={busy} />
          </FormField>
        </CardSection>
        <FormField form={form} name="location">
          <LocationCard mode="capture" noun="doctor" place={null} reading={loc.reading} busy={loc.busy} progressMeters={loc.progress} onRefresh={() => { form.clear('location'); void loc.refresh(); }} />
        </FormField>
      </ScreenShell>
    );
  }

  return (
    <ScreenShell title="Add Doctor" subtitle="Doctors you add go to approval">
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      <View style={styles.head}>
        <View style={styles.grow}>
          <ThemedText type="smallBold" style={styles.sectionTitle}>Your doctors</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">Added by you</ThemedText>
        </View>
        {canAdd ? <PrimaryButton label="+ Add doctor" style={styles.newButton} onPress={() => start('new')} /> : null}
      </View>
      {!canAdd ? <Notice tone="info">Managers can’t add doctors right now. Ask Admin if you need to.</Notice> : null}

      {unsent.length > 0 ? (
        <>
          <ThemedText type="smallBold">Waiting on this phone</ThemedText>
          {unsent.map((r) => {
            const p = r.payload as NewDoctorPayload;
            return (
              <InfoCard key={r.clientId}>
                <View style={styles.head}>
                  <DoctorAvatar name={p.name} photoUrl={pendingPhotos[r.clientId]?.uri ?? null} />
                  <View style={styles.grow}>
                    <ThemedText type="smallBold">{p.name}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {`${p.specialty} · ${whereOf(p)}`}
                    </ThemedText>
                  </View>
                </View>
                {pendingPhotos[r.clientId] ? (
                  <ThemedText type="small" themeColor="textSecondary">The photo is uploaded once the doctor has been sent.</ThemedText>
                ) : null}
                <ThemedText type="small" themeColor={r.status === 'FAILED' ? 'danger' : 'textSecondary'}>
                  {r.status === 'FAILED' ? 'Not accepted' : online ? 'Sending…' : 'Saved on this phone — sends when you’re online'}
                </ThemedText>
                {r.status === 'FAILED' && r.errorCode === MANAGER_NOT_ALLOWED ? (
                  <ThemedText type="small" themeColor="danger">
                    Managers can’t add doctors right now. Ask Admin to allow it, then tap Edit and save again, or remove this one.
                  </ThemedText>
                ) : r.status === 'FAILED' && r.errorMessage ? (
                  <ThemedText type="small" themeColor="danger">
                    {r.errorMessage}
                  </ThemedText>
                ) : null}
                <View style={styles.actions}>
                  <PrimaryButton label="Edit" variant="text" disabled={busy || (r.errorCode === MANAGER_NOT_ALLOWED && !canAdd)} onPress={() => start({ local: r })} />
                  <PrimaryButton label="Remove" variant="text" disabled={busy} onPress={() => removeLocal(r)} />
                </View>
              </InfoCard>
            );
          })}
        </>
      ) : null}

      <ThemedText type="smallBold">Doctors you added</ThemedText>
      {loadError ? <Notice tone="danger">{loadError}</Notice> : null}
      {added === null && !loadError ? (
        online ? (
          <Skeleton cards={2} lines={2} />
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            Connect to the internet to see where your doctors are in approval.
          </ThemedText>
        )
      ) : null}
      {added !== null && added.length === 0 ? <Notice tone="info">You haven’t added any doctors yet.</Notice> : null}
      {(added ?? []).map((d) => {
        const state = d.status === 'active' ? 'APPROVED' : (d.approval?.status ?? 'SUBMITTED');
        const editable = ADDED_EDITABLE.includes(state);
        // One stage: the manager's or Admin's decision is final, so only a request still waiting can be withdrawn.
        const waiting = state === 'SUBMITTED';
        const deletable = ADDED_DELETABLE.includes(state);
        return (
          <InfoCard key={d.id}>
            <View style={styles.head}>
              <DoctorAvatar name={d.name} photoUrl={d.photoUrl} />
              <View style={styles.grow}>
                <ThemedText type="smallBold">{d.name}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {[d.specialty, d.clinicName, whereOf(d)].filter(Boolean).join(' · ')}
                </ThemedText>
              </View>
            </View>
            {d.phone ? <PrimaryButton label={d.phone} variant="text" onPress={() => void Linking.openURL(`tel:${d.phone}`)} style={styles.phone} /> : null}
            <Pill
              text={state === 'APPROVED' && d.assignedTo !== undefined && d.assignedTo?.employeeCode !== employeeCode ? 'Approved, but not yet given to you. Ask Admin.' : (APPROVAL_TEXT[state] ?? state)}
              accent={STATE_ACCENT[state] ?? 'slate'}
            />
            {reasons[d.id] ? (
              <ThemedText type="small" themeColor="danger">
                {`“${reasons[d.id]}”`}
              </ThemedText>
            ) : null}
            {photoWaitingFor(d.id) ? (
              <ThemedText type="small" themeColor={photoWaitingFor(d.id)!.error ? 'danger' : 'textSecondary'}>
                {photoWaitingFor(d.id)!.error ? `The photo wasn’t uploaded: ${photoWaitingFor(d.id)!.error}` : 'Uploading the photo…'}
              </ThemedText>
            ) : null}
            {editable || waiting ? (
              <View style={styles.actions}>
                {editable ? <PrimaryButton label="Change" variant="text" disabled={busy} onPress={() => start({ server: d })} /> : null}
                {waiting ? <PrimaryButton label="Withdraw" variant="text" disabled={busy} onPress={() => withdraw(d)} /> : null}
                {deletable ? <PrimaryButton label="Delete" variant="text" disabled={busy} onPress={() => remove(d)} /> : null}
              </View>
            ) : null}
            {/* Rule 10: the photo can be changed while the doctor waits or was sent back, without resubmitting; once approved only Admin can. */}
            {state !== 'APPROVED' ? (
              <View style={styles.actions}>
                <PrimaryButton label={d.photoUrl ? 'Change photo' : 'Add photo'} variant="text" disabled={busy || !online} onPress={() => void changeServerPhoto(d, false)} />
                {d.photoUrl ? <PrimaryButton label="Remove photo" variant="text" disabled={busy || !online} onPress={() => void changeServerPhoto(d, true)} /> : null}
              </View>
            ) : null}
          </InfoCard>
        );
      })}
    </ScreenShell>
  );
}

const STATE_ACCENT: Record<string, Accent> = { SUBMITTED: 'amber', MANAGER_APPROVED: 'blue', APPROVED: 'green', REJECTED: 'red', WITHDRAWN: 'slate', REOPENED: 'slate', DRAFT: 'slate' };

const styles = StyleSheet.create({
  block: { gap: Spacing.two },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  grow: { flex: 1, gap: Spacing.one },
  sectionTitle: { fontSize: 18, lineHeight: 24 },
  newButton: { paddingHorizontal: Spacing.four, paddingVertical: Spacing.two + 2 },
  actions: { flexDirection: 'row', gap: Spacing.two },
  phone: { alignSelf: 'flex-start' },
});
