import type { getPaseoClient } from "@getpaseo/plugin/client";

/**
 * Paseo 加载插件时，连纯类型的 import 也要能解析，而安装目录里没有 node_modules。
 * 所以不从 @getpaseo/client、@getpaseo/protocol 引类型，从插件 SDK 推出来。
 */
export type PaseoApi = ReturnType<typeof getPaseoClient>;
export type AgentPage = Pick<Awaited<ReturnType<PaseoApi["agents"]["list"]>>, "entries" | "pageInfo">;
export type PaseoAgent = AgentPage["entries"][number]["agent"];
export type AgentPermissionRequest = PaseoAgent["pendingPermissions"][number];
export type BackgroundItem = Awaited<ReturnType<ReturnType<PaseoApi["agents"]["ref"]>["backgroundWork"]["list"]>>[number];
export type TimelineItem = Awaited<
  ReturnType<ReturnType<PaseoApi["agents"]["ref"]>["timeline"]["refetch"]>
>["entries"][number]["item"];
