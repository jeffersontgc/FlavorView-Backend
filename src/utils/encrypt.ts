import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const algorithm = 'aes-256-cbc';

export const encrypt = (text: string, secret: string): string => {
  const secretBuffer = Buffer.from(secret);

  if (secretBuffer.length !== 32) {
    throw new Error(
      'Encryption secret must be exactly 32 bytes for AES-256-CBC',
    );
  }

  const iv = randomBytes(16);
  const cipher = createCipheriv(algorithm, secretBuffer, iv);
  let encrypted = cipher.update(text);
  encrypted = Buffer.concat([encrypted, cipher.final()]);
  return `${iv.toString('hex')}:${encrypted.toString('hex')}`;
};

export const decrypt = (text: string, secret: string): string => {
  const secretBuffer = Buffer.from(secret);

  if (secretBuffer.length !== 32) {
    throw new Error(
      'Decryption secret must be exactly 32 bytes for AES-256-CBC',
    );
  }

  const [ivString, encryptedText] = text.split(':');
  const iv = Buffer.from(ivString, 'hex');
  const encryptedTextBuffer = Buffer.from(encryptedText, 'hex');
  const decipher = createDecipheriv(algorithm, secretBuffer, iv);
  let decrypted = decipher.update(encryptedTextBuffer);
  decrypted = Buffer.concat([decrypted, decipher.final()]);
  return decrypted.toString();
};
