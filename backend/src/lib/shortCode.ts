import { randomInt } from "node:crypto";

export const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const DEFAULT_LENGTH = 7;

// crypto randomness (not Math.random) so codes can't be predicted.
// randomInt uses rejection sampling internally, so there is no modulo bias
// (a plain `byte % 62` would favour the first 8 characters of the alphabet).
export function generateShortCode(length = DEFAULT_LENGTH): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += ALPHABET[randomInt(ALPHABET.length)];
  }
  return code;
}
