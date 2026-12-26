'use client';

import type { UserDetailDto } from '@edhas/contracts';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Badge } from '@/components/ui/Badge';
import { EmployeeDownloadMenu } from './EmployeeDownloadMenu';
import { EmployeeCalendarTab } from '@/features/attendance/components/EmployeeCalendarTab';
import { EmployeeLeaveTab } from '@/features/hr/components/EmployeeLeaveTab';
import { Card } from '@/components/ui/Card';
import { DataState } from '@/components/ui/DataState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Skeleton } from '@/components/ui/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { toErrorState } from '@/lib/api/toErrorState';
import { formatDate } from '@/lib/format';
import { useSession } from '@/lib/auth/SessionProvider';
import { useIsReadOnly } from '@/lib/useFinancialYear';
import { useRemovePhoto, useSetPhoto, useUser } from '../hooks/useUsers';
import { missingForActive } from '../lib/profile';
import { ROLE_LABEL, STATUS_LABEL, STATUS_TONE } from '../lib/user';
import { AddressSection } from './AddressSection';
import { BankSection } from './BankSection';
import { DocumentsSection } from './DocumentsSection';
import { OfficeProfile } from './OfficeProfile';
import { EmailSection } from './EmailSection';
import { BasicSection } from './BasicSection';
import { AssignedSection } from './AssignedSection';
import { CompensationTab } from './CompensationTab';
import { PhotoPicker } from './PhotoPicker';
import { EmployeeTargetsPanel } from '@/features/reports/components/EmployeeTargetsPanel';
import { TerritoryCard } from './TerritoryCard';
import { RoutesSection } from './RoutesSection';
import { TeamTab } from './TeamTab';
import { PromotionTab } from './PromotionTab';
import { Field, FieldList } from './SectionCard';
import { SecuritySection } from './SecuritySection';
import { UserDevicesSection } from './UserDevicesSection';
import { WorkSection } from './WorkSection';
import { EMPLOYEE_TAB_LABEL, employeeTabOf, employeeTabsFor } from '../lib/employeeTabs';

