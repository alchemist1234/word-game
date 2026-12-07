export const RELEASE_QUEUE_LOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`

export const ENQUEUE_QUEUE_SCRIPT = `
if redis.call('EXISTS', KEYS[2]) == 1 then
  return 0
end
redis.call('RPUSH', KEYS[1], ARGV[1])
redis.call('HSET', KEYS[2], 'tier', ARGV[2], 'enqueuedAt', ARGV[3], 'mode', ARGV[4], 'aiFillAt', ARGV[6])
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[5]))
return 1
`

export const CLAIM_QUEUE_META_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  return 0
end
local token = redis.call('HGET', KEYS[1], 'claimToken')
local claimedAt = tonumber(redis.call('HGET', KEYS[1], 'claimedAt'))
if token and claimedAt and tonumber(ARGV[2]) - claimedAt < tonumber(ARGV[3]) then
  return 0
end
redis.call('HSET', KEYS[1], 'claimToken', ARGV[1], 'claimedAt', ARGV[2])
return 1
`

export const CANCEL_QUEUE_SCRIPT = `
if redis.call('HGET', KEYS[2], 'claimToken') then
  return 0
end
redis.call('LREM', KEYS[1], 0, ARGV[1])
redis.call('DEL', KEYS[2])
return 1
`

export const RELEASE_QUEUE_META_SCRIPT = `
if redis.call('HGET', KEYS[1], 'claimToken') == ARGV[1] then
  redis.call('HDEL', KEYS[1], 'claimToken', 'claimedAt')
  return 1
end
return 0
`
