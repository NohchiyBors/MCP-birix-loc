/**
 * Хранилище OAuth 2.0 токенов.
 *
 * Шифрование: AES-256-GCM, ключ — 32 байта (64 hex-символа) в TOKENS_ENCRYPTION_KEY.
 * Файл по умолчанию: .tokens-<hostname>.json — per-machine, чтобы при синхронизации
 * папки проекта через OneDrive/Dropbox/iCloud не было гонки записей и conflict-copy.
 * Можно переопределить через TOKENS_FILE.
 *
 * Безопасность файла:
 *   - mode 0600 (rw для владельца) — защита от прочтения другими пользователями.
 *   - Атомарная запись через .tmp + rename — не оставляем повреждённый файл при сбое.
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFile, writeFile, rename, unlink, chmod } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { hostname as osHostname } from 'node:os';
import type { TokenData } from '../types/bitrix.js';
import { logger } from '../logger.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96 бит — рекомендовано для GCM
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH_HEX = 64; // 32 байта = 256 бит
const FILE_MODE = 0o600;

function getEncryptionKey(): Buffer {
  const hex = process.env.TOKENS_ENCRYPTION_KEY;
  if (!hex || hex.length !== KEY_LENGTH_HEX) {
    throw new Error(
      `TOKENS_ENCRYPTION_KEY должен быть ${KEY_LENGTH_HEX}-символьной hex-строкой (32 байта). ` +
        'Сгенерируйте: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    );
  }
  if (!/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error('TOKENS_ENCRYPTION_KEY должен содержать только hex-символы (0-9, a-f).');
  }
  return Buffer.from(hex, 'hex');
}

/** Безопасный для FS суффикс из имени машины (ASCII-only, ограничен 64 симв.). */
function sanitizeHostname(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned || 'unknown-host';
}

function getTokensPath(): string {
  if (process.env.TOKENS_FILE && process.env.TOKENS_FILE.trim() !== '') {
    return process.env.TOKENS_FILE;
  }
  // По умолчанию — per-machine файл, чтобы избежать конфликтов синхронизации
  // (OneDrive/Dropbox/iCloud создают conflict-copy при гонках записи между машинами).
  return `.tokens-${sanitizeHostname(osHostname())}.json`;
}

/** Шифрует строку, возвращает base64(iv + authTag + ciphertext) */
function encrypt(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Формат: [iv(12)][authTag(16)][ciphertext]
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

/** Расшифровывает base64-строку, возвращает plain-текст */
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

// ─── Публичный API ────────────────────────────────────────────────────────────

/** Сохранить токены на диск (зашифрованно, mode 0600, атомарно). */
export async function saveTokens(tokens: TokenData): Promise<void> {
  const path = getTokensPath();
  const json = JSON.stringify(tokens, null, 2);
  const encrypted = encrypt(json);

  // Atomic write: пишем в .tmp, ставим mode, переименовываем
  const tmpPath = `${path}.tmp.${process.pid}.${randomBytes(4).toString('hex')}`;
  try {
    await writeFile(tmpPath, encrypted, { encoding: 'utf8', mode: FILE_MODE });
    // Дублируем chmod на случай, если umask мешал writeFile (актуально на Unix)
    try {
      await chmod(tmpPath, FILE_MODE);
    } catch {
      /* chmod не поддерживается на Windows — игнорируем */
    }
    await rename(tmpPath, path);
  } catch (err) {
    // Подчищаем недописанный tmp при ошибке
    try {
      await unlink(tmpPath);
    } catch {
      /* ignore */
    }
    throw err;
  }
  logger.info('Токены сохранены', { path });
}

/** Загрузить токены с диска. Возвращает null, если файл отсутствует или повреждён. */
export async function loadTokens(): Promise<TokenData | null> {
  const path = getTokensPath();
  if (!existsSync(path)) {
    return null;
  }
  try {
    const raw = await readFile(path, 'utf8');
    const json = decrypt(raw.trim());
    return JSON.parse(json) as TokenData;
  } catch (err) {
    logger.warn('Не удалось загрузить токены (файл повреждён или неверный ключ)', {
      message: (err as Error).message,
    });
    return null;
  }
}

/** Удалить файл с токенами */
export async function clearTokens(): Promise<void> {
  const path = getTokensPath();
  if (existsSync(path)) {
    await unlink(path);
    logger.info('Токены удалены', { path });
  }
}
