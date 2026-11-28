"use client";
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useOrganizationAccess } from './OrganizationAccessProvider';
import PersonalSettings from '@/components/team/PersonalSettings';
import TeamPage from '@/components/team/TeamPage';
import OrganizationSettings from './OrganizationSettings';

export default function OrganizationSettingsPage({ initialTab }: { initialTab: string }) {
  const access = useOrganizationAccess();
  const router = useRouter();
  const allowed = access.isOwner ? ['personal', 'team', 'organization'] : ['personal'];
  const [visited, setVisited] = useState<string[]>([initialTab === 'team' || initialTab === 'organization' ? initialTab : 'personal']);
  const [tab, setTab] = useState(allowed.includes(initialTab) ? initialTab : 'personal');
  useEffect(() => { const next = access.isOwner && ['team', 'organization'].includes(initialTab) ? initialTab : 'personal'; setTab(next); setVisited(previous => previous.includes(next) ? previous : [...previous,next]); }, [initialTab, access.isOwner]);
  return <main className="space-y-6 p-3 sm:p-6"><h1 className="text-3xl font-bold">Settings</h1>
    <Tabs value={tab} onValueChange={value => { setTab(value); setVisited(previous => previous.includes(value) ? previous : [...previous,value]); router.replace(`/org/${access.organizationId}/settings?tab=${value}`, { scroll: false }); }}>
      <TabsList className="flex h-auto w-fit flex-wrap"><TabsTrigger value="personal">Personal settings</TabsTrigger>{access.isOwner && <><TabsTrigger value="team">Team</TabsTrigger><TabsTrigger value="organization">Organization</TabsTrigger></>}</TabsList>
      {visited.includes("personal") && <TabsContent value="personal" forceMount hidden={tab !== "personal"}><PersonalSettings embedded /></TabsContent>}
      {access.isOwner && <>{visited.includes("team") && <TabsContent value="team" forceMount hidden={tab !== "team"}><TeamPage organizationId={access.organizationId} embedded /></TabsContent>}{visited.includes("organization") && <TabsContent value="organization" forceMount hidden={tab !== "organization"}><OrganizationSettings /></TabsContent>}</>}
    </Tabs>
  </main>;
}
