// Places for the stage 1 US tests (tests/e2e/us.spec.js).

/** Every state's capital, plus Washington DC: [state, city, lon, lat]. */
export const CAPITALS = [
  ['Alabama', 'Montgomery', -86.300, 32.377], ['Alaska', 'Juneau', -134.420, 58.302], ['Arizona', 'Phoenix', -112.074, 33.448],
  ['Arkansas', 'Little Rock', -92.289, 34.746], ['California', 'Sacramento', -121.494, 38.582], ['Colorado', 'Denver', -104.990, 39.739],
  ['Connecticut', 'Hartford', -72.685, 41.764], ['Delaware', 'Dover', -75.524, 39.158], ['District of Columbia', 'Washington', -77.036, 38.895],
  ['Florida', 'Tallahassee', -84.281, 30.438], ['Georgia', 'Atlanta', -84.388, 33.749], ['Hawaii', 'Honolulu', -157.858, 21.307],
  ['Idaho', 'Boise', -116.202, 43.615], ['Illinois', 'Springfield', -89.650, 39.799], ['Indiana', 'Indianapolis', -86.158, 39.768],
  ['Iowa', 'Des Moines', -93.625, 41.587], ['Kansas', 'Topeka', -95.678, 39.048], ['Kentucky', 'Frankfort', -84.873, 38.201],
  ['Louisiana', 'Baton Rouge', -91.187, 30.451], ['Maine', 'Augusta', -69.780, 44.311], ['Maryland', 'Annapolis', -76.492, 38.978],
  ['Massachusetts', 'Boston', -71.059, 42.360], ['Michigan', 'Lansing', -84.555, 42.733], ['Minnesota', 'Saint Paul', -93.094, 44.953],
  ['Mississippi', 'Jackson', -90.185, 32.299], ['Missouri', 'Jefferson City', -92.174, 38.577], ['Montana', 'Helena', -112.036, 46.589],
  ['Nebraska', 'Lincoln', -96.700, 40.813], ['Nevada', 'Carson City', -119.767, 39.164], ['New Hampshire', 'Concord', -71.538, 43.208],
  ['New Jersey', 'Trenton', -74.763, 40.220], ['New Mexico', 'Santa Fe', -105.938, 35.687], ['New York', 'Albany', -73.756, 42.652],
  ['North Carolina', 'Raleigh', -78.639, 35.780], ['North Dakota', 'Bismarck', -100.784, 46.808], ['Ohio', 'Columbus', -82.999, 39.961],
  ['Oklahoma', 'Oklahoma City', -97.517, 35.468], ['Oregon', 'Salem', -123.035, 44.943], ['Pennsylvania', 'Harrisburg', -76.884, 40.264],
  ['Rhode Island', 'Providence', -71.413, 41.824], ['South Carolina', 'Columbia', -81.035, 34.000], ['South Dakota', 'Pierre', -100.351, 44.368],
  ['Tennessee', 'Nashville', -86.781, 36.163], ['Texas', 'Austin', -97.743, 30.267], ['Utah', 'Salt Lake City', -111.891, 40.761],
  ['Vermont', 'Montpelier', -72.576, 44.260], ['Virginia', 'Richmond', -77.436, 37.541], ['Washington', 'Olympia', -122.901, 47.038],
  ['West Virginia', 'Charleston', -81.633, 38.350], ['Wisconsin', 'Madison', -89.384, 43.075], ['Wyoming', 'Cheyenne', -104.820, 41.140],
];

/** Towns that sit on a state line: [name, lon, lat]. */
export const STATE_LINES = [
  ['Kansas City, Missouri / Kansas', -94.607, 39.100],
  ['Texarkana, Texas / Arkansas', -94.043, 33.425],
  ['Bristol, Tennessee / Virginia', -82.180, 36.595],
  ['Hammond, Indiana / Illinois', -87.525, 41.700],
  ['Stateline, California / Nevada', -119.943, 38.960],
  ['Fargo, North Dakota / Minnesota', -96.775, 46.875],
  ['Silver Spring, Maryland / DC', -77.040, 38.990],
  ['Four Corners (AZ, NM, UT, CO)', -109.045, 36.999],
  ['Texhoma, Oklahoma / Texas', -101.783, 36.500],
  ['Union City, Ohio / Indiana', -84.803, 40.200],
  ['Bluefield, West Virginia / Virginia', -81.240, 37.255],
  ['Delmar, Delaware / Maryland', -75.575, 38.455],
];

/** Big cities: the piece edge nearest each one is screenshotted. [name, lon, lat] */
export const CITIES = [
  ['New York', -73.98, 40.75], ['Los Angeles', -118.25, 34.05], ['Chicago', -87.63, 41.88], ['Houston', -95.37, 29.76],
  ['Atlanta', -84.39, 33.75], ['Seattle', -122.33, 47.61], ['Boston', -71.06, 42.36], ['Miami', -80.19, 25.77],
  ['Denver', -104.99, 39.74], ['Phoenix', -112.07, 33.45], ['Washington', -77.04, 38.90], ['San Francisco', -122.42, 37.77],
  ['Dallas', -96.80, 32.78], ['Minneapolis', -93.27, 44.98],
];
