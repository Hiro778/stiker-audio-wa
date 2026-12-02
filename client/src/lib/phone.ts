export interface NormalizedPhone {
  valid: boolean;
  digits: string;
  formatted: string;
  waMeUrl: string | null;
}

export function normalizeWhatsAppPhone(countryCode: string, rawInput: string): NormalizedPhone {
  const cleanCode = countryCode.replace(/\D/g, '');
  let cleanLocal = rawInput.replace(/\D/g, '');

  // Strip accidental leading country code or leading 0 so +62 never becomes +6262...
  if (cleanCode && cleanLocal.startsWith(cleanCode) && cleanLocal.length > cleanCode.length + 5) {
    cleanLocal = cleanLocal.slice(cleanCode.length);
  }
  cleanLocal = cleanLocal.replace(/^0+/, '');

  const digits = `${cleanCode}${cleanLocal}`;
  const valid = cleanLocal.length >= 6 && digits.length >= 8 && digits.length <= 15;

  return {
    valid,
    digits,
    formatted: digits ? `+${digits}` : '',
    waMeUrl: valid ? `https://wa.me/${digits}` : null,
  };
}
