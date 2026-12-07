/** 提词失败提示的统一文案（Game/Battle/Battle4p 共用） */
const FAIL_REASON_TEXT: Record<string, string> = {
  duplicate: '已经找过',
  not_in_dict: '暂未收录',
  path_invalid: '路径不连续',
  word_not_match: '字不匹配',
  game_finished: '本局已结束',
  game_expired: '本局已超时',
  request_failed: '提交失败，请重试',
  cooldown: '猜词过于频繁',
  too_fast: '操作过快',
}

export interface FailureNotice {
  word: string
  reason: string
}

/** 失败词条文案；未知原因回退为“不是有效词”。 */
export function formatFailureNotice(notice: FailureNotice | null): string {
  if (!notice) return ''
  if (notice.reason === 'cooldown' || notice.reason === 'too_fast') {
    return FAIL_REASON_TEXT[notice.reason]
  }
  return `「${notice.word}」${FAIL_REASON_TEXT[notice.reason] ?? '不是有效词'}`
}

/** 已找过的词不是错误，用绿色提示与未收录等红色失败区分。 */
export function isDuplicateFailure(notice: FailureNotice | null): boolean {
  return notice?.reason === 'duplicate'
}
