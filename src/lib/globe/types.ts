export interface CountryCardData {
  code: string;
  name: string;
  live: boolean;
  placeCount: number;
  cover: { url: string; alt: string } | null;
}
