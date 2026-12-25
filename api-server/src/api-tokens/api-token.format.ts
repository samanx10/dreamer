import crypto from 'node:crypto';
import zlib from 'node:zlib';

/**
 * Raw token: `dr_` + 40 random base62 characters (238 bits) + a 6-character
 * checksum. The prefix lets people and secret scanners recognise a leaked
 * token; the checksum lets the API (and the CLI) reject typos and garbage
 * without a database lookup. The checksum is not a security control.
 */
export const API_TOKEN_PREFIX = 'dr_';
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const RANDOM_LENGTH = 40;
const CHECKSUM_LENGTH = 6; // 62^6 > 2^32, so a CRC-32 always fits
const FORMAT = /^dr_[0-9A-Za-z]{46}$/;

function checksum(random: string): string {
  let value = zlib.crc32(random);
  let out = '';
  for (let i = 0; i < CHECKSUM_LENGTH; i++) {
    out = ALPHABET[value % 62] + out;
    value = Math.floor(value / 62);
  }
  return out;
}

export function generateApiToken(): string {
  let random = '';
  for (let i = 0; i < RANDOM_LENGTH; i++) random += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return API_TOKEN_PREFIX + random + checksum(random);
}

export function isWellFormedApiToken(raw: string): boolean {
  if (!FORMAT.test(raw)) return false;
  const body = raw.slice(API_TOKEN_PREFIX.length);
  return checksum(body.slice(0, RANDOM_LENGTH)) === body.slice(RANDOM_LENGTH);
}

/** Does this credential claim to be an API token? (Session access tokens are JWTs and start with "eyJ".) */
export function looksLikeApiToken(credential: string): boolean {
  return credential.startsWith(API_TOKEN_PREFIX);
}

/** The first characters, stored and shown so a token can be recognised in a list. 8 of the 40 random characters. */
export function apiTokenHint(raw: string): string {
  return raw.slice(0, API_TOKEN_PREFIX.length + 8);
}
