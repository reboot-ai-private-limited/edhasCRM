'use client';

import { toast } from '@/components/ui/toast';
import type { CreateDoctorDto, CreatedDoctorDto, DoctorDeleteResultDto, DoctorDto, IssueSampleDto, PhotoDto, SampleAllocationDto, UpdateDoctorDto } from '@edhas/contracts';
import { useQuery } from '@tanstack/react-query';
import { doctorsApi, type ListDoctorsQuery } from '@/lib/api/endpoints/fieldMasterData';
import { authedQueryOptions } from '@/lib/query/factory';
import { keys, staleTime } from '@/lib/query/keys';
import { useApiMutation } from '@/lib/query/mutation';
import { photoForm } from '@/features/people/lib/photo';

/** Doctors change under Admin's feet (an MR adds one, an approval lands), so the list is not cached long. */
export function useDoctors(query?: ListDoctorsQuery) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.doctors.list(query),
      fetch: (token, signal) => doctorsApi.list(token, query, signal),
      staleTime: staleTime.live,
    }),
  );
}

export function useDoctor(id: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.doctors.detail(id),
      fetch: (token, signal) => doctorsApi.get(token, id, signal),
      staleTime: staleTime.live,
    }),
  );
}

/** Adds one; when the MR picked can't hold it, it is still added and the reason is shown (2026-11-27). */
export function useCreateDoctor(onDone: (doctor: CreatedDoctorDto) => void) {
  return useApiMutation<CreateDoctorDto, CreatedDoctorDto>({
    call: (token, body) => doctorsApi.create(token, body),
    invalidates: [keys.doctors.all()],
    onSuccess: (created) => {
      if (created.assignError) toast.error(`Doctor added, but not assigned: ${created.assignError}`);
      else toast.success('Doctor created.');
      onDone(created);
    },
  });
}

export function useUpdateDoctor(onDone?: (doctor: DoctorDto) => void) {
  return useApiMutation<{ id: string; body: UpdateDoctorDto }, DoctorDto>({
    call: (token, { id, body }) => doctorsApi.update(token, id, body),
    invalidates: [keys.doctors.all()],
    successMessage: 'Doctor updated.',
    ...(onDone && { onSuccess: onDone }),
  });
}

/** Sets or replaces a doctor's photo; the server deletes the old file. `id` travels with the call so a just-created doctor can be given its photo. */
export function useSetDoctorPhoto() {
  return useApiMutation<{ id: string; file: File }, PhotoDto>({
    call: (token, { id, file }) => doctorsApi.setPhoto(token, id, photoForm(file)),
    invalidates: [keys.doctors.all()],
    successMessage: 'Photo saved.',
  });
}

export function useRemoveDoctorPhoto() {
  return useApiMutation<string, PhotoDto>({
    call: (token, id) => doctorsApi.removePhoto(token, id),
    invalidates: [keys.doctors.all()],
    successMessage: 'Photo removed.',
  });
}

/** What deactivating or deleting a doctor touches; read only while the dialog is open (`id` set), and always fresh. */
export function useDoctorImpact(id: string | null) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.doctors.impact(id ?? ''),
      fetch: (token, signal) => doctorsApi.impact(token, id ?? '', signal),
      staleTime: 0,
      enabled: id !== null,
    }),
  );
}

export function useDeleteDoctor(onDone: (result: DoctorDeleteResultDto) => void) {
  return useApiMutation<string, DoctorDeleteResultDto>({
    call: (token, id) => doctorsApi.remove(token, id),
    invalidates: [keys.doctors.all()],
    successMessage: 'Doctor deleted.',
    onSuccess: onDone,
  });
}

/** A manager or Admin correcting a doctor that is waiting for approval. */
export function useReviewDoctor(onDone?: (doctor: DoctorDto) => void) {
  return useApiMutation<{ id: string; body: UpdateDoctorDto }, DoctorDto>({
    call: (token, { id, body }) => doctorsApi.review(token, id, body),
    invalidates: [keys.doctors.all()],
    successMessage: 'Doctor updated. Approve it when it looks right.',
    ...(onDone && { onSuccess: onDone }),
  });
}

export function useDoctorAssignments(id: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.doctors.assignments(id),
      fetch: (token, signal) => doctorsApi.assignments(token, id, signal),
      staleTime: staleTime.live,
    }),
  );
}

/** Assigning replaces whoever was responsible; the doctor's list row and detail show it, so they refetch too. */
export function useAssignDoctor(doctorId: string, onDone: () => void) {
  return useApiMutation<string>({
    call: (token, userId) => doctorsApi.assign(token, doctorId, userId),
    invalidates: [keys.doctors.all()],
    successMessage: 'Responsible MR changed.',
    onSuccess: onDone,
  });
}

export function useUnassignDoctor(doctorId: string, onDone: () => void) {
  return useApiMutation<string>({
    call: (token, userId) => doctorsApi.unassign(token, doctorId, userId),
    invalidates: [keys.doctors.all()],
    successMessage: 'MR removed from this doctor.',
    onSuccess: onDone,
  });
}

export function useDoctorSamples(id: string) {
  return useQuery(
    authedQueryOptions({
      queryKey: keys.doctors.samples(id),
      fetch: (token, signal) => doctorsApi.samples(token, id, signal),
      staleTime: staleTime.live,
    }),
  );
}

export function useIssueSample(doctorId: string, onDone: () => void) {
  return useApiMutation<IssueSampleDto, SampleAllocationDto>({
    call: (token, body) => doctorsApi.issueSample(token, doctorId, body),
    invalidates: [keys.doctors.samples(doctorId)],
    successMessage: 'Samples issued.',
    onSuccess: onDone,
  });
}

export function useAdjustSample(doctorId: string, onDone: () => void) {
  return useApiMutation<{ productId: string; quantityAllocated: number }, SampleAllocationDto>({
    call: (token, { productId, quantityAllocated }) => doctorsApi.adjustSample(token, doctorId, productId, { quantityAllocated }),
    invalidates: [keys.doctors.samples(doctorId)],
    successMessage: 'Allocation corrected.',
    onSuccess: onDone,
  });
}
