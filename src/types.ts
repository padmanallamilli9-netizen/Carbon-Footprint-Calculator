export interface CarbonLog {
  id: number;
  type: 'transport' | 'electricity' | 'waste';
  value: number;
  unit: string;
  timestamp: string;
  details: string;
}

export interface LocationData {
  city?: string;
  country_name?: string;
  latitude?: number;
  longitude?: number;
}

export interface Trip {
  start: [number, number];
  end: [number, number];
  distance: number;
  emissions: number;
}
