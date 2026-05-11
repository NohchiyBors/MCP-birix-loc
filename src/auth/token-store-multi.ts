/**
 * Multi-tenant token store для Marketplace-приложения.
 *
 * Хранит зашифрованные токены OAuth для каждого установленного портала Bitrix24
 * отдельно (по `member_id`). Для одного установленного портала — один файл.
 *
 * Структура каталога:
 *   ${TOKENS_DIR}/${sha256(member_id)}.enc
 *
 * По умолчанию каталог per-machine: `.tokens-<hostname>` — чтобы при синхронизации
 * папки проекта через OneDrive/Dropbox/iCloud не было гонки записей.
 * Можно переопределить через TOKENS_DIR.
 *
 * Шифрование, режим файла, атомарная запись — те же гарантии, что в token-store.ts.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, unlink, chmod, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { hostname as osHostname } from 'node:os';
import type { TokenData } from '../types/bitrix.js';
import { logger } from '../logger.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH_HEX = 64;
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;

function getEncryptionKey(): Buffer {
  const hex = process.env.TOKENS_ENCRYPTION_KEY;
  if (!hex || hex.length !== KEY_LENGTH_HEX) {
    throw new Error(
      `TOKENS_ENCRYPTION_KEY должен быть ${KEY_LENGTH_HEX}-символьной hex-строкой (32 байта).`
    );
  }
  if (!/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error('TOKENS_ENCRYPTION_KEY должен содержать только hex-символы.');
  }
  return Buffer.from(hex, 'hex');
}

/** Безопасный для FS суффикс из имени машины (ASCII-only, ограничен 64 симв.). */
function sanitizeHostname(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned || 'unknown-host';
}

function getTokensDir(): string {
  if (process.env.TOKENS_DIR && process.env.TOKENS_DIR.trim() !== '') {
    return process.env.TOKENS_DIR;
  }
  // По умолчанию — per-machine каталог, чтобы избежать гонок sync-сервисов между машинами.
  return `.tokens-${sanitizeHostname(osHostname())}`;
}

/** Имя файла для портала. sha256 — чтобы member_id с нестандартными символами не разрушали FS. */
function fileNameFor(memberId: string): string {
  if (!memberId || typeof memberId !== 'string') {
    throw new Error('memberId должен быть непустой строкой');
  }
  const hash = createHash('sha256').update(memberId).digest('hex');
  return `${hash}.enc`;
}

function pathFor(memberId: string): string {
  return join(getTokensDir(), fileNameFor(memberId));
}

function encrypt(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

function decrypt(encoded: string): string {
  const key = getEncryptionKey();
  const buf = Buffer.from(encoded, 'base64');
  if (buf.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Файл токенов повреждён (слишком короткий)');
  }
  const iv = buf.subarray(0, IV_LENGTH);
  const authTag = buf.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const ciphertext = buf.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  return decipher.update(ciphertext, undefined, 'utf8') + decipher.final('utf8');
}

async function ensureDir(): Promise<string> {
  const dir = getTokensDir();
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true, mode: DIR_MODE });
  }
  return dir;
}

// ─── Публичный API ────────────────────────────────────────────────────────────

/** Сохранить токены конкретного портала (по member_id). */
export async function saveTokensFor(memberId: string, tokens: TokenData): Promise<void> {
  await ensureDir();
  const path = pathFor(memberId);
  const json = JSON.stringify(tokens, null, 2);
  const encrypted = encrypt(json);

  const tmpPath = `${path}.tmp.${process.pid}.${randomBytes(4).toString('hex')}`;
  try {
    await writeFile(tmpPath, encrypted, { encoding: 'utf8', mode: FILE_MODE });
    try {
      await chmod(tmpPath, FILE_MODE);
    } catch {
      /* Windows не поддерживает Unix-mode — игнорируем */
    }
    await rename(tmpPath, path);
  } catch (err) {
    try {
      await unlink(tmpPath);
    } catch {
      /* ignore */
    }
    throw err;
  }
  logger.info('Токены сохранены (multi-store)', { member_id: memberId });
}

/** Загрузить токены портала. Возвращает null, если нет файла или повреждён. */
export async function loadTokensFor(memberId: string): Promise<TokenData | null> {
  const path = pathFor(memberId);
  if (!existsSync(path)) return null;
  try {
    const raw = await readFile(path, 'utf8');
    const json = decrypt(raw.trim());
    return JSON.parse(json) as TokenData;
  } catch (err) {
    logger.warn('Не удалось загрузить токены (multi-store)', {
      member_id: memberId,
      message: (err as Error).message,
    });
    return null;
  }
}

/** Удалить токены портала. */
export async function deleteTokensFor(memberId: string): Promise<void> {
  const path = pathFor(memberId);
  if (existsSync(path)) {
    await unlink(path);
    logger.info('Токены удалены (multi-store)', { member_id: memberId });
  }
}

/** Список количества зарегистрированных порталов (без расшифровки данных). */
export async function countTenants(): Promise<number> {
  const dir = getTokensDir();
  if (!existsSync(dir)) return 0;
  const entries = await readdir(dir);
  return entries.filter((n) => n.endsWith('.enc')).length;
}
