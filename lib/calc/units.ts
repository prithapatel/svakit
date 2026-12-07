// Unit tables. Each unit converts to the category's base unit by multiplying by `factor`;
// temperature uses offsets, so it has its own functions.

export type Unit = { id: string; name: string; symbol: string; factor: number };
export type UnitCategory = { id: string; name: string; base: string; units: Unit[]; defaultFrom: string; temperature?: boolean };

const u = (id: string, name: string, symbol: string, factor: number): Unit => ({ id, name, symbol, factor });

export const unitCategories: UnitCategory[] = [
  { id: "length", name: "Length", base: "m", defaultFrom: "m", units: [
    u("nm", "Nanometer", "nm", 1e-9), u("um", "Micrometer", "µm", 1e-6), u("mm", "Millimeter", "mm", 0.001), u("cm", "Centimeter", "cm", 0.01), u("m", "Meter", "m", 1), u("km", "Kilometer", "km", 1000),
    u("in", "Inch", "in", 0.0254), u("ft", "Foot", "ft", 0.3048), u("yd", "Yard", "yd", 0.9144), u("mi", "Mile", "mi", 1609.344), u("nmi", "Nautical mile", "nmi", 1852), u("ly", "Light-year", "ly", 9460730472580800),
  ] },
  { id: "area", name: "Area", base: "m²", defaultFrom: "m2", units: [
    u("mm2", "Square millimeter", "mm²", 1e-6), u("cm2", "Square centimeter", "cm²", 1e-4), u("m2", "Square meter", "m²", 1), u("ha", "Hectare", "ha", 1e4), u("km2", "Square kilometer", "km²", 1e6),
    u("in2", "Square inch", "in²", 0.00064516), u("ft2", "Square foot", "ft²", 0.09290304), u("yd2", "Square yard", "yd²", 0.83612736), u("ac", "Acre", "ac", 4046.8564224), u("mi2", "Square mile", "mi²", 2589988.110336),
  ] },
  { id: "volume", name: "Volume", base: "L", defaultFrom: "l", units: [
    u("ml", "Milliliter", "mL", 0.001), u("l", "Liter", "L", 1), u("m3", "Cubic meter", "m³", 1000), u("cm3", "Cubic centimeter", "cm³", 0.001),
    u("tsp", "Teaspoon (US)", "tsp", 0.00492892159375), u("tbsp", "Tablespoon (US)", "tbsp", 0.01478676478125), u("floz", "Fluid ounce (US)", "fl oz", 0.0295735295625), u("cup", "Cup (US)", "cup", 0.2365882365),
    u("pt", "Pint (US)", "pt", 0.473176473), u("qt", "Quart (US)", "qt", 0.946352946), u("gal", "Gallon (US)", "gal", 3.785411784),
    u("flozuk", "Fluid ounce (UK)", "fl oz UK", 0.0284130625), u("ptuk", "Pint (UK)", "pt UK", 0.56826125), u("galuk", "Gallon (UK)", "gal UK", 4.54609), u("in3", "Cubic inch", "in³", 0.016387064), u("ft3", "Cubic foot", "ft³", 28.316846592),
  ] },
  { id: "weight", name: "Weight", base: "kg", defaultFrom: "kg", units: [
    u("mg", "Milligram", "mg", 1e-6), u("g", "Gram", "g", 0.001), u("kg", "Kilogram", "kg", 1), u("t", "Metric ton", "t", 1000), u("ct", "Carat", "ct", 0.0002),
    u("oz", "Ounce", "oz", 0.028349523125), u("lb", "Pound", "lb", 0.45359237), u("st", "Stone", "st", 6.35029318), u("ton", "Short ton (US)", "ton", 907.18474), u("lton", "Long ton (UK)", "long ton", 1016.0469088),
  ] },
  { id: "speed", name: "Speed", base: "m/s", defaultFrom: "kmh", units: [
    u("ms", "Meter per second", "m/s", 1), u("kmh", "Kilometer per hour", "km/h", 1 / 3.6), u("mph", "Mile per hour", "mph", 0.44704), u("kn", "Knot", "kn", 1852 / 3600), u("fts", "Foot per second", "ft/s", 0.3048),
    u("mach", "Mach (sea level, 15 °C)", "Mach", 340.29), u("c", "Speed of light", "c", 299792458),
  ] },
  { id: "temperature", name: "Temperature", base: "°C", defaultFrom: "c", temperature: true, units: [
    u("c", "Celsius", "°C", 1), u("f", "Fahrenheit", "°F", 1), u("k", "Kelvin", "K", 1), u("r", "Rankine", "°R", 1),
  ] },
  { id: "data", name: "Data size", base: "B", defaultFrom: "mb", units: [
    u("bit", "Bit", "bit", 1 / 8), u("b", "Byte", "B", 1), u("kb", "Kilobyte", "kB", 1e3), u("mb", "Megabyte", "MB", 1e6), u("gb", "Gigabyte", "GB", 1e9), u("tb", "Terabyte", "TB", 1e12), u("pb", "Petabyte", "PB", 1e15),
    u("kib", "Kibibyte", "KiB", 1024), u("mib", "Mebibyte", "MiB", 1024 ** 2), u("gib", "Gibibyte", "GiB", 1024 ** 3), u("tib", "Tebibyte", "TiB", 1024 ** 4), u("pib", "Pebibyte", "PiB", 1024 ** 5),
    u("kbit", "Kilobit", "kbit", 125), u("mbit", "Megabit", "Mbit", 125e3), u("gbit", "Gigabit", "Gbit", 125e6),
  ] },
  { id: "time", name: "Time", base: "s", defaultFrom: "h", units: [
    u("ms", "Millisecond", "ms", 0.001), u("s", "Second", "s", 1), u("min", "Minute", "min", 60), u("h", "Hour", "h", 3600), u("d", "Day", "d", 86400), u("wk", "Week", "wk", 604800),
    u("mo", "Month (average)", "mo", 2629746), u("yr", "Year (365.2425 days)", "yr", 31556952),
  ] },
  { id: "energy", name: "Energy", base: "J", defaultFrom: "kcal", units: [
    u("j", "Joule", "J", 1), u("kj", "Kilojoule", "kJ", 1000), u("cal", "Calorie", "cal", 4.184), u("kcal", "Kilocalorie (food Calorie)", "kcal", 4184), u("wh", "Watt-hour", "Wh", 3600), u("kwh", "Kilowatt-hour", "kWh", 3.6e6),
    u("btu", "British thermal unit", "BTU", 1055.05585262), u("ev", "Electronvolt", "eV", 1.602176634e-19),
  ] },
  { id: "pressure", name: "Pressure", base: "Pa", defaultFrom: "bar", units: [
    u("pa", "Pascal", "Pa", 1), u("kpa", "Kilopascal", "kPa", 1000), u("bar", "Bar", "bar", 1e5), u("psi", "Pound per square inch", "psi", 6894.757293168), u("atm", "Atmosphere", "atm", 101325), u("mmhg", "Millimeter of mercury", "mmHg", 133.322387415), u("inhg", "Inch of mercury", "inHg", 3386.389),
  ] },
  { id: "power", name: "Power", base: "W", defaultFrom: "kw", units: [
    u("w", "Watt", "W", 1), u("kw", "Kilowatt", "kW", 1000), u("mw", "Megawatt", "MW", 1e6), u("hp", "Horsepower (mechanical)", "hp", 745.69987158227022), u("ps", "Horsepower (metric)", "PS", 735.49875), u("btuh", "BTU per hour", "BTU/h", 0.29307107017),
  ] },
  { id: "angle", name: "Angle", base: "°", defaultFrom: "deg", units: [
    u("deg", "Degree", "°", 1), u("rad", "Radian", "rad", 180 / Math.PI), u("grad", "Gradian", "gon", 0.9), u("turn", "Turn", "turn", 360), u("arcmin", "Arcminute", "′", 1 / 60), u("arcsec", "Arcsecond", "″", 1 / 3600),
  ] },
];

