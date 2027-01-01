// Known places for the stage 2 search tests: [what is typed, kind, lon, lat, words the first result must contain].
// Intersection points were read from OpenStreetMap (the shared corner point of the two streets).
export const SEARCHES = [
  ['1600 Pennsylvania Avenue NW, Washington DC', 'address', -77.0365, 38.8977, '1600'],
  ['350 5th Ave, New York, NY', 'address', -73.9857, 40.7484, '350'],
  ['233 S Wacker Dr, Chicago, IL', 'address', -87.6359, 41.8789, '233'],
  ['600 Montgomery St, San Francisco, CA', 'address', -122.4028, 37.7952, '600'],
  ['400 Broad St, Seattle, WA', 'address', -122.3493, 47.6205, '400'],
  ['1100 Congress Ave, Austin, TX', 'address', -97.7404, 30.2747, '1100'],
  ['1 Dr Carlton B Goodlett Pl, San Francisco, CA', 'address', -122.4193, 37.7793, 'Goodlett'],
  ['Sacramento, CA', 'city', -121.4944, 38.5816, 'Sacramento'],
  ['Portland, Oregon', 'city', -122.6784, 45.5152, 'Portland'],
  ['Portland, Maine', 'city', -70.2568, 43.6591, 'Portland'],
  ['Springfield, Illinois', 'city', -89.6501, 39.7817, 'Springfield'],
  ['Anchorage', 'city', -149.9003, 61.2181, 'Anchorage'],
  ['Honolulu', 'city', -157.8583, 21.3069, 'Honolulu'],
  ['Boise', 'city', -116.2023, 43.6150, 'Boise'],
  ['Santa Fe, New Mexico', 'city', -105.9378, 35.6870, 'Santa Fe'],
  ['Union City, CA', 'city', -122.0438, 37.5934, 'Union City'],
  ['Miami, FL', 'city', -80.1918, 25.7617, 'Miami'],
  ['Statue of Liberty', 'landmark', -74.0445, 40.6892, 'Liberty'],
  ['Gateway Arch', 'landmark', -90.1848, 38.6247, 'Arch'],
  ['Space Needle', 'landmark', -122.3493, 47.6205, 'Space Needle'],
  ['Lincoln Memorial', 'landmark', -77.0502, 38.8893, 'Lincoln'],
  ['Fenway Park', 'landmark', -71.0972, 42.3467, 'Fenway'],
  ['Wrigley Field', 'landmark', -87.6553, 41.9484, 'Wrigley'],
  ['Hoover Dam', 'landmark', -114.7377, 36.0161, 'Hoover'],
  ['The Alamo, San Antonio', 'landmark', -98.4861, 29.4260, 'Alamo'],
  ['Griffith Observatory', 'landmark', -118.3004, 34.1184, 'Griffith'],
  ['Independence Hall, Philadelphia', 'landmark', -75.1500, 39.9489, 'Independence'],
  ['Mission Blvd and Decoto Rd, Union City CA', 'intersection', -122.0158, 37.6023, 'Decoto'],
  ['Hollywood Blvd and Vine St, Los Angeles CA', 'intersection', -118.3267, 34.1016, 'Vine'],
  ['Haight St & Ashbury St, San Francisco CA', 'intersection', -122.4469, 37.7699, 'Ashbury'],
  ['State St and Madison St, Chicago IL', 'intersection', -87.6278, 41.882, 'Madison'],
  ['Congress Ave and 6th St, Austin TX', 'intersection', -97.7431, 30.2682, '6th'],
  ['Canal St and Bourbon St, New Orleans LA', 'intersection', -90.069, 29.954, 'Bourbon'],
  ['Peachtree St and 10th St, Atlanta GA', 'intersection', -84.3836, 33.7815, '10th'],
  ['Las Vegas Blvd and Flamingo Rd, Las Vegas NV', 'intersection', -115.1728, 36.1147, 'Flamingo'],
];

/** Misspelled searches: [typed, lon, lat, words one of the first three results must contain]. */
export const MISSPELLED = [
  ['Sacremento', -121.4944, 38.5816, 'Sacramento'], ['San Fransisco', -122.4194, 37.7749, 'San Francisco'],
  ['Cincinatti', -84.5120, 39.1031, 'Cincinnati'], ['Albequerque', -106.6504, 35.0844, 'Albuquerque'],
  ['Philadelpia', -75.1652, 39.9526, 'Philadelphia'], ['Mineapolis', -93.2650, 44.9778, 'Minneapolis'],
  ['Tuscon, Arizona', -110.9747, 32.2226, 'Tucson'], ['Pittsburg, Pennsylvania', -79.9959, 40.4406, 'Pittsburgh'],
  ['Statue of Libery', -74.0445, 40.6892, 'Liberty'], ['Missin Blvd and Dacoto Rd, Union City CA', -122.0158, 37.6023, 'Decoto'],
  ['Holywood Blvd and Vine St, Los Angeles CA', -118.3267, 34.1016, 'Vine'],
];

/** How far the map may land from the known point, in metres. A city has no single point: its centre is a choice. */
export const WITHIN = { address: 100, landmark: 100, intersection: 100, city: 3000 };
