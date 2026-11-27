import 'reflect-metadata'
import { createInterface } from 'readline'
import { AdminPasswordService, ADMIN_PASSWORD_RULE } from '../admin/auth/admin-password.service'
import { AdminUserEntity } from '../admin/user/admin-user.entity'
import { AppDataSource } from '../database/data-source'
import type { AdminRole } from '../admin/common/admin-principal'
import { isAdminRole } from '../admin/common/admin-permissions'
import { config } from '../common/config'

/**
 * 一次性管理员初始化 CLI（技术设计 §5.5）
 * 用法：npm run admin:create -- --username admin --role super_admin [--display-name 管理员]
 * 密码来源：交互输入，或环境变量 ADMIN_BOOTSTRAP_PASSWORD（仅首次引导）。
 * 不创建默认账号，也不把密码写入代码/migration。
 */

interface CliOptions {
  username: string | null
  role: AdminRole
  displayName: string | null
}

function parseArgs(argv: string[]): CliOptions {
  let username: string | null = null
  let displayName: string | null = null
  let role: AdminRole = 'super_admin'
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--username') username = argv[++i] ?? null
    else if (arg === '--role') {
      const value = argv[++i]
      if (value && isAdminRole(value)) role = value
    } else if (arg === '--display-name') displayName = argv[++i] ?? null
  }
  return { username, role, displayName }
}

function readPassword(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return new Promise((resolve) => {
      const rl = createInterface({ input: process.stdin })
      rl.once('line', (line) => {
        rl.close()
        resolve(line.trim())
      })
    })
  }
  return new Promise((resolve, reject) => {
    process.stdout.write(prompt)
    const stdin = process.stdin
    stdin.resume()
    stdin.setRawMode(true)
    stdin.setEncoding('utf8')
    let value = ''
    const cleanup = (): void => {
      stdin.setRawMode(false)
      stdin.pause()
      stdin.off('data', onData)
    }
    const onData = (chunk: string): void => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          cleanup()
          process.stdout.write('\n')
          resolve(value)
          return
        }
        if (char === '\u0003') {
          cleanup()
          process.stdout.write('\n')
          reject(new Error('已取消'))
          return
        }
        if (char === '\u007f' || char === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1)
            process.stdout.write('\b \b')
          }
          continue
        }
        value += char
        process.stdout.write('*')
      }
    }
    stdin.on('data', onData)
  })
}

async function resolvePassword(): Promise<string> {
  const fromEnv = config.admin.bootstrapPassword
  if (fromEnv) return fromEnv
  const first = await readPassword('请输入密码（10-64 位，含字母和数字）：')
  const second = await readPassword('请再次输入密码：')
  if (first !== second) throw new Error('两次输入的密码不一致')
  return first
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2))
  if (!options.username) {
    throw new Error('缺少 --username，例如：npm run admin:create -- --username admin')
  }
  const username = options.username.trim()
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) {
    throw new Error('登录名需 3-32 位，仅限字母、数字、下划线、点和横线')
  }

  const password = await resolvePassword()
  if (!ADMIN_PASSWORD_RULE.test(password)) {
    throw new Error('密码需 10-64 位且同时包含字母和数字')
  }

  await AppDataSource.initialize()
  try {
    const repo = AppDataSource.getRepository(AdminUserEntity)
    const existing = await repo.findOne({ where: { username } })
    if (existing) throw new Error(`管理员 ${username} 已存在`)
    const passwordService = new AdminPasswordService()
    const admin = repo.create({
      username,
      passwordHash: await passwordService.hash(password),
      role: options.role,
      status: 'active',
      displayName: options.displayName?.trim() || username,
    })
    const saved = await repo.save(admin)
    console.log(`管理员已创建：${saved.username}（${saved.role}，id=${saved.id}）`)
  } finally {
    await AppDataSource.destroy()
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