const toCelsius: Record<string, (v: number) => number> = { c: (v) => v, f: (v) => (v - 32) * 5 / 9, k: (v) => v - 273.15, r: (v) => (v - 491.67) * 5 / 9 };
const fromCelsius: Record<string, (v: number) => number> = { c: (v) => v, f: (v) => v * 9 / 5 + 32, k: (v) => v + 273.15, r: (v) => (v + 273.15) * 9 / 5 };

export function convert(category: UnitCategory, value: number, from: string, to: string) {
  if (category.temperature) return fromCelsius[to](toCelsius[from](value));
  const a = category.units.find((unit) => unit.id === from), b = category.units.find((unit) => unit.id === to);
  if (!a || !b) throw new Error("Unknown unit");
  return value * a.factor / b.factor;
}

/** Below absolute zero is not a temperature. */
export const belowAbsoluteZero = (value: number, unit: string) => toCelsius[unit](value) < -273.15 - 1e-9;

export function formatConverted(value: number, significant = 10) {
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 1e15 || abs < 1e-6) return value.toExponential(Math.min(significant - 1, 8)).replace(/\.?0+e/, "e");
  return Number(value.toPrecision(significant)).toLocaleString("en-US", { maximumFractionDigits: 12 });
}

/** Which unit categories each converter page shows. */
export const converterPresets: Record<string, string[]> = {
  "length-converter": ["length"], "area-converter": ["area"], "volume-converter": ["volume"], "weight-converter": ["weight"],
  "speed-converter": ["speed"], "temperature-converter": ["temperature"], "bytes-converter": ["data"],
  "unit-converter": unitCategories.map((category) => category.id),
};
