/** 输入校验上限：与词库 2-6 字、最大 6×6 网格保持一致；手机号为 mock 阶段宽松规则。 */
export const MAX_GRID_SIZE = 6
export const MAX_PATH_CELLS = MAX_GRID_SIZE * MAX_GRID_SIZE
export const MIN_WORD_LENGTH = 2
export const MAX_WORD_LENGTH = 6
export const MAX_REQUEST_ID_LENGTH = 128
export const MAX_ITEM_ID_LENGTH = 32
export const MAX_PURCHASE_QTY = 99
export const MAX_LEVEL_ID_LENGTH = 8
export const LEVEL_ID_PATTERN = /^\d+-\d+$/
export const PHONE_PATTERN = /^\d{6,20}$/
export const WS_SUBMIT_WORD_LIMIT = 30
export const WS_MATCH_JOIN_LIMIT = 5
export const WS_RATE_WINDOW_MS = 1000
