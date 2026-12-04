import bcrypt from "bcrypt";

export const BCRYPT_COST = 12;
const commonPasswords = new Set([
  "password", "password1", "password123", "1234567890", "qwerty123",
  "letmein123", "welcome123", "admin123", "odads123", "kasim1234"
]);

export function passwordError(password) {
  if (typeof password !== "string") return "Password is required.";
  if (password.length < 10) return "Password must be at least 10 characters.";
  if (Buffer.byteLength(password, "utf8") > 72) return "Password must be 72 bytes or fewer.";
  if (!/[A-Za-z]/.test(password)) return "Password must contain a letter.";
  if (!/\d/.test(password)) return "Password must contain a number.";
  if (commonPasswords.has(password.toLowerCase())) return "Choose a less common password.";
  return null;
}

export async function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_COST);
}

export function isStrongPassword(password) {
  return passwordError(password) === null;
}
