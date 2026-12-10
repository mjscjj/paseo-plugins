/** 插件记在会话 metadata 里的东西。 */

/** 手动放回「等我验收」：{ turn }，turn 是当时最后一次发话的时间，又发了话就作废。 */
export const REVIEW_KEY = "unread-count.review";
/** 上下文用量：{ used, max }。Paseo 只在会话开着时有这个数，每轮跑完记一份，关掉以后也能看。 */
export const CONTEXT_KEY = "unread-count.context";
/** 每个会话独有的记号，输入框里的压缩按钮靠它认出自己在哪个会话。 */
export const SELF_KEY = "unread-count.self";
