import { useEffect } from "react";

/** 浮层里正开着哪个会话，写给别的插件看：bb-queue 靠它把 BB、CC 的小按钮补进浮层。 */
interface OpenChat {
  key: string | null;
  listeners: Set<() => void>;
}
const KEY = Symbol.for("unread-count.open-chat");
const shared = ((globalThis as unknown as Record<symbol, OpenChat | undefined>)[KEY] ??= { key: null, listeners: new Set() });

function set(key: string | null) {
  shared.key = key;
  for (const listener of shared.listeners) listener();
}

export function useOpenChat(key: string) {
  useEffect(() => {
    set(key);
    return () => set(null);
  }, [key]);
}
