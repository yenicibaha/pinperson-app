/**
 * Family roots outside the country of birth, for the "roots" theme.
 *
 * Rules for adding someone:
 *  - a public figure only, and a country (never a race, ethnicity or religion);
 *  - the linked article must state it about a parent, grandparent or ancestor;
 *  - list every such country the article names, or a right answer is marked wrong.
 * Checked against English Wikipedia on 2026-12-23.
 */
export interface OriginEntry {
  countries: string[];
  source: string;
}

const wiki = (title: string, ...countries: string[]): OriginEntry => ({
  countries,
  source: `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
});

export const ORIGINS: Record<string, OriginEntry | undefined> = Object.assign(Object.create(null), {
  // football
  'erling-haaland': wiki('Erling_Haaland', 'NO'),
  'hakan-calhanoglu': wiki('Hakan_Çalhanoğlu', 'TR'),
  'kenan-yildiz': wiki('Kenan_Yıldız', 'TR'),
  'kylian-mbappe': wiki('Kylian_Mbappé', 'CM', 'DZ'),
  'lamine-yamal': wiki('Lamine_Yamal', 'MA', 'GQ'),
  'zinedine-zidane': wiki('Zinedine_Zidane', 'DZ'),
  'zlatan-ibrahimovic': wiki('Zlatan_Ibrahimović', 'BA', 'HR'),
  'karim-benzema': wiki('Karim_Benzema', 'DZ'),
  'virgil-van-dijk': wiki('Virgil_van_Dijk', 'SR', 'CN'),
  'bukayo-saka': wiki('Bukayo_Saka', 'NG'),
  'ilkay-gundogan': wiki('İlkay_Gündoğan', 'TR'),
  'jamal-musiala': wiki('Jamal_Musiala', 'NG', 'PL', 'GB'),
  'mesut-ozil': wiki('Mesut_Özil', 'TR'),
  'orkun-kokcu': wiki('Orkun_Kökçü', 'TR'),
  'paulo-dybala': wiki('Paulo_Dybala', 'PL', 'IT'),
  'achraf-hakimi': wiki('Achraf_Hakimi', 'MA'),
  'fernando-muslera': wiki('Fernando_Muslera', 'UY'),
  'hakim-ziyech': wiki('Hakim_Ziyech', 'MA'),
  'harry-kane': wiki('Harry_Kane', 'IE'),
  'wayne-rooney': wiki('Wayne_Rooney', 'IE'),
  'lionel-messi': wiki('Lionel_Messi', 'IT', 'ES'),
  'mauro-icardi': wiki('Mauro_Icardi', 'IT'),
  // film, TV and music
  'nicole-kidman': wiki('Nicole_Kidman', 'AU'),
  'leonardo-dicaprio': wiki('Leonardo_DiCaprio', 'IT', 'DE', 'RU'),
  'al-pacino': wiki('Al_Pacino', 'IT'),
  'saoirse-ronan': wiki('Saoirse_Ronan', 'IE'),
  'jean-reno': wiki('Jean_Reno', 'ES'),
  'daniel-bruhl': wiki('Daniel_Brühl', 'DE'),
  'rami-malek': wiki('Rami_Malek', 'EG'),
  'emma-watson': wiki('Emma_Watson', 'GB'),
  'timothee-chalamet': wiki('Timothée_Chalamet', 'FR'),
  'idris-elba': wiki('Idris_Elba', 'SL', 'GH'),
  'scarlett-johansson': wiki('Scarlett_Johansson', 'DK', 'SE', 'PL', 'RU'),
  'meryem-uzerli': wiki('Meryem_Uzerli', 'TR'),
});

/** Middle of each country and the radius of a circle with about the same area. */
export const ORIGIN_COUNTRIES: Record<string, { lat: number; lng: number; radiusKm: number }> = {
  AU: { lat: -25.3, lng: 134.5, radiusKm: 1560 },
  BA: { lat: 44.2, lng: 17.8, radiusKm: 128 },
  CA: { lat: 56.0, lng: -100.0, radiusKm: 1780 },
  CD: { lat: -2.9, lng: 23.7, radiusKm: 860 },
  CM: { lat: 5.7, lng: 12.7, radiusKm: 390 },
  CN: { lat: 35.9, lng: 104.2, radiusKm: 1740 },
  DE: { lat: 51.1, lng: 10.4, radiusKm: 337 },
  DK: { lat: 56.0, lng: 10.0, radiusKm: 150 },
  DZ: { lat: 28.2, lng: 2.6, radiusKm: 870 },
  EG: { lat: 26.8, lng: 30.0, radiusKm: 565 },
  ES: { lat: 40.2, lng: -3.6, radiusKm: 400 },
  FR: { lat: 46.6, lng: 2.4, radiusKm: 420 },
  GB: { lat: 54.0, lng: -2.5, radiusKm: 350 },
  GF: { lat: 4.0, lng: -53.1, radiusKm: 165 },
  GH: { lat: 7.9, lng: -1.2, radiusKm: 275 },
  GP: { lat: 16.2, lng: -61.5, radiusKm: 40 },
  GQ: { lat: 1.7, lng: 10.4, radiusKm: 95 },
  HR: { lat: 45.0, lng: 16.0, radiusKm: 180 },
  IE: { lat: 53.2, lng: -8.0, radiusKm: 150 },
  IT: { lat: 42.8, lng: 12.6, radiusKm: 400 },
  LR: { lat: 6.4, lng: -9.4, radiusKm: 190 },
  MA: { lat: 32.0, lng: -6.3, radiusKm: 400 },
  NG: { lat: 9.1, lng: 8.1, radiusKm: 540 },
  NO: { lat: 62.0, lng: 10.0, radiusKm: 400 },
  PL: { lat: 52.1, lng: 19.4, radiusKm: 315 },
  RU: { lat: 58.0, lng: 60.0, radiusKm: 2000 },
  SE: { lat: 61.0, lng: 15.5, radiusKm: 450 },
  SL: { lat: 8.5, lng: -11.8, radiusKm: 150 },
  SN: { lat: 14.4, lng: -14.5, radiusKm: 250 },
  SR: { lat: 4.1, lng: -55.9, radiusKm: 225 },
  TR: { lat: 39.0, lng: 35.3, radiusKm: 500 },
  UY: { lat: -32.8, lng: -56.0, radiusKm: 235 },
};
