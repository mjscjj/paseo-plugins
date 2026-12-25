import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { BB_PREFIX_REGEX } from "./contracts.ts";

/** 快捷短语：消息开头打 key，就把 text 放进 BB 队列。 */
export const PhraseSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[^\s/]\S*$/, "短语不能为空、不能带空格，也不能用 / 开头")
    .refine((key) => !/^(bb|cc)$/i.test(key), "bb 和 cc 已经是排队前缀，换一个短语"),
  text: z.string().trim().min(1, "内容不能为空"),
});

export type Phrase = z.infer<typeof PhraseSchema>;

export const DEFAULT_PHRASES: Phrase[] = [
  { key: "bq", text: "仔细 review 代码，没问题提交 push 代码" },
];

export const phraseSettings = defineSettings({
  id: "bb-phrases",
  scope: "host",
  version: 1,
  schema: z.object({
    phrases: z
      .array(PhraseSchema)
      .refine(
        (list) => new Set(list.map((item) => item.key.toLowerCase())).size === list.length,
        "有重复的短语",
      )
      .default(DEFAULT_PHRASES),
  }),
});

/**
 * 这条消息进 BB 队列时的正文；不归 BB 管就返回 null。
 * `bq` 换成设好的内容，`bq 再补一句` 把补的话接在后面，`bb bq` 也认。
 */
export function resolveBbText(text: string, phrases: readonly Phrase[]): string | null {
  const body = BB_PREFIX_REGEX.test(text) ? text.replace(BB_PREFIX_REGEX, "") : null;
  const [, key, rest] = /^\s*(\S+)([\s\S]*)$/.exec(body ?? text) ?? [];
  const phrase = phrases.find((item) => item.key.toLowerCase() === key?.toLowerCase());
  if (!phrase) return body;
  const extra = rest?.trim();
  return extra ? `${phrase.text}\n${extra}` : phrase.text;
}
