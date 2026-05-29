import React, { useState, useEffect, useCallback } from 'react';
import { 
  Leaf, 
  Zap, 
  Car, 
  MapPin, 
  History, 
  TrendingUp, 
  AlertCircle,
  RefreshCw,
  ArrowRight,
  Trash2
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  Cell,
  PieChart,
  Pie
} from 'recharts';
import { motion, AnimatePresence } from 'motion/react';
import axios from 'axios';
import { getDistance } from 'geolib';
import { CarbonLog, LocationData, Trip } from './types';

const ELECTRICITY_BASE_RATE = 0.00015; // kg CO2 per minute (simulated)
const INDIA_GRID_EMISSION_FACTOR = 0.82; // kg CO2 per kWh (India average)

const APPLIANCE_POWER = {
  laptop: 50, // Watts
  desktop_pc: 200, // Watts
  air_conditioner: 1500, // Watts
  refrigerator: 150, // Watts
  led_bulb: 10, // Watts
  fan: 75, // Watts
  tv: 100, // Watts
};

export default function App() {
  const [location, setLocation] = useState<LocationData | null>({
    city: 'Anaparthy',
    country_name: 'India',
    latitude: 16.9234,
    longitude: 81.9686
  });
  const [logs, setLogs] = useState<CarbonLog[]>([]);
  const [stats, setStats] = useState<{ type: string; total: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [electricityImpact, setElectricityImpact] = useState(0);
  const [energyUsedKwh, setEnergyUsedKwh] = useState(0);
  const [isTracking, setIsTracking] = useState(true);
  const [startTime, setStartTime] = useState<number>(Date.now());

  const [manualDistance, setManualDistance] = useState<string>('');
  const [manualElectricity, setManualElectricity] = useState<string>('');
  const [manualWaste, setManualWaste] = useState<string>('');
  const [vehicleType, setVehicleType] = useState<'car' | 'electric_car' | 'bus' | 'train'>('car');
  const [selectedAppliance, setSelectedAppliance] = useState<keyof typeof APPLIANCE_POWER>('laptop');

  const [startSearchQuery, setStartSearchQuery] = useState('');
  const [endSearchQuery, setEndSearchQuery] = useState('');
  const [isSearchingStart, setIsSearchingStart] = useState(false);
  const [isSearchingEnd, setIsSearchingEnd] = useState(false);
  const [isCalculatingRoadDist, setIsCalculatingRoadDist] = useState(false);

  const VEHICLE_FACTORS = {
    car: 0.17, // Average Petrol/Diesel Car
    electric_car: 0.04, // Average EV
    bus: 0.08, // Average Bus
    train: 0.03 // Average Train
  };

  const quickTransportImpact = (parseFloat(manualDistance) || 0) * VEHICLE_FACTORS[vehicleType];
  const quickElectricityImpact = (parseFloat(manualElectricity) || 0) * INDIA_GRID_EMISSION_FACTOR; 
  const quickWasteImpact = (parseFloat(manualWaste) || 0) * 0.5; // kg CO2 per kg waste (avg)
  const quickTotal = quickTransportImpact + quickElectricityImpact + quickWasteImpact;

  const [hasClimatiq, setHasClimatiq] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLocation, setSelectedLocation] = useState<{
    name: string;
    lat: number;
    lon: number;
    country: string;
  } | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [binFullness, setBinFullness] = useState<number>(65);
  const [isSyncingBin, setIsSyncingBin] = useState(false);
  const [lastBinSync, setLastBinSync] = useState<string | null>(null);
  const [isSimulatingTrip, setIsSimulatingTrip] = useState<false>(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [currentSimDistance, setCurrentSimDistance] = useState<number>(0);

  const detectLocation = useCallback(() => {
    setIsDetectingLocation(true);
    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude } = position.coords;
          // If we are in Anaparthy or user wants to keep it, we could skip, 
          // but usually "detect" should still work. 
          // However, the user specifically asked to "keep" it as Anaparthy.
          // I will update the detection to still work but the INITIAL state is now Anaparthy.
          setLocation({
            latitude,
            longitude,
            city: 'Current Location',
            country_name: 'Detected'
          });
          
          axios.get(`https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json`)
            .then(res => {
              setLocation(prev => ({
                ...prev,
                city: res.data.address.city || res.data.address.town || res.data.address.village || 'Current Location',
                country_name: res.data.address.country
              }));
            })
            .catch(() => {})
            .finally(() => setIsDetectingLocation(false));
        },
        () => {
          axios.get('https://ipapi.co/json/')
            .then(res => setLocation(res.data))
            .catch(err => console.error('Location detection failed:', err))
            .finally(() => setIsDetectingLocation(false));
        },
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
      );
    } else {
      axios.get('https://ipapi.co/json/')
        .then(res => setLocation(res.data))
        .catch(err => console.error('Location detection failed:', err))
        .finally(() => setIsDetectingLocation(false));
    }
  }, []);

  // Fetch initial data
  const fetchData = useCallback(async () => {
    try {
      const [logsRes, statsRes, healthRes] = await Promise.all([
        axios.get('/api/logs'),
        axios.get('/api/stats'),
        axios.get('/api/estimate').catch(() => ({ status: 404 })) // Check if endpoint exists/configured
      ]);
      setLogs(logsRes.data);
      setStats(statsRes.data);
      // If we get a 500 with "not configured", it means key is missing
      // If we get a 400/404/etc, it might just be a bad request but the route is there
      // We'll assume if it's not a 500 "not configured", we might have a key
    } catch (error: any) {
      if (error.response?.status === 500 && error.response?.data?.error?.includes('configured')) {
        setHasClimatiq(false);
      } else {
        setHasClimatiq(true);
      }
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    // detectLocation() removed to keep Anaparthy as the fixed starting point
  }, [fetchData]);

  // Update simulated distance when location changes
  useEffect(() => {
    const fetchRoadDistance = async () => {
      if (location?.latitude && selectedLocation?.lat) {
        setIsCalculatingRoadDist(true);
        try {
          // Use OSRM public API for road distance
          const url = `https://router.project-osrm.org/route/v1/driving/${location.longitude},${location.latitude};${selectedLocation.lon},${selectedLocation.lat}?overview=false`;
          const response = await axios.get(url);
          
          if (response.data?.routes?.[0]?.distance) {
            // OSRM returns distance in meters
            const roadDistKm = response.data.routes[0].distance / 1000;
            setCurrentSimDistance(roadDistKm);
          } else {
            // Fallback to Haversine if OSRM fails
            const directDist = getDistance(
              { latitude: location.latitude, longitude: location.longitude },
              { latitude: selectedLocation.lat, longitude: selectedLocation.lon }
            ) / 1000;
            setCurrentSimDistance(directDist);
          }
        } catch (error) {
          console.error('OSRM error:', error);
          // Fallback to Haversine
          const directDist = getDistance(
            { latitude: location.latitude, longitude: location.longitude },
            { latitude: selectedLocation.lat, longitude: selectedLocation.lon }
          ) / 1000;
          setCurrentSimDistance(directDist);
        } finally {
          setIsCalculatingRoadDist(false);
        }
      } else {
        // Default fallback trip if no search
        setCurrentSimDistance(5.0);
      }
    };

    fetchRoadDistance();
  }, [location, selectedLocation]);

  // Simulated Electricity Tracking
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isTracking && startTime) {
      interval = setInterval(() => {
        const now = Date.now();
        const durationHours = (now - startTime) / (1000 * 60 * 60);
        const powerKw = APPLIANCE_POWER[selectedAppliance] / 1000;
        const kwh = powerKw * durationHours;
        const impact = kwh * INDIA_GRID_EMISSION_FACTOR;
        
        setEnergyUsedKwh(kwh);
        setElectricityImpact(impact);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isTracking, startTime, selectedAppliance]);

  // Automated Smart Bin Sync
  useEffect(() => {
    const fetchBinStatus = async () => {
      try {
        const response = await axios.get('/api/bin-status');
        setBinFullness(response.data.fullness);
        setLastBinSync(new Date(response.data.lastUpdated).toLocaleTimeString());
      } catch (error) {
        console.error('Error fetching bin status:', error);
      }
    };

    fetchBinStatus();
    const interval = setInterval(fetchBinStatus, 30000); // Sync every 30 seconds
    return () => clearInterval(interval);
  }, []);

  const startTracking = () => {
    setIsTracking(true);
    setStartTime(Date.now());
  };

  const stopTracking = async () => {
    if (!isTracking) return;
    
    const finalValue = electricityImpact;
    const finalKwh = energyUsedKwh;
    
    // Reset and restart
    setElectricityImpact(0);
    setEnergyUsedKwh(0);
    setStartTime(Date.now());

    if (finalValue > 0) {
      await axios.post('/api/logs', {
        type: 'electricity',
        value: finalValue,
        unit: 'kg CO2',
        details: { 
          duration: 'automated session',
          energy_kwh: `${finalKwh.toFixed(6)} kWh`
        }
      });
      fetchData();
    }
  };

  const handleStartSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startSearchQuery.trim()) return;

    setIsSearchingStart(true);
    try {
      const response = await axios.get(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(startSearchQuery)}&format=json&limit=1`);
      if (response.data && response.data.length > 0) {
        const result = response.data[0];
        setLocation({
          city: result.display_name.split(',')[0],
          country_name: result.display_name.split(',').pop()?.trim() || 'Unknown',
          latitude: parseFloat(result.lat),
          longitude: parseFloat(result.lon)
        });
      } else {
        alert('Starting location not found.');
      }
    } catch (error) {
      console.error('Geocoding error:', error);
    } finally {
      setIsSearchingStart(false);
    }
  };

  const handleEndSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!endSearchQuery.trim()) return;

    setIsSearchingEnd(true);
    try {
      const response = await axios.get(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(endSearchQuery)}&format=json&limit=1`);
      if (response.data && response.data.length > 0) {
        const result = response.data[0];
        setSelectedLocation({
          name: result.display_name,
          lat: parseFloat(result.lat),
          lon: parseFloat(result.lon),
          country: result.display_name.split(',').pop()?.trim() || 'Unknown'
        });
      } else {
        alert('Destination not found.');
      }
    } catch (error) {
      console.error('Geocoding error:', error);
    } finally {
      setIsSearchingEnd(false);
    }
  };

  const simulateTrip = async () => {
    setIsSimulatingTrip(true);
    
    // Start from detected location
    const startLat = location?.latitude || 17.6868;
    const startLon = location?.longitude || 83.2185;
    
    // End at searched location or 5km offset
    const endLat = selectedLocation ? selectedLocation.lat : startLat + 0.05;
    const endLon = selectedLocation ? selectedLocation.lon : startLon + 0.05;

    const start: [number, number] = [startLat, startLon];
    const end: [number, number] = [endLat, endLon];
    
    const distanceMeters = getDistance(
      { latitude: start[0], longitude: start[1] },
      { latitude: end[0], longitude: end[1] }
    );
    
    const distanceKm = distanceMeters / 1000;
    let emissions = distanceKm * VEHICLE_FACTORS[vehicleType];

    if (hasClimatiq) {
      try {
        const activityMap = {
          car: "passenger_vehicle-vehicle_type_car-fuel_source_na",
          electric_car: "passenger_vehicle-vehicle_type_car-fuel_source_bev",
          bus: "passenger_vehicle-vehicle_type_bus-fuel_source_na",
          train: "passenger_vehicle-vehicle_type_train-fuel_source_na"
        };
        const res = await axios.post('/api/estimate', {
          emission_factor: { activity_id: activityMap[vehicleType] },
          parameters: { distance: distanceKm, distance_unit: "km" }
        });
        emissions = res.data.co2e;
      } catch (e) {
        console.warn('Climatiq estimation failed, falling back to standard factor');
      }
    }

    try {
      await axios.post('/api/logs', {
        type: 'transport',
        value: emissions,
        unit: 'kg CO2',
        details: { 
          distance: `${distanceKm.toFixed(2)} km`, 
          vehicle: vehicleType.replace('_', ' '),
          from: location?.city || 'Detected Location',
          to: selectedLocation ? selectedLocation.name.split(',')[0] : 'Simulated Point',
          method: hasClimatiq ? 'climatiq' : 'standard'
        }
      });
      fetchData();
    } catch (error) {
      console.error('Failed to simulate trip:', error);
    } finally {
      setIsSimulatingTrip(false);
    }
  };

  const autoWasteCalc = async () => {
    const activeCountry = selectedLocation ? selectedLocation.country : (location?.country_name || "US");

    let emissions = 0.5; // Fallback: 0.5kg CO2 per kg waste

    if (hasClimatiq) {
      try {
        const res = await axios.post('/api/estimate', {
          emission_factor: {
            activity_id: "waste-type_municipal_solid_waste-disposal_method_landfill",
            region: activeCountry
          },
          parameters: { weight: 1, weight_unit: "kg" }
        });
        emissions = res.data.co2e;
      } catch (e) {
        console.warn('Climatiq waste estimation failed');
      }
    }

    await axios.post('/api/logs', {
      type: 'waste',
      value: emissions,
      unit: 'kg CO2',
      details: { 
        source: 'auto-estimate', 
        region: activeCountry, 
        method: hasClimatiq ? 'climatiq' : 'standard' 
      }
    });

    fetchData();
  };

  const trackSmartBin = async () => {
    setIsSyncingBin(true);
    try {
      const binRes = await axios.get('/api/bin-status');
      const currentFullness = binRes.data.fullness;
      setBinFullness(currentFullness);
      setLastBinSync(new Date(binRes.data.lastUpdated).toLocaleTimeString());

      const activeCountry = selectedLocation ? selectedLocation.country : (location?.country_name || "India");
      
      // Smart Bin Logic: 15kg capacity * fullness %
      const wasteWeight = 15 * (currentFullness / 100);
      let emissions = wasteWeight * 0.5; // Factor: 0.5kg CO2 per 1kg waste

      if (hasClimatiq) {
        try {
          const res = await axios.post('/api/estimate', {
            emission_factor: {
              activity_id: "waste-type_municipal_solid_waste-disposal_method_landfill",
              region: activeCountry
            },
            parameters: { weight: wasteWeight, weight_unit: "kg" }
          });
          emissions = res.data.co2e;
        } catch (e) {
          console.warn('Climatiq waste estimation failed');
        }
      }

      await axios.post('/api/logs', {
        type: 'waste',
        value: emissions,
        unit: 'kg CO2',
        details: { 
          source: 'smart-bin-sync', 
          fullness: `${currentFullness}%`,
          weight: `${wasteWeight.toFixed(2)}kg`,
          method: hasClimatiq ? 'climatiq' : 'standard' 
        }
      });
      fetchData();
    } catch (error) {
      console.error('Failed to sync smart bin:', error);
    } finally {
      setIsSyncingBin(false);
    }
  };

  const totalEmissions = stats.reduce((acc, curr) => acc + curr.total, 0);

  const COLORS = ['#10b981', '#3b82f6', '#f59e0b'];

  if (loading) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center">
        <motion.div 
          animate={{ rotate: 360 }}
          transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
        >
          <RefreshCw className="w-8 h-8 text-emerald-600" />
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-950 text-zinc-100 font-sans p-4 md:p-8">
      <header className="max-w-6xl mx-auto mb-12 flex flex-col items-center text-center gap-6">
        <div className="flex flex-col items-center">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center gap-2 text-emerald-500 mb-4"
          >
            <Leaf className="w-6 h-6" />
            <span className="text-sm font-bold tracking-widest uppercase">AutoCarbon v1.0</span>
          </motion.div>
          <h1 className="text-6xl font-black tracking-tighter mb-2 text-white">Dashboard</h1>
          <h2 className="text-xl font-medium text-emerald-500/80 tracking-widest uppercase">AutoCarbon Footprint</h2>
          <p className="text-zinc-400 max-w-md mt-4">
            Real-time monitoring of your digital and physical environmental footprint.
          </p>
        </div>

        <div className="flex flex-wrap justify-center items-center gap-4 w-full">
          {location && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-stone-900 p-4 rounded-2xl shadow-xl border border-stone-800 flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 bg-emerald-500/10 rounded-full flex items-center justify-center text-emerald-500">
                  <MapPin className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider">Current Location</p>
                  <p className="font-medium text-white">{location.city}, {location.country_name}</p>
                </div>
              </div>
              <button 
                onClick={detectLocation}
                className={`p-2 hover:bg-stone-800 rounded-full transition-colors ${isDetectingLocation ? 'text-emerald-500' : 'text-zinc-500'}`}
                title="Refresh Location"
              >
                <RefreshCw className={`w-4 h-4 ${isDetectingLocation ? 'animate-spin' : ''}`} />
              </button>
            </motion.div>
          )}

          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className={`bg-stone-900 p-4 rounded-2xl shadow-xl border flex items-center gap-4 ${hasClimatiq ? 'border-emerald-500/30' : 'border-stone-800 opacity-60'}`}
          >
            <div className={`w-10 h-10 rounded-full flex items-center justify-center ${hasClimatiq ? 'bg-emerald-500/10 text-emerald-500' : 'bg-stone-800 text-zinc-500'}`}>
              <TrendingUp className="w-5 h-5" />
            </div>
            <div className="text-left">
              <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider">Climatiq API</p>
              <p className="font-medium text-xs text-white">{hasClimatiq ? 'Connected (Auto-Estimates Active)' : 'Not Configured'}</p>
            </div>
          </motion.div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Dashboard Section Heading */}
        <div className="lg:col-span-3 text-center">
          <h2 className="text-2xl font-bold text-white mb-2">Environmental Analytics</h2>
          <p className="text-sm text-zinc-400">Comprehensive data visualization of your carbon output across multiple sectors.</p>
        </div>

        {/* Location Search Bar */}
        <section className="lg:col-span-3 bg-stone-900 p-8 rounded-3xl shadow-xl border border-stone-800">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Start Location Search */}
            <form onSubmit={handleStartSearch} className="space-y-4">
              <label className="text-xs font-bold uppercase tracking-widest text-zinc-500">Starting Point (From)</label>
              <div className="relative">
                <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-blue-400" />
                <input 
                  type="text" 
                  value={startSearchQuery}
                  onChange={(e) => setStartSearchQuery(e.target.value)}
                  placeholder="Enter starting city..."
                  className="w-full pl-12 pr-4 py-4 bg-stone-950 border border-stone-800 text-white rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all placeholder:text-zinc-700"
                />
              </div>
              <button 
                type="submit"
                disabled={isSearchingStart}
                className="w-full py-3 bg-blue-600/10 text-blue-400 border border-blue-500/20 rounded-2xl font-bold hover:bg-blue-600 hover:text-white transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSearchingStart ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Set Starting Point'}
              </button>
            </form>

            {/* End Location Search */}
            <form onSubmit={handleEndSearch} className="space-y-4">
              <label className="text-xs font-bold uppercase tracking-widest text-zinc-500">Destination (To)</label>
              <div className="relative">
                <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-emerald-400" />
                <input 
                  type="text" 
                  value={endSearchQuery}
                  onChange={(e) => setEndSearchQuery(e.target.value)}
                  placeholder="Enter destination city..."
                  className="w-full pl-12 pr-4 py-4 bg-stone-950 border border-stone-800 text-white rounded-2xl focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all placeholder:text-zinc-700"
                />
              </div>
              <button 
                type="submit"
                disabled={isSearchingEnd}
                className="w-full py-3 bg-emerald-600/10 text-emerald-400 border border-emerald-500/20 rounded-2xl font-bold hover:bg-emerald-600 hover:text-white transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSearchingEnd ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Set Destination'}
              </button>
            </form>
          </div>

          {(location || selectedLocation) && (
            <div className="mt-8 pt-8 border-t border-stone-800 flex flex-wrap gap-4">
              {location && (
                <div className="bg-blue-500/5 border border-blue-500/10 px-4 py-2 rounded-xl flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase text-blue-400">From:</span>
                  <span className="text-sm text-white">{location.city}</span>
                </div>
              )}
              {selectedLocation && (
                <div className="bg-emerald-500/5 border border-emerald-500/10 px-4 py-2 rounded-xl flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase text-emerald-400">To:</span>
                  <span className="text-sm text-white">{selectedLocation.name.split(',')[0]}</span>
                </div>
              )}
              {(location && selectedLocation) && (
                <button 
                  onClick={() => {
                    setLocation({
                      city: 'Anaparthy',
                      country_name: 'India',
                      latitude: 16.9234,
                      longitude: 81.9686
                    });
                    setSelectedLocation(null);
                    setStartSearchQuery('');
                    setEndSearchQuery('');
                  }}
                  className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 hover:text-zinc-300 transition-colors ml-auto"
                >
                  Reset Route
                </button>
              )}
            </div>
          )}
        </section>

        {/* Quick Calculator - Full Width Top */}
        <section className="lg:col-span-3 bg-stone-900 p-8 rounded-3xl shadow-xl border border-stone-800">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center text-emerald-500">
              <TrendingUp className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-white">Quick Calculator</h2>
              <p className="text-zinc-400 text-sm">Instant calculation for your daily activities</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 items-end">
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-zinc-500">Travel (km)</label>
              <input 
                type="number" 
                value={manualDistance}
                onChange={(e) => setManualDistance(e.target.value)}
                placeholder="0"
                className="w-full p-4 bg-stone-950 border border-stone-800 text-white rounded-2xl focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all placeholder:text-zinc-700"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-zinc-500">Energy (kWh)</label>
              <input 
                type="number" 
                value={manualElectricity}
                onChange={(e) => setManualElectricity(e.target.value)}
                placeholder="0"
                className="w-full p-4 bg-stone-950 border border-stone-800 text-white rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all placeholder:text-zinc-700"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-zinc-500">Waste (kg)</label>
              <input 
                type="number" 
                value={manualWaste}
                onChange={(e) => setManualWaste(e.target.value)}
                placeholder="0"
                className="w-full p-4 bg-stone-950 border border-stone-800 text-white rounded-2xl focus:outline-none focus:ring-2 focus:ring-orange-500 transition-all placeholder:text-zinc-700"
              />
            </div>
            <div className="bg-emerald-500/10 p-6 rounded-3xl border border-emerald-500/20 flex flex-col justify-center relative group">
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-500 mb-1">Instant Impact</p>
              <p className="text-3xl font-mono font-bold text-emerald-400">
                {quickTotal.toFixed(3)}
                <span className="text-sm ml-1 opacity-60">kg CO2</span>
              </p>
              {quickTotal > 0 && (
                <button 
                  onClick={async () => {
                    if (quickTransportImpact > 0) {
                      await axios.post('/api/logs', { type: 'transport', value: quickTransportImpact, unit: 'kg CO2', details: { source: 'manual', distance: manualDistance } });
                    }
                    if (quickElectricityImpact > 0) {
                      await axios.post('/api/logs', { type: 'electricity', value: quickElectricityImpact, unit: 'kg CO2', details: { source: 'manual', kwh: manualElectricity } });
                    }
                    if (quickWasteImpact > 0) {
                      await axios.post('/api/logs', { type: 'waste', value: quickWasteImpact, unit: 'kg CO2', details: { source: 'manual', kg: manualWaste } });
                    }
                    setManualDistance('');
                    setManualElectricity('');
                    setManualWaste('');
                    fetchData();
                  }}
                  className="absolute -bottom-4 left-1/2 -translate-x-1/2 bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-widest px-4 py-2 rounded-full shadow-lg opacity-0 group-hover:opacity-100 transition-all hover:bg-emerald-700"
                >
                  Save to Log
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Left Column: Controls & Live Stats */}
        <div className="lg:col-span-1 space-y-8">
          {/* Electricity Tracker Card */}
          <section className="bg-stone-900 p-6 rounded-3xl shadow-xl border border-stone-800">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400">
                  <Zap className="w-5 h-5" />
                </div>
                <h2 className="font-bold text-lg text-white">Electricity Impact</h2>
              </div>
              <select 
                value={selectedAppliance}
                onChange={(e) => {
                  setSelectedAppliance(e.target.value as any);
                  setStartTime(Date.now()); // Reset timer on appliance change
                }}
                className="bg-stone-950 border border-stone-800 text-zinc-400 text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="laptop">Laptop (50W)</option>
                <option value="desktop_pc">Desktop PC (200W)</option>
                <option value="air_conditioner">AC (1.5kW)</option>
                <option value="refrigerator">Fridge (150W)</option>
                <option value="led_bulb">LED Bulb (10W)</option>
                <option value="fan">Ceiling Fan (75W)</option>
                <option value="tv">LED TV (100W)</option>
              </select>
            </div>

            <div className="p-4 bg-stone-950 rounded-2xl mb-6 border border-stone-800">
              <div className="flex items-center justify-between text-sm mb-4">
                <span className="text-zinc-500">Live Consumption</span>
                <span className="text-blue-400 font-bold">{APPLIANCE_POWER[selectedAppliance]}W Active</span>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="p-3 bg-stone-900 rounded-xl border border-stone-800">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 mb-1">Energy Used</p>
                  <p className="text-lg font-mono text-white">{energyUsedKwh.toFixed(6)} <span className="text-xs text-zinc-500">kWh</span></p>
                </div>
                <div className="p-3 bg-stone-900 rounded-xl border border-stone-800">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 mb-1">CO2 Impact</p>
                  <p className="text-lg font-mono text-blue-400">{electricityImpact.toFixed(6)} <span className="text-xs text-zinc-500">kg</span></p>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-500">Grid Emission Factor (India)</span>
                <span className="text-zinc-300 font-mono">0.82 kg/kWh</span>
              </div>
              <button 
                onClick={stopTracking}
                className="w-full py-4 bg-blue-600 text-white rounded-2xl font-bold hover:bg-blue-500 shadow-lg shadow-blue-900/20 transition-all flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-5 h-5" />
                Sync & Reset Energy Log
              </button>
            </div>
          </section>

          {/* Transport Simulator Card */}
          <section className="bg-stone-900 p-6 rounded-3xl shadow-xl border border-stone-800">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-500/10 rounded-xl flex items-center justify-center text-emerald-400">
                  <Car className="w-5 h-5" />
                </div>
                <h2 className="font-bold text-lg text-white">Transport Impact</h2>
              </div>
              <select 
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value as any)}
                className="bg-stone-950 border border-stone-800 text-zinc-400 text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
              >
                <option value="car">Petrol Car</option>
                <option value="electric_car">Electric Car</option>
                <option value="bus">Bus</option>
                <option value="train">Train</option>
              </select>
            </div>

            <div className="p-4 bg-stone-950 rounded-2xl mb-6 border border-stone-800">
              <div className="flex items-center justify-between text-sm mb-2">
                <span className="text-zinc-500">Automated Route</span>
                <span className="text-emerald-400 font-bold flex items-center gap-1">
                  {isCalculatingRoadDist ? (
                    <RefreshCw className="w-3 h-3 animate-spin" />
                  ) : (
                    'Road Distance (OSRM)'
                  )}
                </span>
              </div>
              <div className="flex flex-col gap-1 font-medium">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <div className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                    <span>From: <span className="text-white font-medium">{location?.city || 'Detecting...'}</span></span>
                  </div>
                  <button 
                    onClick={detectLocation}
                    className="hover:text-emerald-400 transition-colors p-1"
                    title="Update Current Location"
                  >
                    <RefreshCw className={`w-3 h-3 ${isDetectingLocation ? 'animate-spin' : ''}`} />
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-white">{selectedLocation ? selectedLocation.name.split(',')[0] : 'Search Destination'}</span>
                  <ArrowRight className="w-4 h-4 text-zinc-700" />
                  <span className="text-emerald-400">+{currentSimDistance.toFixed(2)}km Trip</span>
                </div>
              </div>
            </div>

            <button
              onClick={simulateTrip}
              disabled={isSimulatingTrip}
              className="w-full py-4 bg-emerald-600 text-white rounded-2xl font-bold hover:bg-emerald-500 transition-all shadow-lg shadow-emerald-900/20 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSimulatingTrip ? <RefreshCw className="w-5 h-5 animate-spin" /> : null}
              {isSimulatingTrip ? 'Simulating Trip...' : 'Simulate GPS Trip'}
            </button>

            <button
              onClick={autoWasteCalc}
              className="w-full mt-4 py-3 bg-stone-800 text-zinc-400 rounded-2xl font-bold hover:bg-stone-700 transition-all flex items-center justify-center gap-2 text-sm"
            >
              <Trash2 className="w-4 h-4" />
              Auto-Estimate Daily Waste
            </button>

            <div className="mt-8 pt-6 border-t border-stone-800">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-widest text-zinc-500">Smart Bin Status</h3>
                  {lastBinSync && (
                    <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-widest">Last Synced: {lastBinSync}</p>
                  )}
                </div>
                <div className="flex gap-2">
                  <span className="text-xs font-mono font-bold text-zinc-400 bg-stone-800 px-2 py-1 rounded-full">
                    {(15 * (binFullness / 100)).toFixed(2)} kg
                  </span>
                  <span className={`text-xs font-bold px-2 py-1 rounded-full ${binFullness > 80 ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/20 text-emerald-400'}`}>
                    {binFullness.toFixed(1)}% Full
                  </span>
                </div>
              </div>
              
              <div className="w-full h-4 bg-stone-800 rounded-full overflow-hidden mb-4 relative">
                <motion.div 
                  initial={{ width: 0 }}
                  animate={{ width: `${binFullness}%` }}
                  className={`h-full transition-all duration-500 ${binFullness > 80 ? 'bg-red-500' : 'bg-emerald-500'}`}
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-[10px] font-bold text-white mix-blend-difference">Live Capacity</span>
                </div>
              </div>
              
              <div className="flex justify-between text-[10px] text-zinc-600 font-bold uppercase tracking-tighter mb-6">
                <span>Empty</span>
                <span>Full</span>
              </div>

              <button
                onClick={trackSmartBin}
                disabled={isSyncingBin}
                className="w-full py-3 bg-white text-zinc-900 rounded-2xl font-bold hover:bg-zinc-200 transition-all flex items-center justify-center gap-2 text-sm shadow-lg shadow-white/5 disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncingBin ? 'animate-spin' : ''}`} />
                {isSyncingBin ? 'Syncing...' : 'Sync Smart Bin'}
              </button>
            </div>
          </section>
        </div>

        {/* Middle/Right Column: Dashboard */}
        <div className="lg:col-span-2 space-y-8">
          {/* Stats Overview */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-stone-950 text-white p-8 rounded-3xl shadow-2xl border border-stone-800 relative overflow-hidden">
              <div className="relative z-10">
                <p className="text-zinc-400 text-sm font-bold uppercase tracking-widest mb-2">Total Footprint</p>
                <h3 className="text-6xl font-bold tracking-tighter mb-4">
                  {totalEmissions.toFixed(4)}
                  <span className="text-xl ml-2 opacity-50">kg</span>
                </h3>
                <div className="flex items-center gap-2 text-emerald-400 text-sm font-bold">
                  <TrendingUp className="w-4 h-4" />
                  <span>System Automated Report</span>
                </div>
              </div>
              <div className="absolute -right-8 -bottom-8 opacity-10">
                <Leaf className="w-48 h-48" />
              </div>
            </div>

            <div className="bg-stone-900 p-6 rounded-3xl shadow-xl border border-stone-800 flex flex-col items-center justify-center">
              <ResponsiveContainer width="100%" height={180}>
                <PieChart>
                  <Pie
                    data={stats}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={80}
                    paddingAngle={5}
                    dataKey="total"
                  >
                    {stats.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex gap-4 mt-2">
                {stats.map((s, i) => (
                  <div key={s.type} className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                    <div className="w-2 h-2 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                    <span className="text-zinc-400">{s.type}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-3 mt-8">
          <h2 className="text-2xl font-bold text-white mb-2">Activity History</h2>
          <p className="text-sm text-zinc-500 mb-6">Detailed log of all tracked environmental impacts and simulations.</p>
          
          {/* History Table */}
          <section className="bg-stone-900 rounded-3xl shadow-xl border border-stone-800 overflow-hidden">
            <div className="p-6 border-b border-stone-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <History className="w-5 h-5 text-zinc-500" />
                <h2 className="font-bold text-lg text-white">Recent Impact Logs</h2>
              </div>
            </div>
            
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-stone-950 text-zinc-500 text-xs font-bold uppercase tracking-widest">
                    <th className="px-6 py-4">Type</th>
                    <th className="px-6 py-4">Value</th>
                    <th className="px-6 py-4">Timestamp</th>
                    <th className="px-6 py-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-800">
                  <AnimatePresence>
                    {logs.map((log) => (
                      <motion.tr 
                        key={log.id}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="hover:bg-stone-800/50 transition-colors"
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            {log.type === 'transport' ? (
                              <Car className="w-4 h-4 text-emerald-400" />
                            ) : log.type === 'electricity' ? (
                              <Zap className="w-4 h-4 text-blue-400" />
                            ) : (
                              <Trash2 className="w-4 h-4 text-zinc-500" />
                            )}
                            <span className="capitalize font-medium text-white">{log.type}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4 font-mono font-bold text-white">
                          {log.value.toFixed(4)} {log.unit}
                        </td>
                        <td className="px-6 py-4 text-sm text-zinc-500">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                        <td className="px-6 py-4 text-xs text-zinc-400">
                          {typeof log.details === 'object' ? (
                            <div className="flex flex-wrap gap-2">
                              {Object.entries(log.details).map(([key, val]) => (
                                <span key={key} className="bg-stone-950 px-1.5 py-0.5 rounded border border-stone-800">
                                  <span className="font-bold uppercase text-[8px] mr-1 text-zinc-600">{key}:</span>
                                  {String(val)}
                                </span>
                              ))}
                            </div>
                          ) : (
                            log.details
                          )}
                        </td>
                      </motion.tr>
                    ))}
                  </AnimatePresence>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>

      <footer className="max-w-6xl mx-auto mt-12 pt-8 border-t border-stone-800 flex flex-col md:flex-row justify-between items-center gap-4 text-zinc-500 text-sm">
        <div className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          <span>Electricity impact is simulated based on active session duration.</span>
        </div>
        <p>© 2026 AutoCarbon Tracker • Automated Environmental Intelligence</p>
      </footer>
    </div>
  );
}
