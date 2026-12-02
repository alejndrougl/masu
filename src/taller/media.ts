// Cada medio es un juego de parámetros físicos del motor, no un "pincel" con nombre bonito.
// Los valores salen de cómo se comporta la pintura real: el óleo arrastra y tarda en secar,
// el acrílico cubre y seca rápido, el gouache es mate y se reactiva con agua, la acuarela vive en el agua.

export type MediumId =
  | 'oleo' | 'oleo_suave' | 'acrilico' | 'gouache' | 'acuarela' | 'tinta_aguada'
  | 'espatula' | 'pincel_seco' | 'difuminador' | 'agua' | 'borrador';

export interface Medium {
  id: MediumId;
  /** deposita pintura en la superficie (falso = solo agua) */
  paints: boolean;
  /** cuánto carga al mojarlo en el color: 0 = no carga (difuminador, agua) */
  charge: number;
  flow: number;
  cover: number;
  impasto: number;
  wet: number;
  dryRate: number;
  oil: number;
  knife: number;
  dryBrush: number;
  pickup: number;
  rewet: number;
  deplete: number;
  water: number;
  /** cuánta agua suma el control "Agua" */
  waterFromSlider: number;
  /** cuánto aguado pierde cuerpo y cubre menos */
  waterThins: number;
  pigment: number;
  lift: number;
  hardness: number;
  bristles: number;
  bristleAmt: number;
  square: number;
  aspect: number;
  /** con el lápiz acostado, la huella se agranda (lado del pincel) */
  tiltSpread: number;
  followAzimuth: boolean;
  minSize: number;
  sizeCurve: number;
  flowCurve: number;
  /** separación entre toques, en fracción del radio */
  spacing: number;
  erase: boolean;
  /** física del agua cuando este medio la usa */
  sim: { evap: number; settle: number; granulation: number; edgeDark: number; flow: number };
}

const SIM_DEFAULT = { evap: 0.00035, settle: 0.0025, granulation: 0.6, edgeDark: 0.06, flow: 0.24 };

const base: Omit<Medium, 'id'> = {
  paints: true, charge: 1, flow: 0.9, cover: 0.85, impasto: 0.25, wet: 1, dryRate: 0.012, oil: 0.8, knife: 0, dryBrush: 0,
  pickup: 0.5, rewet: 0, deplete: 0.012, water: 0, waterFromSlider: 0, waterThins: 0, pigment: 0.5, lift: 0, hardness: 0.6,
  bristles: 26, bristleAmt: 0.7, square: 0, aspect: 1, tiltSpread: 1.2, followAzimuth: false, minSize: 0.35, sizeCurve: 0.8,
  flowCurve: 0.7, spacing: 0.08, erase: false, sim: SIM_DEFAULT,
};

export const MEDIA: Record<MediumId, Medium> = {
  oleo: { ...base, id: 'oleo' },
  oleo_suave: { ...base, id: 'oleo_suave', bristleAmt: 0.25, bristles: 40, impasto: 0.12, pickup: 0.7, hardness: 0.3, cover: 0.7 },
  acrilico: { ...base, id: 'acrilico', cover: 0.95, impasto: 0.16, pickup: 0.22, dryRate: 0.16, oil: 0.3, bristleAmt: 0.55, deplete: 0.016 },
  gouache: {
    ...base, id: 'gouache', cover: 1, impasto: 0.05, oil: 0, pickup: 0.35, rewet: 0.25, dryRate: 0.07, bristleAmt: 0.35, hardness: 0.75,
    waterFromSlider: 1, waterThins: 0.6, pigment: 0.7, sim: { ...SIM_DEFAULT, granulation: 0.2, edgeDark: 0.03 },
  },
  acuarela: {
    ...base, id: 'acuarela', paints: false, cover: 0.2, impasto: 0, oil: 0, water: 0.55, waterFromSlider: 0.8, pigment: 0.55, pickup: 0.05,
    bristleAmt: 0.15, hardness: 0.35, dryRate: 0, deplete: 0.004, spacing: 0.12, sim: SIM_DEFAULT,
  },
  tinta_aguada: {
    ...base, id: 'tinta_aguada', paints: false, cover: 0.2, impasto: 0, oil: 0, water: 0.45, waterFromSlider: 0.8, pigment: 1.1, pickup: 0.02,
    bristleAmt: 0.25, hardness: 0.5, dryRate: 0, deplete: 0.005, spacing: 0.1, sim: { ...SIM_DEFAULT, granulation: 0.1, edgeDark: 0.09, settle: 0.004 },
  },
  espatula: {
    ...base, id: 'espatula', impasto: 0.45, knife: 0.55, pickup: 0.75, bristleAmt: 0, square: 1, aspect: 1.7, hardness: 0.92, tiltSpread: 0.2,
    followAzimuth: true, minSize: 0.7, deplete: 0.02, spacing: 0.05, cover: 0.95,
  },
  pincel_seco: { ...base, id: 'pincel_seco', dryBrush: 1, flow: 0.75, deplete: 0.03, impasto: 0.08, bristleAmt: 0.9, bristles: 18, pickup: 0.15 },
  difuminador: { ...base, id: 'difuminador', charge: 0, pickup: 0.85, cover: 0.55, impasto: 0, bristleAmt: 0.35, hardness: 0.2, deplete: 0.02, flow: 0.9 },
  agua: {
    ...base, id: 'agua', paints: false, charge: 0, water: 0.5, waterFromSlider: 0.6, pigment: 0, lift: 0.08, bristleAmt: 0.2, hardness: 0.3, sim: SIM_DEFAULT,
  },
  borrador: { ...base, id: 'borrador', charge: 0, erase: true, bristleAmt: 0, hardness: 0.7, flow: 0.9, flowCurve: 0.4 },
};

export const MEDIA_ORDER: MediumId[] = ['oleo', 'oleo_suave', 'acrilico', 'gouache', 'acuarela', 'tinta_aguada', 'espatula', 'pincel_seco', 'difuminador', 'agua', 'borrador'];
