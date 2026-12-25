import type { PluginClientContext } from "@getpaseo/plugin/client";
import { contributeTimedQueueClient } from "./client/cc-contribute.tsx";
import { contributeQueueComposer, createClientErrorReporter } from "./client/composer.tsx";
import { contributeBoardPills } from "./client/board-pills.tsx";
import { PhraseSettingsScreen } from "./client/phrase-settings-screen.tsx";
import { WaitSettingsScreen } from "./client/settings-screen.tsx";
import { registerNativeQueue } from "./client/native-queue-bridge.ts";
import { contributeQueueSidebarAndScreen } from "./client/sidebar-screen.tsx";
import { contributeQueueTimeline } from "./client/timeline.tsx";
import type { Phrase } from "./shared/phrases.ts";

export default function contribute(client: PluginClientContext) {
  // Refreshed by the composer's queue poll.
  const phraseBook: { list: readonly Phrase[] } = { list: [] };
  const phrases = () => phraseBook.list;
  const removeNativeQueue = registerNativeQueue(client.paseo, phrases);
  const errorReporter = createClientErrorReporter();
  const removeComposer = contributeQueueComposer(client, errorReporter, phraseBook);
  const removeTimeline = contributeQueueTimeline(client, phrases);
  const removeSidebarAndScreen = contributeQueueSidebarAndScreen(client, errorReporter);
  const removeTimedQueue = contributeTimedQueueClient(client);
  const removeBoardPills = contributeBoardPills(client);
  const removeSettings = client.addSettingsScreen({
    id: "subagent-wait",
    title: "BB 等待子 Agent",
    icon: "Timer",
    Component: WaitSettingsScreen,
  });

  const removePhraseSettings = client.addSettingsScreen({
    id: "bb-phrases",
    title: "BB 快捷短语",
    icon: "Zap",
    Component: PhraseSettingsScreen,
  });
  const removePhraseCommand = client.addCommandCenterItem({
    id: "bb-phrase-settings",
    title: "设置 BB 快捷短语",
    icon: "Zap",
    keywords: ["bb", "bq", "短语", "快捷", "phrase"],
    context: "global",
    onSelect({ openSettings }) {
      openSettings("bb-phrases");
    },
  });

  return () => {
    removeNativeQueue();
    removePhraseCommand();
    removePhraseSettings();
    removeSettings();
    removeBoardPills();
    removeTimedQueue();
    removeSidebarAndScreen();
    removeTimeline();
    removeComposer();
  };
}
