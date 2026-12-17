import type { PluginClientContext } from "@getpaseo/plugin/client";
import { contributeTimedQueueClient } from "./client/cc-contribute.tsx";
import { contributeQueueComposer, createClientErrorReporter } from "./client/composer.tsx";
import { contributeBoardPills } from "./client/board-pills.tsx";
import { WaitSettingsScreen } from "./client/settings-screen.tsx";
import { registerNativeQueue } from "./client/native-queue-bridge.ts";
import { contributeQueueSidebarAndScreen } from "./client/sidebar-screen.tsx";
import { contributeQueueTimeline } from "./client/timeline.tsx";

export default function contribute(client: PluginClientContext) {
  const removeNativeQueue = registerNativeQueue(client.paseo);
  const errorReporter = createClientErrorReporter();
  const removeComposer = contributeQueueComposer(client, errorReporter);
  const removeTimeline = contributeQueueTimeline(client);
  const removeSidebarAndScreen = contributeQueueSidebarAndScreen(client, errorReporter);
  const removeTimedQueue = contributeTimedQueueClient(client);
  const removeBoardPills = contributeBoardPills(client);
  const removeSettings = client.addSettingsScreen({
    id: "subagent-wait",
    title: "BB 等待子 Agent",
    icon: "Timer",
    Component: WaitSettingsScreen,
  });

  return () => {
    removeNativeQueue();
    removeSettings();
    removeBoardPills();
    removeTimedQueue();
    removeSidebarAndScreen();
    removeTimeline();
    removeComposer();
  };
}
