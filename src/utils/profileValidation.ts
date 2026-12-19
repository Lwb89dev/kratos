/**
 * Profile Validation Utilities
 * Shared validation logic for profile editing (onboarding and settings)
 */

import type { EditableProfile } from '../services/nostr/NostrProfilePublisher';
import { isSafeHttpsUrl, sanitizeText } from './security';

export interface ValidationErrors {
  [key: string]: string;
}

/**
 * Validate profile name
 */
export const validateName = (name?: string): string | null => {
  if (!name) return null; // Name is optional

  if (name.length > 50) {
    return 'Name must be 50 characters or less';
  }

  return null;
};

/**
 * Validate profile bio/about
 */
export const validateBio = (bio?: string): string | null => {
  if (!bio) return null; // Bio is optional

  if (bio.length > 500) {
    return 'Bio must be 500 characters or less';
  }

  return null;
};

/**
 * Validate Lightning address (LUD-16)
 */
export const validateLightningAddress = (lud16?: string): string | null => {
  if (!lud16) return null; // Lightning address is optional

  const lud16Pattern = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  if (!lud16Pattern.test(lud16)) {
    return 'Invalid Lightning address format';
  }

  return null;
};

/**
 * Validate URL format
 */
export const validateUrl = (url?: string): string | null => {
  if (!url) return null; // URL is optional

  const urlPattern = /^https?:\/\/.+/i;
  if (!urlPattern.test(url)) {
    return 'Must be a valid URL (http:// or https://)';
  }

  return null;
};

/**
 * Validate entire profile object
 * Returns object with field-specific error messages
 */
export const validateProfile = (profile: EditableProfile): ValidationErrors => {
  const errors: ValidationErrors = {};

  // Validate name
  const nameError = validateName(profile.name);
  if (nameError) {
    errors.name = nameError;
  }

  // Validate bio
  const bioError = validateBio(profile.about);
  if (bioError) {
    errors.about = bioError;
  }

  // Validate Lightning address
  const lud16Error = validateLightningAddress(profile.lud16);
  if (lud16Error) {
    errors.lud16 = lud16Error;
  }

  // Validate picture URL
  const pictureError = validateUrl(profile.picture);
  if (pictureError) {
    errors.picture = pictureError;
  }

  // Validate banner URL
  const bannerError = validateUrl(profile.banner);
  if (bannerError) {
    errors.banner = bannerError;
  }

  // Validate website URL
  const websiteError = validateUrl(profile.website);
  if (websiteError) {
    errors.website = websiteError;
  }

  return errors;
};

/**
 * Check if profile has any validation errors
 */
export const isProfileValid = (profile: EditableProfile): boolean => {
  const errors = validateProfile(profile);
  return Object.keys(errors).length === 0;
};

/**
 * Non-destructively merges Kratos `EditableProfile` updates onto an existing
 * `kind: 0` metadata JSON object, preserving unknown fields written by RUNSTR,
 * Damus, Primal, or Amethyst (such as `lud06`, `pronouns`, `bot`, etc.).
 */
export function mergeProfileMetadata(
  existingRaw: Record<string, unknown>,
  profile: EditableProfile
): Record<string, unknown> {
  const metadata: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(existingRaw)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    metadata[k] = v;
  }

  const name = sanitizeText(profile.display_name || profile.name, 50);
  if (name) {
    metadata.name = name;
  } else if (profile.name === '' && profile.display_name === '') {
    delete metadata.name;
  }

  if (profile.display_name !== undefined) {
    const cleanDisplay = sanitizeText(profile.display_name, 50);
    if (cleanDisplay && cleanDisplay !== metadata.name) {
      metadata.display_name = cleanDisplay;
    } else if (!cleanDisplay) {
      delete metadata.display_name;
    }
  }

  if (profile.about !== undefined) {
    const cleanAbout = sanitizeText(profile.about, 500);
    if (cleanAbout) metadata.about = cleanAbout;
    else delete metadata.about;
  }
  if (profile.picture !== undefined) {
    if (profile.picture && isSafeHttpsUrl(profile.picture)) metadata.picture = profile.picture.trim();
    else if (!profile.picture) delete metadata.picture;
  }
  if (profile.banner !== undefined) {
    if (profile.banner && isSafeHttpsUrl(profile.banner)) metadata.banner = profile.banner.trim();
    else if (!profile.banner) delete metadata.banner;
  }
  if (profile.lud16 !== undefined) {
    const cleanLud16 = sanitizeText(profile.lud16, 128);
    if (cleanLud16) metadata.lud16 = cleanLud16;
    else delete metadata.lud16;
  }
  if (profile.website !== undefined) {
    if (profile.website && isSafeHttpsUrl(profile.website)) metadata.website = profile.website.trim();
    else if (!profile.website) delete metadata.website;
  }
  if (profile.nip05 !== undefined) {
    const cleanNip05 = sanitizeText(profile.nip05, 128);
    if (cleanNip05) metadata.nip05 = cleanNip05;
    else delete metadata.nip05;
  }

  return metadata;
}
