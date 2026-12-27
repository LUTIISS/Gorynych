import type { ComponentType } from "react";
import { TasksSettings } from "@/board/tasks-settings";
import { BoundsSettings } from "@/bounds/bounds-settings";
import { NetSettings } from "@/net/net-settings";
import { BubblesSettings } from "@/bubbles/bubbles-settings";
import { RepeatsSettings } from "@/clock/repeats-settings";
import { SkeletonRows } from "@/components/states";
import { ContextSettings } from "@/context/context-settings";
import { CopiesSettings } from "@/copies/copies-settings";
import { HealthSettings } from "@/health/health-settings";
import { later } from "@/lib/later";
import { TerminalSettings } from "@/sessions/bring/terminal-settings";
import { OverviewSettings } from "@/overview/overview-settings";
import { ProfileSettings } from "@/profile/profile-settings";
import { AllowedSettings } from "@/settings/allowed-settings";
import { AppSettings, useApp } from "@/settings/app-settings";
import { ChatsSettings } from "@/settings/chats-settings";
import { DevicesSettings } from "@/settings/devices-settings";
import { KeySettings } from "@/settings/key-settings";
import { LookSettings } from "@/settings/look-settings";
import type { SettingsSection } from "@/settings/map";
import { NoticesSettings } from "@/settings/notices-settings";
import { Line } from "@/settings/parts";
import { SkillsSettings } from "@/slash/skills-settings";
import { RolesSettings } from "@/together/roles-settings";
import { TrustedProjects } from "@/trust/trusted-projects";
import { VoiceSettings } from "@/voice/voice-settings";

/** Pictures of every theme and every companion: only for whoever goes there. The mirror over them comes in the place of the grey one. */
const Wardrobe = later(
  () => import("@/wardrobe/wardrobe").then((file) => file.Wardrobe),
  () => (
    <div className="animate-fade-late">
      <SkeletonRows count={1} className="h-80 rounded-2xl" />
    </div>
  ),
  "rare",
);

/** The words of all versions: only for whoever goes there. */
const Fresh = later(() => import("@/fresh/fresh-settings").then((file) => file.FreshSettings), () => <SkeletonRows count={6} />, "rare");

/** What stands on the page of a section, under its name. */
export const pages: Partial<Record<SettingsSection, ComponentType>> = {
  notices: () => <NoticesSettings {...useApp()} />,
  look: LookSettings,
  wardrobe: Wardrobe,
  voice: VoiceSettings,
  keys: KeySettings,
  profile: ProfileSettings,
  chats: ChatsSettings,
  bounds: () => (
    <>
      <BoundsSettings />
      <NetSettings />
      <Line id="allowed">
        <AllowedSettings />
      </Line>
      <Line id="starts">
        <TrustedProjects />
      </Line>
    </>
  ),
  roles: RolesSettings,
  replies: BubblesSettings,
  clock: RepeatsSettings,
  context: ContextSettings,
  skills: SkillsSettings,
  overview: OverviewSettings,
  tasks: TasksSettings,
  devices: DevicesSettings,
  terminal: TerminalSettings,
  copies: CopiesSettings,
  state: HealthSettings,
  fresh: Fresh,
  app: () => <AppSettings {...useApp()} />,
};
