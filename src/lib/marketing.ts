/** Flip this on when real logos and quotes are allowed to be shown. */
export const SHOW_SOCIAL_PROOF = false;

export interface SocialLogo {
  name: string;
}

export interface SocialQuote {
  quote: string;
  name: string;
  role: string;
}

export const socialProof: { logos: SocialLogo[]; quotes: SocialQuote[] } = {
  logos: [],
  quotes: [],
};