export function EmployeeDetailScreen({ id }: { id: string }) {
  const readOnly = useIsReadOnly();
  // HR sees everything Admin sees; the Admin-only actions (devices, security, routes) are shown but locked for HR.
  const session = useSession().user;
  const isAdmin = session?.role === 'ADMIN';
  const canView = isAdmin || session?.role === 'HR';
  const query = useUser(id);
  const user = query.data;
  // Coming back from the CTC screen lands on the Compensation tab.
  const requested = useSearchParams().get('tab');
  const initialTab = employeeTabOf(requested, canView);
  const missing = user ? missingForActive(user) : [];

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/employees" className="text-text-muted hover:text-accent hover:underline">
          ← Employees
        </Link>
      </p>
      <DataState
        isLoading={query.isLoading}
        error={query.error ? toErrorState(query.error, () => void query.refetch()) : null}
        isEmpty={!user}
        empty={{ title: 'Employee not found' }}
        skeleton={
          <div role="status" aria-label="Loading" className="space-y-3">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-48 w-full" />
          </div>
        }
      >
        {user ? (
          <>
            <PageHeader
              title={user.name}
              description={`${user.employeeCode} · ${ROLE_LABEL[user.role]}`}
              actions={
                <div className="flex items-center gap-2">
                  {canView && user.role === 'FIELD' ? <EmployeeDownloadMenu user={user} /> : null}
                  {user.isBlocked ? <Badge tone="danger">Blocked</Badge> : null}
                  <Badge tone={STATUS_TONE[user.status]}>{STATUS_LABEL[user.status]}</Badge>
                </div>
              }
            />
            {user.role === 'FIELD' ? <ProfilePhoto user={user} readOnly={readOnly} /> : null}
            {missing.length > 0 ? (
              <div
                role="status"
                className="mb-6 rounded-lg border border-border bg-warning-bg p-4 text-sm text-warning-fg"
              >
                {/* Already Active with details missing (e.g. made before these were required): the next save recomputes the status
                    and sets them back to Pending, which takes them out of team lists, reports and payroll (2026-11-28). */}
                <p className="font-medium">{user.status === 'active' ? 'Active, but these details are missing:' : 'Still to fill in before this employee is active:'}</p>
                <p className="mt-1">{missing.join(' · ')}</p>
                {user.status === 'active' ? <p className="mt-1">Saving any change to this profile sets them back to Pending until these are filled.</p> : null}
                {user.role === 'FIELD' ? (
                  <p className="mt-2">
                    <Link href={`/employees/${user.id}/setup`} className="font-medium underline">
                      Continue setup
                    </Link>
                  </p>
                ) : null}
              </div>
            ) : null}
            {user.role === 'FIELD' ? (
              <Tabs defaultValue={initialTab}>
                <TabsList>
                  {employeeTabsFor(canView).map((t) => (
                    <TabsTrigger key={t} value={t}>
                      {EMPLOYEE_TAB_LABEL[t]}
                    </TabsTrigger>
                  ))}
                </TabsList>
                <TabsContent value="profile" className="mt-6 space-y-6">
                  <BasicSection user={user} readOnly={readOnly} />
                  <EmailSection user={user} readOnly={readOnly} />
                  <AddressSection user={user} readOnly={readOnly} />
                  <WorkSection user={user} readOnly={readOnly} />
                  {user.role === 'FIELD' ? <TerritoryCard user={user} readOnly={readOnly} /> : null}
                  {user.role === 'FIELD' && canView ? <RoutesSection user={user} readOnly={readOnly || !isAdmin} /> : null}
                  {user.role === 'FIELD' && isAdmin ? <AssignedSection user={user} /> : null}
                  <DocumentsSection user={user} readOnly={readOnly} />
                </TabsContent>
                <TabsContent value="team" className="mt-6 space-y-6">
                  <TeamTab user={user} />
                </TabsContent>
                <TabsContent value="pay" className="mt-6 space-y-6">
                  <BankSection user={user} readOnly={readOnly} />
                  <CompensationTab user={user} readOnly={readOnly} />
                </TabsContent>
                <TabsContent value="time" className="mt-6 space-y-6">
                  <EmployeeCalendarTab userId={user.id} />
                  <EmployeeLeaveTab userId={user.id} />
                </TabsContent>
                {canView ? (
                  <TabsContent value="targets" className="mt-6">
                    <EmployeeTargetsPanel userId={user.id} name={user.name} />
                  </TabsContent>
                ) : null}
                <TabsContent value="career" className="mt-6">
                  <PromotionTab user={user} readOnly={readOnly} />
                </TabsContent>
                {canView ? (
                  <TabsContent value="access" className="mt-6 space-y-6">
                    <UserDevicesSection userId={user.id} locked={!isAdmin} />
                    <SecuritySection user={user} selfId={session?.id} readOnly={readOnly || !isAdmin} />
                  </TabsContent>
                ) : null}
              </Tabs>
            ) : (
              <>
                <Card title="Account">
                  <div className="p-5">
                    <FieldList>
                      <Field label="Phone">{user.phone}</Field>
                      <Field label="Last sign-in">
                        {user.lastLoginAt ? formatDate(user.lastLoginAt) : null}
                      </Field>
                    </FieldList>
                  </div>
                </Card>
                {canView ? (
                  <div className="mt-6">
                    <OfficeProfile user={user} actorRole={session?.role} readOnly={readOnly} />
                  </div>
                ) : null}
              </>
            )}
            {user.role !== 'FIELD' ? (
              <div className="mt-6">
                <EmailSection user={user} readOnly={readOnly || !isAdmin} />
              </div>
            ) : null}
            {user.role !== 'FIELD' && canView ? (
              <div className="mt-6">
                <SecuritySection user={user} selfId={session?.id} readOnly={readOnly || !isAdmin} />
              </div>
            ) : null}
          </>
        ) : null}
      </DataState>
    </>
  );
}

/** The employee's photo with Choose another / Remove. Both delete the old file from Cloudinary on the server. */
function ProfilePhoto({ user, readOnly }: { user: UserDetailDto; readOnly: boolean }) {
  const set = useSetPhoto(user.id);
  const remove = useRemovePhoto(user.id);
  return (
    <div className="mb-6">
      <PhotoPicker
        name={user.name}
        photoUrl={user.profile?.photoUrl ?? null}
        busy={set.isPending || remove.isPending}
        disabled={readOnly}
        onPick={(file) => set.mutate(file)}
        onRemove={() => remove.mutate()}
      />
    </div>
  );
}
