import * as Crypto from 'expo-crypto';

/** Random 16-byte hex salt for the hidden-folder password. */
export async function newSalt(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(16);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 of "<salt>:<password>" as hex. */
export async function hashPassword(pw: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pw}`);
}

export async function verifyPassword(
  pw: string,
  salt: string,
  hash: string,
): Promise<boolean> {
  return (await hashPassword(pw, salt)) === hash;
}
